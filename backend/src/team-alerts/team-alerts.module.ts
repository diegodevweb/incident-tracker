import { Module } from '@nestjs/common';
import { TeamAlertChannel } from './team-alert-channel';
import { TeamAlertsConfig } from './team-alerts.config';
import { TeamAlertsService } from './team-alerts.service';
import { TelegramAlertChannel } from './telegram-alert-channel';

@Module({
  providers: [
    TeamAlertsConfig,
    TelegramAlertChannel,
    {
      provide: TeamAlertChannel,
      useExisting: TelegramAlertChannel,
    },
    TeamAlertsService,
  ],
  exports: [TeamAlertsService],
})
export class TeamAlertsModule {}
