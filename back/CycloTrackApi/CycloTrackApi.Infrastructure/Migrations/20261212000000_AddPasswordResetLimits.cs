using CycloTrackApi.Infrastructure.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CycloTrackApi.Infrastructure.Migrations
{
    // Sans ces deux attributs (normalement dans le fichier .Designer.cs),
    // EF ignore la migration au démarrage.
    [DbContext(typeof(AppDbContext))]
    [Migration("20261212000000_AddPasswordResetLimits")]
    public partial class AddPasswordResetLimits : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "PasswordResetAttempts",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTime>(
                name: "PasswordResetWindowStart",
                table: "Users",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PasswordResetCodeCount",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "PasswordResetAttempts", table: "Users");
            migrationBuilder.DropColumn(name: "PasswordResetWindowStart", table: "Users");
            migrationBuilder.DropColumn(name: "PasswordResetCodeCount", table: "Users");
        }
    }
}
