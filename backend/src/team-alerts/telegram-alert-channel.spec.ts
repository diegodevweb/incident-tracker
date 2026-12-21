import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IncidentLevel, IncidentSource } from '@prisma/client';
import type { NewIncidentAlert } from './new-incident-alert';
import { TeamAlertsConfig } from './team-alerts.config';
import { TelegramAlertChannel } from './telegram-alert-channel';
import { agentFixMessage, agentTriageMessage } from './telegram-message';

const TOKEN = '123456:token-de-teste';

const alert: NewIncidentAlert = {
  id: 42,
  title: 'Nota rejeitada',
  priority: IncidentLevel.CRITICAL,
  source: IncidentSource.DASHBOARD,
  environment: 'production',
  companyName: 'Alfa Ltda',
  openedBy: 'Maria Souza',
};

const channelWith = (env: Record<string, string>) =>
  new TelegramAlertChannel(
    new TeamAlertsConfig({
      get: (key: string) => env[key],
    } as unknown as ConfigService),
  );

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('TelegramAlertChannel', () => {
  let fetchMock: jest.SpyInstance;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(jsonResponse(200, { ok: true }));
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const sentUrls = () =>
    (fetchMock.mock.calls as [string, RequestInit][]).map(([url]) => url);

  const sentBodies = () =>
    (fetchMock.mock.calls as [string, RequestInit][]).map(
      ([, init]) => JSON.parse(init.body as string) as Record<string, unknown>,
    );

  it('is off and sends nothing without configuration', async () => {
    const channel = channelWith({});

    expect(channel.enabled).toBe(false);
    await channel.sendNewIncidents([alert], 0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the message as HTML to every chat', async () => {
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111,-222',
      PANEL_URL: 'https://painel.exemplo.com',
    });

    await channel.sendNewIncidents([alert], 0);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentUrls()).toEqual([
      `https://api.telegram.org/bot${TOKEN}/sendMessage`,
      `https://api.telegram.org/bot${TOKEN}/sendMessage`,
    ]);
    expect(sentBodies()).toEqual([
      expect.objectContaining({ chat_id: '111', parse_mode: 'HTML' }),
      expect.objectContaining({ chat_id: '-222', parse_mode: 'HTML' }),
    ]);
    expect(sentBodies()[0].text).toContain(
      'https://painel.exemplo.com/dashboard/incidents/42',
    );
  });

  it('logs what Telegram answered, without throwing', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        ok: false,
        description: 'Bad Request: chat not found',
      }),
    );
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111',
    });

    await expect(channel.sendNewIncidents([alert], 0)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('400 Bad Request: chat not found'),
    );
  });

  it('never logs the bot token when the request fails', async () => {
    fetchMock.mockRejectedValue(
      new TypeError(`fetch failed for https://api.telegram.org/bot${TOKEN}`, {
        cause: { code: 'ENOTFOUND' },
      }),
    );
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111',
    });

    await channel.sendNewIncidents([alert], 0);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ENOTFOUND'));
    for (const [message] of warn.mock.calls as [string][]) {
      expect(message).not.toContain(TOKEN);
    }
  });

  it('waits and tries once more when Telegram asks to slow down', async () => {
    jest.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(429, { ok: false, parameters: { retry_after: 3 } }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111',
    });

    const sending = channel.sendNewIncidents([alert], 0);
    await jest.advanceTimersByTimeAsync(3_000);
    await sending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives up when Telegram asks for a long wait', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(429, {
        ok: false,
        description: 'Too Many Requests: retry after 600',
        parameters: { retry_after: 600 },
      }),
    );
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111',
    });

    await channel.sendNewIncidents([alert], 0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('429'));
  });

  it('sends the agent triage to every chat', async () => {
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111,-222',
      PANEL_URL: 'https://painel.exemplo.com',
    });
    const triage = {
      incidentId: 42,
      title: 'Nota rejeitada',
      companyName: 'Alfa Ltda',
      priority: IncidentLevel.ERROR,
      source: IncidentSource.DASHBOARD,
      category: 'Bug',
      suggestedPriority: null,
      suggestedN1: false,
      summary: 'Resumo',
      actionsTaken: null,
      nextSteps: null,
      questions: null,
      hasDraftReply: false,
      fixRepository: null,
    };

    await channel.sendAgentTriage(triage);

    const text = agentTriageMessage(triage, 'https://painel.exemplo.com');
    expect(sentBodies()).toEqual([
      expect.objectContaining({ chat_id: '111', text, parse_mode: 'HTML' }),
      expect.objectContaining({ chat_id: '-222', text, parse_mode: 'HTML' }),
    ]);
  });

  it('sends no triage without configuration', async () => {
    await channelWith({}).sendAgentTriage({} as never);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the fix event to every chat', async () => {
    const channel = channelWith({
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '111,-222',
      PANEL_URL: 'https://painel.exemplo.com',
    });
    const fix = {
      event: 'PR_OPENED' as const,
      incidentId: 42,
      title: 'Nota rejeitada',
      repository: 'acme/notas',
      summary: 'Troca o CFOP',
      pullRequestUrl: 'https://github.com/acme/notas/pull/7',
      failureReason: null,
    };

    await channel.sendAgentFix(fix);

    const text = agentFixMessage(fix, 'https://painel.exemplo.com');
    expect(sentBodies()).toEqual([
      expect.objectContaining({ chat_id: '111', text, parse_mode: 'HTML' }),
      expect.objectContaining({ chat_id: '-222', text, parse_mode: 'HTML' }),
    ]);
  });

  it('sends no fix event without configuration', async () => {
    await channelWith({}).sendAgentFix({} as never);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
