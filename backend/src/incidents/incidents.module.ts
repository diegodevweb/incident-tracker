import { Module } from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { IncidentsController } from './incidents.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { WebhookKeysModule } from '../webhook-keys/webhook-keys.module';
import { TeamAlertsModule } from '../team-alerts/team-alerts.module';

@Module({
  providers: [IncidentsService],
  controllers: [IncidentsController],
  imports: [PrismaModule, StorageModule, WebhookKeysModule, TeamAlertsModule],
})
export class IncidentsModule {}
