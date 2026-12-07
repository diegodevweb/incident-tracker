import { ConfigService } from '@nestjs/config';
import { TeamAlertsConfig } from './team-alerts.config';

const TOKEN = '123456:token-de-teste';

const configWith = (env: Record<string, string | undefined>) =>
  new TeamAlertsConfig({
    get: (key: string) => env[key],
  } as unknown as ConfigService);

describe('TeamAlertsConfig', () => {
  it('stays off, without warnings, when nothing is set', () => {
    const config = configWith({});

    expect(config.telegram).toBeNull();
    expect(config.panelUrl).toBeNull();
    expect(config.warnings).toEqual([]);
  });

  it('turns on with a token and a chat', () => {
    const config = configWith({
      TELEGRAM_BOT_TOKEN: ` ${TOKEN} `,
      TELEGRAM_CHAT_ID: '987654321',
    });

    expect(config.telegram).toEqual({
      botToken: TOKEN,
      chatIds: ['987654321'],
    });
    expect(config.warnings).toEqual([]);
  });

  it('accepts several chats: people, groups and channels', () => {
    const config = configWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '987654321, -1001234567890,@equipe_suporte,',
    });

    expect(config.telegram?.chatIds).toEqual([
      '987654321',
      '-1001234567890',
      '@equipe_suporte',
    ]);
  });

  it.each([
    [{ TELEGRAM_BOT_TOKEN: TOKEN }, 'falta TELEGRAM_CHAT_ID'],
    [{ TELEGRAM_CHAT_ID: '987654321' }, 'falta TELEGRAM_BOT_TOKEN'],
  ])('stays off and says what is missing (%o)', (env, missing) => {
    const config = configWith(env);

    expect(config.telegram).toBeNull();
    expect(config.warnings).toEqual([expect.stringContaining(missing)]);
  });

  it('refuses a malformed token without repeating it in the warning', () => {
    const config = configWith({
      TELEGRAM_BOT_TOKEN: 'segredo colado errado',
      TELEGRAM_CHAT_ID: '987654321',
    });

    expect(config.telegram).toBeNull();
    expect(config.warnings).toHaveLength(1);
    expect(config.warnings[0]).not.toContain('segredo');
  });

  it('refuses a chat that is not an id or a @channel', () => {
    const config = configWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '987654321,+55 11 99999-9999',
    });

    expect(config.telegram).toBeNull();
    expect(config.warnings).toEqual([
      expect.stringContaining('+55 11 99999-9999'),
    ]);
  });

  it('keeps the panel address without the trailing slash', () => {
    expect(
      configWith({ PANEL_URL: 'https://painel.exemplo.com/' }).panelUrl,
    ).toBe('https://painel.exemplo.com');
    expect(configWith({ PANEL_URL: 'http://localhost:3000' }).panelUrl).toBe(
      'http://localhost:3000',
    );
  });

  it.each(['painel.exemplo.com', 'javascript:alert(1)'])(
    'ignores a panel address that is not http(s) (%s)',
    (value) => {
      const config = configWith({ PANEL_URL: value });

      expect(config.panelUrl).toBeNull();
      expect(config.warnings).toEqual([expect.stringContaining('PANEL_URL')]);
    },
  );
});
