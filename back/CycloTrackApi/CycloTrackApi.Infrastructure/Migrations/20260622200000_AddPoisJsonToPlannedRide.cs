using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CycloTrackApi.Infrastructure.Migrations
{
    public partial class AddPoisJsonToPlannedRide : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Idempotent : une partie du schéma a pu être créée à la main sur des bases existantes.
            migrationBuilder.Sql("""
                ALTER TABLE "PlannedRides" ADD COLUMN IF NOT EXISTS "PoisJson" text;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PoisJson",
                table: "PlannedRides");
        }
    }
}
