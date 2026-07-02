namespace CycloTrackApi.API.Dtos;

public record RegisterRequest(string Email, string Pseudo, string Password, int? HeightCm, float? WeightKg);
public record LoginRequest(string Email, string Password);
public record AuthResponse(string AccessToken, UserDto User);
public record RefreshResponse(string AccessToken);
public record UserDto(Guid Id, string Email, string Pseudo, string Role, int? HeightCm, float? WeightKg, int? Ftp, int? MaxHrBpm, string? Goal, double? HomeLat, double? HomeLng, string? HomeCity);
public record UpdateProfileRequest(string? Pseudo, int? HeightCm, float? WeightKg, int? Ftp, int? MaxHrBpm, string? Goal, double? HomeLat, double? HomeLng, string? HomeCity);
public record ForgotPasswordRequest(string Email);
public record ResetPasswordRequest(string Email, string Code, string NewPassword);
