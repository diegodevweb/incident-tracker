import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TeamAlertChannel } from './team-alert-channel';
import { TeamAlertsModule } from './team-alerts.module';
import { TeamAlertsService } from './team-alerts.service';
import { TelegramAlertChannel } from './telegram-alert-channel';

const moduleWith = (env: Record<string, string>) =>
  Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        load: [() => env],
      }),
      TeamAlertsModule,
    ],
  }).compile();

describe('TeamAlertsModule', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends through Telegram', async () => {
    const moduleRef = await moduleWith({});

    expect(moduleRef.get(TeamAlertsService)).toBeInstanceOf(TeamAlertsService);
    expect(moduleRef.get(TeamAlertChannel)).toBe(
      moduleRef.get(TelegramAlertChannel),
    );
  });

  it('says on start that the alerts are on', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const moduleRef = await moduleWith({
      TELEGRAM_BOT_TOKEN: '123456:token-de-teste',
      TELEGRAM_CHAT_ID: '111',
    });

    await moduleRef.init();

    expect(moduleRef.get(TeamAlertChannel).enabled).toBe(true);
    expect(log).toHaveBeenCalledWith(
      'Avisos de chamado novo no Telegram ligados (1 conversa)',
    );
  });

  it('warns on start about a half-done configuration', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const moduleRef = await moduleWith({ TELEGRAM_BOT_TOKEN: '123456:abc' });

    await moduleRef.init();

    expect(moduleRef.get(TeamAlertChannel).enabled).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      'Avisos no Telegram desligados: falta TELEGRAM_CHAT_ID',
    );
  });
});
