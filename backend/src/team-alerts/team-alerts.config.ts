import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type TelegramSettings = {
  botToken: string;
  chatIds: string[];
};

// O token que o @BotFather entrega: "123456789:AA...".
const BOT_TOKEN_PATTERN = /^\d+:[A-Za-z0-9_-]+$/;
// O id de uma conversa (negativo em grupos) ou o @nome de um canal.
const CHAT_ID_PATTERN = /^(-?\d+|@[A-Za-z0-9_]+)$/;

/**
 * Avisos de chamado novo no Telegram. Opcionais: sem TELEGRAM_BOT_TOKEN e
 * TELEGRAM_CHAT_ID a API funciona igual, só não avisa. PANEL_URL (o endereço
 * do painel) põe no aviso o link para o chamado.
 */
@Injectable()
export class TeamAlertsConfig {
  readonly telegram: TelegramSettings | null;
  readonly panelUrl: string | null;
  /** O que está errado na configuração, para o log de início da API. */
  readonly warnings: string[] = [];

  constructor(configService: ConfigService) {
    this.telegram = this.readTelegram(configService);
    this.panelUrl = this.readPanelUrl(configService);
  }

  private readTelegram(configService: ConfigService): TelegramSettings | null {
    const botToken =
      configService.get<string>('TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    const chatIds = (configService.get<string>('TELEGRAM_CHAT_ID') ?? '')
      .split(',')
      .map((chatId) => chatId.trim())
      .filter(Boolean);

    if (!botToken && chatIds.length === 0) {
      return null;
    }

    if (!botToken || chatIds.length === 0) {
      this.warnings.push(
        `Avisos no Telegram desligados: falta ${botToken ? 'TELEGRAM_CHAT_ID' : 'TELEGRAM_BOT_TOKEN'}`,
      );
      return null;
    }

    // Nunca repetir o token no log.
    if (!BOT_TOKEN_PATTERN.test(botToken)) {
      this.warnings.push(
        'Avisos no Telegram desligados: TELEGRAM_BOT_TOKEN não tem o formato do @BotFather (números, dois-pontos e o código)',
      );
      return null;
    }

    const invalidChatIds = chatIds.filter((id) => !CHAT_ID_PATTERN.test(id));

    if (invalidChatIds.length) {
      this.warnings.push(
        `Avisos no Telegram desligados: TELEGRAM_CHAT_ID inválido (${invalidChatIds.join(', ')})`,
      );
      return null;
    }

    return { botToken, chatIds };
  }

  private readPanelUrl(configService: ConfigService) {
    const value = configService.get<string>('PANEL_URL')?.trim();

    if (!value) {
      return null;
    }

    const url = URL.canParse(value) ? new URL(value) : null;

    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      this.warnings.push(
        'PANEL_URL ignorado: use o endereço completo do painel, como https://painel.exemplo.com',
      );
      return null;
    }

    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  }
}
