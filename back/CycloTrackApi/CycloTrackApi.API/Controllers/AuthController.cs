using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using CycloTrackApi.API.Dtos;
using CycloTrackApi.API.Options;
using CycloTrackApi.API.Services;
using CycloTrackApi.Core.Entities;
using CycloTrackApi.Core.Interfaces;
using CycloTrackApi.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace CycloTrackApi.API.Controllers;

[ApiController]
[Route("auth")]
public class AuthController(
    IUserRepository userRepo,
    AppDbContext db,
    IOptions<JwtOptions> jwtOpts) : ControllerBase
{
    private readonly JwtOptions _jwt = jwtOpts.Value;

    private const int MaxResetAttempts = 5;   // par code
    private const int MaxResetCodesPerDay = 5; // par compte

    [HttpPost("register")]
    public async Task<IActionResult> Register(RegisterRequest req)
    {
        if (await userRepo.ExistsByEmailAsync(req.Email))
            return Conflict(new { message = "Cet email est déjà utilisé." });

        var user = new User
        {
            Email = req.Email.ToLower(),
            Pseudo = req.Pseudo,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password),
            HeightCm = req.HeightCm,
            WeightKg = req.WeightKg,
        };
        await userRepo.AddAsync(user);
        return Ok(new { message = "Compte créé avec succès." });
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest req)
    {
        var user = await userRepo.GetByEmailAsync(req.Email);
        if (user is null || !BCrypt.Net.BCrypt.Verify(req.Password, user.PasswordHash))
            return Unauthorized(new { message = "Email ou mot de passe incorrect." });

        var accessToken = GenerateAccessToken(user);
        var refreshToken = await CreateRefreshTokenAsync(user.Id);

        Response.Cookies.Append("refresh_token", refreshToken, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Expires = DateTimeOffset.UtcNow.AddDays(7),
        });

        return Ok(new AuthResponse(accessToken, ToDto(user)));
    }

    [HttpPost("refresh")]
    public async Task<ActionResult<RefreshResponse>> Refresh()
    {
        var tokenValue = Request.Cookies["refresh_token"];
        if (string.IsNullOrEmpty(tokenValue))
            return Unauthorized();

        var token = await db.RefreshTokens
            .Include(t => t.User)
            .FirstOrDefaultAsync(t => t.Token == tokenValue && !t.IsRevoked && t.ExpiresAt > DateTime.UtcNow);

        if (token is null)
            return Unauthorized();

        token.IsRevoked = true;
        var newRefresh = await CreateRefreshTokenAsync(token.UserId);
        await db.SaveChangesAsync();

        Response.Cookies.Append("refresh_token", newRefresh, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Expires = DateTimeOffset.UtcNow.AddDays(7),
        });

        return Ok(new RefreshResponse(GenerateAccessToken(token.User)));
    }

    [HttpPost("logout")]
    [Authorize]
    public async Task<IActionResult> Logout()
    {
        var tokenValue = Request.Cookies["refresh_token"];
        if (!string.IsNullOrEmpty(tokenValue))
        {
            var token = await db.RefreshTokens.FirstOrDefaultAsync(t => t.Token == tokenValue);
            if (token is not null) { token.IsRevoked = true; await db.SaveChangesAsync(); }
        }
        Response.Cookies.Delete("refresh_token");
        return NoContent();
    }

    [HttpPost("forgot-password")]
    public async Task<IActionResult> ForgotPassword(
        [FromBody] ForgotPasswordRequest req,
        [FromServices] IWebHostEnvironment env,
        [FromServices] ResetEmailSender emails)
    {
        // Même réponse dans tous les cas, pour ne pas révéler quels comptes existent.
        const string message = "Si cet email existe, un code de réinitialisation a été envoyé.";

        var user = await userRepo.GetByEmailAsync(req.Email);
        if (user is null) return Ok(new { message });

        var code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6");
        var codeHash = BCrypt.Net.BCrypt.HashPassword(code);
        var now = DateTime.UtcNow;
        var windowLimit = now.AddHours(-24);

        // Nombre de codes plafonné par 24 h : sans cela, redemander un code redonnerait des essais.
        // Condition et écriture dans la même requête, pour résister aux appels parallèles.
        var issued = await db.Users
            .Where(u => u.Id == user.Id
                && (u.PasswordResetWindowStart == null
                    || u.PasswordResetWindowStart < windowLimit
                    || u.PasswordResetCodeCount < MaxResetCodesPerDay))
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.PasswordResetToken, codeHash)
                .SetProperty(u => u.PasswordResetExpiry, now.AddMinutes(15))
                .SetProperty(u => u.PasswordResetAttempts, 0)
                .SetProperty(u => u.PasswordResetCodeCount,
                    u => u.PasswordResetWindowStart == null || u.PasswordResetWindowStart < windowLimit
                        ? 1 : u.PasswordResetCodeCount + 1)
                .SetProperty(u => u.PasswordResetWindowStart,
                    u => u.PasswordResetWindowStart == null || u.PasswordResetWindowStart < windowLimit
                        ? now : u.PasswordResetWindowStart));

        if (issued != 1) return Ok(new { message });

        emails.Queue(user.Email, code);

        return env.IsDevelopment()
            ? Ok(new { message, devCode = code })
            : Ok(new { message });
    }

    [HttpPost("reset-password")]
    public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordRequest req)
    {
        var invalid = new { message = "Code invalide ou expiré." };

        var user = await userRepo.GetByEmailAsync(req.Email);
        if (user?.PasswordResetToken is not { } codeHash)
            return BadRequest(invalid);

        // L'essai est décompté avant la vérification, en une seule requête.
        var allowed = await db.Users
            .Where(u => u.Id == user.Id
                && u.PasswordResetToken == codeHash
                && u.PasswordResetExpiry > DateTime.UtcNow
                && u.PasswordResetAttempts < MaxResetAttempts)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.PasswordResetAttempts, u => u.PasswordResetAttempts + 1));

        if (allowed == 0 || !BCrypt.Net.BCrypt.Verify(req.Code, codeHash))
            return BadRequest(invalid);

        var passwordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);

        // Le filtre sur le code garantit qu'il ne sert qu'une fois.
        var changed = await db.Users
            .Where(u => u.Id == user.Id && u.PasswordResetToken == codeHash)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.PasswordHash, passwordHash)
                .SetProperty(u => u.PasswordResetToken, (string?)null)
                .SetProperty(u => u.PasswordResetExpiry, (DateTime?)null));

        if (changed == 0)
            return BadRequest(invalid);

        // Ferme les sessions ouvertes avec l'ancien mot de passe.
        await db.RefreshTokens
            .Where(t => t.UserId == user.Id && !t.IsRevoked)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.IsRevoked, true));

        return Ok(new { message = "Mot de passe réinitialisé." });
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<ActionResult<UserDto>> Me()
    {
        var userId = Guid.Parse(User.FindFirstValue("sub")!);
        var user = await userRepo.GetByIdAsync(userId);
        return user is null ? NotFound() : Ok(ToDto(user));
    }

    [HttpPut("me")]
    [Authorize]
    public async Task<ActionResult<UserDto>> UpdateProfile(UpdateProfileRequest req)
    {
        var userId = Guid.Parse(User.FindFirstValue("sub")!);
        var user = await userRepo.GetByIdAsync(userId);
        if (user is null) return NotFound();

        if (!string.IsNullOrEmpty(req.Pseudo)) user.Pseudo = req.Pseudo;
        if (req.HeightCm.HasValue) user.HeightCm = req.HeightCm;
        if (req.WeightKg.HasValue) user.WeightKg = req.WeightKg;
        if (req.Ftp.HasValue) user.Ftp = req.Ftp;
        if (req.MaxHrBpm.HasValue) user.MaxHrBpm = req.MaxHrBpm;
        if (!string.IsNullOrEmpty(req.Goal)) user.Goal = req.Goal;
        if (req.HomeLat.HasValue) user.HomeLat = req.HomeLat;
        if (req.HomeLng.HasValue) user.HomeLng = req.HomeLng;
        if (req.HomeCity != null) user.HomeCity = req.HomeCity;
        await userRepo.UpdateAsync(user);
        return Ok(ToDto(user));
    }

    private string GenerateAccessToken(User user)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwt.Secret));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var claims = new[]
        {
            new Claim("sub", user.Id.ToString()),
            new Claim("email", user.Email),
            new Claim("pseudo", user.Pseudo),
            new Claim("role", user.Role),
        };
        var token = new JwtSecurityToken(
            issuer: _jwt.Issuer,
            audience: _jwt.Audience,
            claims: claims,
            expires: DateTime.UtcNow.AddMinutes(15),
            signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    private async Task<string> CreateRefreshTokenAsync(Guid userId)
    {
        var value = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = userId,
            Token = value,
            ExpiresAt = DateTime.UtcNow.AddDays(7),
        });
        await db.SaveChangesAsync();
        return value;
    }

    private static UserDto ToDto(User u) => new(u.Id, u.Email, u.Pseudo, u.Role, u.HeightCm, u.WeightKg, u.Ftp, u.MaxHrBpm, u.Goal, u.HomeLat, u.HomeLng, u.HomeCity);
}
