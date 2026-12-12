using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CycloTrackApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddCommentsAndReactions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Idempotent : une partie du schéma a pu être créée à la main sur des bases existantes.
            migrationBuilder.Sql("""
                CREATE TABLE IF NOT EXISTS "Comments" (
                    "Id" uuid NOT NULL,
                    "RideId" uuid NOT NULL,
                    "UserId" uuid NOT NULL,
                    "Text" text NOT NULL,
                    "CreatedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "PK_Comments" PRIMARY KEY ("Id"),
                    CONSTRAINT "FK_Comments_Rides_RideId" FOREIGN KEY ("RideId") REFERENCES "Rides" ("Id") ON DELETE CASCADE,
                    CONSTRAINT "FK_Comments_Users_UserId" FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS "IX_Comments_RideId" ON "Comments" ("RideId");
                CREATE INDEX IF NOT EXISTS "IX_Comments_UserId" ON "Comments" ("UserId");

                CREATE TABLE IF NOT EXISTS "Reactions" (
                    "Id" uuid NOT NULL,
                    "RideId" uuid NOT NULL,
                    "UserId" uuid NOT NULL,
                    "Emoji" text NOT NULL,
                    "CreatedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "PK_Reactions" PRIMARY KEY ("Id"),
                    CONSTRAINT "FK_Reactions_Rides_RideId" FOREIGN KEY ("RideId") REFERENCES "Rides" ("Id") ON DELETE CASCADE,
                    CONSTRAINT "FK_Reactions_Users_UserId" FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS "IX_Reactions_RideId" ON "Reactions" ("RideId");
                CREATE INDEX IF NOT EXISTS "IX_Reactions_UserId" ON "Reactions" ("UserId");
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "Comments");
            migrationBuilder.DropTable(name: "Reactions");
        }
    }
}
