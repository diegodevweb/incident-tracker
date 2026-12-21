-- CreateTable
CREATE TABLE `IncidentFix` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `incidentId` INTEGER NOT NULL,
    `triageId` INTEGER NULL,
    `repository` VARCHAR(191) NOT NULL,
    `baseCommit` VARCHAR(40) NULL,
    `summary` TEXT NOT NULL,
    `patch` MEDIUMTEXT NOT NULL,
    `testsRun` TEXT NULL,
    `status` ENUM('PROPOSED', 'APPROVED', 'CHANGES_REQUESTED', 'DISCARDED', 'SUPERSEDED', 'PR_OPENED', 'FAILED') NOT NULL DEFAULT 'PROPOSED',
    `reviewedById` INTEGER NULL,
    `reviewedAt` DATETIME(3) NULL,
    `reviewNote` TEXT NULL,
    `pullRequestUrl` VARCHAR(191) NULL,
    `failureReason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `IncidentFix_incidentId_createdAt_idx`(`incidentId`, `createdAt`),
    INDEX `IncidentFix_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `IncidentFix` ADD CONSTRAINT `IncidentFix_incidentId_fkey` FOREIGN KEY (`incidentId`) REFERENCES `Incident`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IncidentFix` ADD CONSTRAINT `IncidentFix_triageId_fkey` FOREIGN KEY (`triageId`) REFERENCES `IncidentTriage`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IncidentFix` ADD CONSTRAINT `IncidentFix_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

