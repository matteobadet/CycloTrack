using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CycloTrackApi.Infrastructure.Migrations
{
    public partial class AddRideFeedbackAfter : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Idempotent : une partie du schéma a pu être créée à la main sur des bases existantes.
            migrationBuilder.Sql("""
                ALTER TABLE "Rides" ADD COLUMN IF NOT EXISTS "FeelAfter" integer;
                ALTER TABLE "Rides" ADD COLUMN IF NOT EXISTS "CommentAfter" text;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "FeelAfter", table: "Rides");
            migrationBuilder.DropColumn(name: "CommentAfter", table: "Rides");
        }
    }
}
