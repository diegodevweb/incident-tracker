import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { AgentFixAlert, AgentTriageAlert } from './agent-triage-alert';
import type { NewIncidentAlert } from './new-incident-alert';
import { TeamAlertChannel } from './team-alert-channel';
import { type TelegramSettings, TeamAlertsConfig } from './team-alerts.config';
import {
  agentFixMessage,
  agentTriageMessage,
  newIncidentsMessage,
} from './telegram-message';

const TELEGRAM_API = 'https://api.telegram.org';
const REQUEST_TIMEOUT_MS = 10_000;
// Quando o Telegram pede para esperar (429), uma nova tentativa só se a espera
// for curta; mais que isso, o aviso é perdido e fica no log.
const MAX_RETRY_AFTER_SECONDS = 30;

type TelegramErrorBody = {
  description?: string;
  parameters?: { retry_after?: number };
};

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Nunca a mensagem do erro: a do fetch pode trazer a URL, que leva o token do
 * bot. O código da causa (ENOTFOUND, ECONNRESET...) basta para investigar.
 */
function describeRequestError(error: unknown) {
  if (!(error instanceof Error)) {
    return 'erro desconhecido';
  }

  if (error.name === 'TimeoutError') {
    return 'sem resposta em 10s';
  }

  const code = (error.cause as { code?: unknown } | undefined)?.code;

  return typeof code === 'string' ? code : error.name;
}

/** Envia os avisos pela Bot API do Telegram (sendMessage). */
@Injectable()
export class TelegramAlertChannel
  extends TeamAlertChannel
  implements OnModuleInit
{
  private readonly logger = new Logger(TelegramAlertChannel.name);

  constructor(private readonly config: TeamAlertsConfig) {
    super();
  }

  get enabled() {
    return this.config.telegram !== null;
  }

  onModuleInit() {
    for (const warning of this.config.warnings) {
      this.logger.warn(warning);
    }

    const telegram = this.config.telegram;

    if (telegram) {
      this.logger.log(
        `Avisos de chamado novo no Telegram ligados (${telegram.chatIds.length} ${telegram.chatIds.length === 1 ? 'conversa' : 'conversas'})`,
      );
    }
  }

  async sendNewIncidents(alerts: NewIncidentAlert[], omitted: number) {
    const telegram = this.config.telegram;

    if (!telegram) {
      return;
    }

    const text = newIncidentsMessage(alerts, omitted, this.config.panelUrl);

    await this.broadcast(telegram, text);
  }

  async sendAgentTriage(alert: AgentTriageAlert) {
    const telegram = this.config.telegram;

    if (!telegram) {
      return;
    }

    await this.broadcast(
      telegram,
      agentTriageMessage(alert, this.config.panelUrl),
    );
  }

  async sendAgentFix(alert: AgentFixAlert) {
    const telegram = this.config.telegram;

    if (!telegram) {
      return;
    }

    await this.broadcast(
      telegram,
      agentFixMessage(alert, this.config.panelUrl),
    );
  }

  private async broadcast(telegram: TelegramSettings, text: string) {
    await Promise.all(
      telegram.chatIds.map((chatId) =>
        this.sendMessage(telegram.botToken, chatId, text),
      ),
    );
  }

  private async sendMessage(
    botToken: string,
    chatId: string,
    text: string,
    isRetry = false,
  ): Promise<void> {
    let response: Response;

    try {
      response = await fetch(`${TELEGRAM_API}/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(
        `Aviso não enviado ao Telegram (conversa ${chatId}): ${describeRequestError(error)}`,
      );
      return;
    }

    if (response.ok) {
      return;
    }

    const body = (await response
      .json()
      .catch(() => null)) as TelegramErrorBody | null;
    const retryAfter = body?.parameters?.retry_after;

    if (
      response.status === 429 &&
      !isRetry &&
      typeof retryAfter === 'number' &&
      retryAfter <= MAX_RETRY_AFTER_SECONDS
    ) {
      await wait(retryAfter * 1000);
      return this.sendMessage(botToken, chatId, text, true);
    }

    this.logger.warn(
      `Aviso não enviado ao Telegram (conversa ${chatId}): ${response.status} ${body?.description ?? ''}`.trim(),
    );
  }
}
