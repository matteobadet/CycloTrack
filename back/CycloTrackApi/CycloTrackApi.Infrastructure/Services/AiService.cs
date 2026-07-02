using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using CycloTrackApi.Core.Entities;
using CycloTrackApi.Core.Interfaces;

namespace CycloTrackApi.Infrastructure.Services;

public class AiService(IHttpClientFactory httpClientFactory) : IAiService
{
    public async Task<string> AnalyzeRideAsync(Ride ride, User user, IEnumerable<RideTrack>? tracks = null)
    {
        var client = httpClientFactory.CreateClient("Groq");
        var request = new
        {
            model = "llama-3.3-70b-versatile",
            max_tokens = 1200,
            messages = new[]
            {
                new { role = "user", content = BuildPrompt(ride, user, tracks?.ToList()) }
            }
        };

        var response = await client.PostAsJsonAsync("https://api.groq.com/openai/v1/chat/completions", request);
        if (!response.IsSuccessStatusCode)
        {
            var errorBody = await response.Content.ReadAsStringAsync();
            throw new HttpRequestException($"Groq API error {(int)response.StatusCode}: {errorBody}");
        }

        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        return json.GetProperty("choices")[0].GetProperty("message").GetProperty("content").GetString() ?? string.Empty;
    }

    private static string BuildPrompt(Ride ride, User user, List<RideTrack>? tracks)
    {
        var sb = new StringBuilder();
        var duration = TimeSpan.FromSeconds(ride.DurationSec);
        var hasWatts = ride.AvgWatts.HasValue;
        var hasBpm = ride.AvgBpm.HasValue;
        var hasFtp = user.Ftp.HasValue && user.Ftp > 0;
        var hasMaxHr = user.MaxHrBpm.HasValue && user.MaxHrBpm > 0;
        var isLongRide = duration.TotalMinutes >= 90;
        var isHighIntensity = hasWatts && hasFtp && (ride.AvgWatts!.Value / user.Ftp!.Value) >= 0.80f;

        // --- Intro système ---
        sb.AppendLine("Tu es un coach cyclisme expérimenté. Tu parles directement au cycliste après sa sortie, comme un vrai entraîneur — ton bref, concret, pas de blabla.");
        sb.AppendLine();
        sb.AppendLine("RÈGLES ABSOLUES :");
        sb.AppendLine("- 3 à 5 points maximum au total, bullet points courts (1-2 lignes chacun)");
        sb.AppendLine("- Pas de sous-titres (Points positifs / Points à améliorer / etc.), pas de sections");
        sb.AppendLine("- Commente UNIQUEMENT ce qui ressort vraiment de CES données. Si une donnée est absente, ne l'invente pas.");
        sb.AppendLine("- Pas de conseil nutritionnel générique (pas de '500ml d'eau', '300g de pâtes' sauf si la sortie le justifie vraiment)");
        sb.AppendLine("- Si la sortie est courte ou peu intense, dis-le franchement en 2 phrases et donne 1-2 pistes concrètes");
        sb.AppendLine("- Réponds en français");
        sb.AppendLine();

        // --- Profil ---
        var profileParts = new List<string>();
        if (user.WeightKg.HasValue) profileParts.Add($"{user.WeightKg} kg");
        if (user.Ftp.HasValue) profileParts.Add($"FTP {user.Ftp} W");
        if (user.MaxHrBpm.HasValue) profileParts.Add($"FC max {user.MaxHrBpm} bpm");
        var goalLabel = user.Goal switch
        {
            "weight_loss" => "perte de poids",
            "performance" => "performance",
            "endurance" => "endurance",
            _ => null
        };
        if (goalLabel != null) profileParts.Add($"objectif {goalLabel}");
        if (profileParts.Count > 0)
            sb.AppendLine($"Profil : {string.Join(", ", profileParts)}");

        // --- Données sortie ---
        sb.AppendLine();
        var hourLocal = (ride.StartedAt.Hour + 2) % 24;
        sb.AppendLine($"Sortie du {ride.StartedAt:dd/MM} à {hourLocal}h — {ride.DistanceKm:F1} km en {(int)duration.TotalHours}h{duration.Minutes:D2}, dénivelé +{ride.ElevationGainM:F0} m/-{ride.ElevationLossM:F0} m");
        sb.AppendLine($"Vitesse : {ride.AvgSpeedKmh:F1} km/h moy. / {ride.MaxSpeedKmh:F1} km/h max — {ride.CaloriesBurned:F0} kcal");

        if (ride.FeelBefore.HasValue)
            sb.AppendLine($"Ressenti avant : {ride.FeelBefore}/5{(string.IsNullOrEmpty(ride.CommentBefore) ? "" : $" (\"{ride.CommentBefore}\")")}");

        if (hasWatts)
        {
            var line = $"Puissance : {ride.AvgWatts:F0} W moy. / {ride.MaxWatts:F0} W max";
            if (hasFtp)
            {
                var pct = ride.AvgWatts!.Value / user.Ftp!.Value * 100;
                var zone = pct switch { < 56 => "Z1", < 76 => "Z2", < 91 => "Z3", < 106 => "Z4", < 121 => "Z5", _ => "Z6+" };
                line += $" ({pct:F0}% FTP → {zone})";
            }
            sb.AppendLine(line);
        }

        if (hasBpm)
        {
            var line = $"FC : {ride.AvgBpm} bpm moy. / {ride.MaxBpm} bpm max";
            if (hasMaxHr)
            {
                var pct = ride.AvgBpm!.Value / (float)user.MaxHrBpm!.Value * 100;
                var zone = pct switch { < 60 => "Z1", < 70 => "Z2", < 80 => "Z3", < 90 => "Z4", _ => "Z5" };
                line += $" ({pct:F0}% FCmax → {zone})";
            }
            sb.AppendLine(line);
        }

        if (ride.AvgCadenceRpm.HasValue)
            sb.AppendLine($"Cadence : {ride.AvgCadenceRpm:F0} rpm moy.");

        // --- Musique ---
        if (tracks is { Count: > 0 })
        {
            var top = tracks
                .GroupBy(t => t.SpotifyTrackId)
                .Select(g => new
                {
                    g.First().TrackName,
                    g.First().ArtistName,
                    g.First().Tempo,
                    AvgWatts = g.Where(x => x.Watts.HasValue).Select(x => x.Watts!.Value).DefaultIfEmpty(0).Average(),
                    Count = g.Count(),
                })
                .OrderByDescending(g => g.Count)
                .Take(3)
                .ToList();

            if (top.Count > 0)
            {
                sb.AppendLine($"Musique : {string.Join(" / ", top.Select(t => $"\"{t.TrackName}\" ({t.ArtistName}{(t.Tempo.HasValue ? $", {t.Tempo:F0} BPM" : "")})"))}");
                sb.AppendLine("Mentionne l'impact musical seulement si une corrélation nette avec la puissance ou la vitesse est visible.");
            }
        }

        // --- Consignes finales ---
        sb.AppendLine();
        if (!hasWatts && !hasBpm)
            sb.AppendLine("Données capteurs absentes : base l'analyse uniquement sur la vitesse, le dénivelé et la durée. Sois honnête sur les limites de l'analyse.");

        if (isLongRide || isHighIntensity)
            sb.AppendLine("La sortie est longue ou intense : un conseil de récupération ou nutrition post-effort ciblé est bienvenu (1 bullet, chiffres précis si pertinents).");

        if (goalLabel == "weight_loss")
            sb.AppendLine($"Objectif perte de poids : mentionne le bilan calorique ({ride.CaloriesBurned:F0} kcal) et si le niveau d'effort était adapté.");
        else if (goalLabel == "performance" && hasFtp)
            sb.AppendLine("Objectif performance : commente l'intensité relative au FTP et la progression potentielle.");

        return sb.ToString();
    }
}
