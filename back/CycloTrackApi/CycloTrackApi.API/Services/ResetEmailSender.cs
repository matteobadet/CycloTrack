using System.Threading.Channels;
using CycloTrackApi.API.Options;
using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;

namespace CycloTrackApi.API.Services;

/// <summary>
/// Envoie les codes de réinitialisation en arrière-plan : la réponse HTTP ne dépend
/// ainsi ni de la durée ni de la réussite de l'envoi, et ne révèle pas si le compte existe.
/// Le chiffrement est obligatoire : TLS direct sur le port 465, STARTTLS ailleurs.
/// </summary>
public class ResetEmailSender(
    IOptions<SmtpOptions> options,
    IHostEnvironment env,
    ILogger<ResetEmailSender> logger) : BackgroundService
{
    private readonly SmtpOptions _smtp = options.Value;
    private readonly Channel<(string To, string Code)> _queue =
        Channel.CreateBounded<(string To, string Code)>(100);

    public void Queue(string to, string code)
    {
        if (!_smtp.IsConfigured)
            logger.LogWarning("SMTP non configuré : aucun code de réinitialisation envoyé.");
        else if (!_queue.Writer.TryWrite((to, code)))
            logger.LogWarning("File d'envoi pleine : code de réinitialisation abandonné.");
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var (to, code) in _queue.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await SendAsync(to, code, stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                // Le code n'est jamais écrit dans les journaux.
                logger.LogError(ex, "Échec de l'envoi d'un code de réinitialisation.");
            }
        }
    }

    private async Task SendAsync(string to, string code, CancellationToken stoppingToken)
    {
        var message = new MimeMessage();
        message.From.Add(MailboxAddress.Parse(_smtp.From!));
        message.To.Add(MailboxAddress.Parse(to));
        message.Subject = "CycloTrack : ton code de réinitialisation";
        message.Body = new TextPart("plain")
        {
            Text = $"""
                Ton code de réinitialisation : {code}

                Il est valable 15 minutes. Si tu n'as rien demandé, ignore ce message :
                ton mot de passe reste inchangé.
                """,
        };

        // StartTls échoue si le serveur ne le propose pas : jamais de repli en clair.
        var security = _smtp.DisableTls && env.IsDevelopment() ? SecureSocketOptions.None
            : _smtp.Port == 465 ? SecureSocketOptions.SslOnConnect
            : SecureSocketOptions.StartTls;

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));

        using var client = new SmtpClient();
        await client.ConnectAsync(_smtp.Host!, _smtp.Port, security, timeout.Token);
        if (!string.IsNullOrEmpty(_smtp.User))
            await client.AuthenticateAsync(_smtp.User, _smtp.Password ?? "", timeout.Token);
        await client.SendAsync(message, timeout.Token);
        await client.DisconnectAsync(true, timeout.Token);
    }
}
