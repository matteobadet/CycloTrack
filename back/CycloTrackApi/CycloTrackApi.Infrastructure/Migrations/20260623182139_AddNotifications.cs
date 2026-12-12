using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CycloTrackApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddNotifications : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Idempotent : une partie du schéma a pu être créée à la main sur des bases existantes.
            migrationBuilder.Sql("""
                CREATE TABLE IF NOT EXISTS "Challenges" (
                    "Id" uuid NOT NULL,
                    "CreatorId" uuid NOT NULL,
                    "Title" text NOT NULL,
                    "Type" text NOT NULL,
                    "TargetValue" real NOT NULL,
                    "StartDate" timestamp with time zone NOT NULL,
                    "EndDate" timestamp with time zone NOT NULL,
                    "CreatedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "PK_Challenges" PRIMARY KEY ("Id"),
                    CONSTRAINT "FK_Challenges_Users_CreatorId" FOREIGN KEY ("CreatorId") REFERENCES "Users" ("Id") ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS "ChallengeParticipants" (
                    "ChallengeId" uuid NOT NULL,
                    "UserId" uuid NOT NULL,
                    "JoinedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "PK_ChallengeParticipants" PRIMARY KEY ("ChallengeId", "UserId"),
                    CONSTRAINT "FK_ChallengeParticipants_Challenges_ChallengeId" FOREIGN KEY ("ChallengeId") REFERENCES "Challenges" ("Id") ON DELETE CASCADE,
                    CONSTRAINT "FK_ChallengeParticipants_Users_UserId" FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE RESTRICT
                );

                CREATE INDEX IF NOT EXISTS "IX_Challenges_CreatorId" ON "Challenges" ("CreatorId");
                CREATE INDEX IF NOT EXISTS "IX_ChallengeParticipants_UserId" ON "ChallengeParticipants" ("UserId");

                CREATE TABLE IF NOT EXISTS "Notifications" (
                    "Id" uuid NOT NULL,
                    "UserId" uuid NOT NULL,
                    "Type" integer NOT NULL,
                    "Message" text NOT NULL,
                    "IsRead" boolean NOT NULL,
                    "RideId" uuid,
                    "CreatedAt" timestamp with time zone NOT NULL,
                    CONSTRAINT "PK_Notifications" PRIMARY KEY ("Id"),
                    CONSTRAINT "FK_Notifications_Users_UserId" FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS "IX_Notifications_UserId" ON "Notifications" ("UserId");
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Notifications");
        }
    }
}
