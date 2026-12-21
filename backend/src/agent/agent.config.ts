import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type ClaudeTriggerSettings = {
  /** O endereço do gatilho de API da tarefa agendada do Claude Code. */
  url: string;
  /** O token do gatilho (sk-ant-oat01-...): só aciona aquela tarefa. */
  token: string;
};

// O token que o agente manda nas rotas /agent é aleatório e longo: com menos
// que isso, alguém pode ter colado outra coisa na variável.
export const MIN_AGENT_TOKEN_LENGTH = 32;

// Só o endpoint da Anthropic recebe o token do gatilho: um endereço digitado
// errado nunca leva o token para outro lugar. O id da tarefa começa com trig_.
const TRIGGER_URL_PATTERN =
  /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9_-]+\/fire$/;
const NO_WHITESPACE = /^\S+$/;

/**
 * O agente de triagem é opcional, como os avisos no Telegram:
 *
 * - AGENT_API_TOKEN: o token com que o agente chama as rotas /agent. Sem ele,
 *   as rotas respondem 401 e a tarefa nunca é acionada.
 * - CLAUDE_TRIGGER_URL e CLAUDE_TRIGGER_TOKEN: o gatilho de API da tarefa
 *   agendada (claude.ai/code). Sem eles, nada aciona a tarefa por aqui.
 * - AGENT_TRIAGE_WEBHOOK=true: também os chamados do webhook entram na fila.
 *   Desligado por padrão: o webhook manda rajadas de erros, e cada triagem
 *   gasta o limite de uso da assinatura.
 */
@Injectable()
export class AgentConfig {
  readonly apiToken: string | null;
  readonly trigger: ClaudeTriggerSettings | null;
  readonly includeWebhook: boolean;
  /** O que está errado na configuração, para o log de início da API. */
  readonly warnings: string[] = [];

  constructor(configService: ConfigService) {
    this.apiToken = this.readApiToken(configService);
    this.trigger = this.readTrigger(configService);
    this.includeWebhook =
      configService.get<string>('AGENT_TRIAGE_WEBHOOK')?.trim() === 'true';
  }

  private readApiToken(configService: ConfigService) {
    const token = configService.get<string>('AGENT_API_TOKEN')?.trim() ?? '';

    if (!token) {
      return null;
    }

    // Nunca repetir o token no log.
    if (token.length < MIN_AGENT_TOKEN_LENGTH || !NO_WHITESPACE.test(token)) {
      this.warnings.push(
        `Agente de triagem desligado: AGENT_API_TOKEN precisa ter ao menos ${MIN_AGENT_TOKEN_LENGTH} caracteres, sem espaços (gere com: openssl rand -hex 32)`,
      );
      return null;
    }

    return token;
  }

  private readTrigger(
    configService: ConfigService,
  ): ClaudeTriggerSettings | null {
    const url = configService.get<string>('CLAUDE_TRIGGER_URL')?.trim() ?? '';
    const token =
      configService.get<string>('CLAUDE_TRIGGER_TOKEN')?.trim() ?? '';

    if (!url && !token) {
      return null;
    }

    if (!url || !token) {
      this.warnings.push(
        `Acionamento do agente desligado: falta ${url ? 'CLAUDE_TRIGGER_TOKEN' : 'CLAUDE_TRIGGER_URL'}`,
      );
      return null;
    }

    if (!TRIGGER_URL_PATTERN.test(url)) {
      this.warnings.push(
        'Acionamento do agente desligado: CLAUDE_TRIGGER_URL precisa ser o endereço do gatilho de API da tarefa, como https://api.anthropic.com/v1/claude_code/routines/trig_.../fire',
      );
      return null;
    }

    if (!NO_WHITESPACE.test(token)) {
      this.warnings.push(
        'Acionamento do agente desligado: CLAUDE_TRIGGER_TOKEN não pode ter espaços',
      );
      return null;
    }

    // Acionar sem o agente conseguir ler os chamados só gastaria o limite de uso.
    if (!this.apiToken) {
      this.warnings.push(
        'Acionamento do agente desligado: sem AGENT_API_TOKEN o agente não consegue ler os chamados',
      );
      return null;
    }

    return { url, token };
  }
}
