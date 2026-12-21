-- CreateTable
CREATE TABLE `IncidentTriage` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `incidentId` INTEGER NOT NULL,
    `cycleStartedAt` DATETIME(3) NOT NULL,
    `category` VARCHAR(191) NOT NULL,
    `suggestedPriority` ENUM('INFO', 'WARNING', 'ERROR', 'CRITICAL') NULL,
    `suggestedN1` BOOLEAN NOT NULL DEFAULT false,
    `summary` TEXT NOT NULL,
    `actionsTaken` TEXT NULL,
    `nextSteps` TEXT NULL,
    `questions` TEXT NULL,
    `draftReply` TEXT NULL,
    `sessionUrl` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `IncidentTriage_incidentId_cycleStartedAt_key`(`incidentId`, `cycleStartedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `IncidentTriage` ADD CONSTRAINT `IncidentTriage_incidentId_fkey` FOREIGN KEY (`incidentId`) REFERENCES `Incident`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

