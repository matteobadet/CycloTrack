using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CycloTrackApi.Infrastructure.Migrations
{
    public partial class AddHomeLocation : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Idempotent : une partie du schéma a pu être créée à la main sur des bases existantes.
            migrationBuilder.Sql("""
                ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "HomeLat" double precision;
                ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "HomeLng" double precision;
                ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "HomeCity" text;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "HomeLat", table: "Users");
            migrationBuilder.DropColumn(name: "HomeLng", table: "Users");
            migrationBuilder.DropColumn(name: "HomeCity", table: "Users");
        }
    }
}
