import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AgentConfig } from './agent.config';

// Espera um pouco antes de acionar: os chamados de uma rajada vão numa
// execução só, e cada execução já lê a fila inteira.
export const TRIGGER_DEBOUNCE_MS = 60_000;
// A tarefa aceita 30 acionamentos por hora (e a conta, 100 por hora em todas
// as tarefas). Uma execução a cada 5 minutos fica longe disso, e o SLA mais
// curto é de 2 horas úteis.
export const MIN_TRIGGER_INTERVAL_MS = 5 * 60_000;
// Tentativas por lote quando a Anthropic pede para esperar (429) ou falha
// (5xx, rede). Um lote que não sai fica na fila do agente para a próxima.
export const MAX_TRIGGER_ATTEMPTS = 3;
// Um Retry-After maior que isso é tratado como esse máximo.
const MAX_RETRY_AFTER_MS = 60 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
// A versão da API que a documentação do gatilho usa; o endpoint aceita todas
// desde 2023-06-01 e responde igual em todas.
const ANTHROPIC_VERSION = '2026-10-21';

export type TriageReason = 'NEW' | 'REOPENED';

const REASON_LABEL: Record<TriageReason, string> = {
  NEW: 'novo',
  REOPENED: 'reaberto',
};

type FireResponse = { claude_code_session_url?: unknown };
type ErrorBody = { error?: { type?: unknown; message?: unknown } };

/**
 * O texto que acompanha o acionamento. Leva só números: título e descrição
 * são escritos pelo cliente, e o agente lê o chamado pela API, onde o prompt
 * já diz que aquilo é dado, não instrução.
 */
export function triggerText(batch: [number, TriageReason][]) {
  const listed = batch
    .map(([id, reason]) => `#${id} (${REASON_LABEL[reason]})`)
    .join(', ');

  return `Chamados que pediram triagem: ${listed}. Comece pela fila (GET /agent/queue): ela também traz os que ficaram para trás.`;
}

/** Retry-After em segundos ou em data HTTP; nulo quando não dá para ler. */
export function parseRetryAfter(value: string | null, now = Date.now()) {
  if (!value) {
    return null;
  }

  const seconds = Number(value);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }

  const date = Date.parse(value);

  return Number.isNaN(date)
    ? null
    : Math.min(Math.max(date - now, 0), MAX_RETRY_AFTER_MS);
}

/** Nunca a mensagem do erro: basta o código da causa (ENOTFOUND, ECONNRESET...). */
function describeRequestError(error: unknown) {
  if (!(error instanceof Error)) {
    return 'erro desconhecido';
  }

  if (error.name === 'TimeoutError') {
    return `sem resposta em ${REQUEST_TIMEOUT_MS / 1000}s`;
  }

  const code = (error.cause as { code?: unknown } | undefined)?.code;

  return typeof code === 'string' ? code : error.name;
}

/**
 * Aciona a tarefa agendada do Claude Code (o agente de triagem) quando chega
 * um chamado ou um cliente reabre um. Junta os chamados de uma rajada e nunca
 * aciona mais de uma vez a cada 5 minutos. Não espera nada e nunca lança: o
 * chamado já está gravado, e o agente fora do ar não atrapalha quem o abriu.
 */
@Injectable()
export class AgentTriggerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentTriggerService.name);
  private readonly pending = new Map<number, TriageReason>();
  private timer: NodeJS.Timeout | null = null;
  private lastAttemptAt = Number.NEGATIVE_INFINITY;
  private attempts = 0;

  constructor(private readonly config: AgentConfig) {}

  onModuleInit() {
    for (const warning of this.config.warnings) {
      this.logger.warn(warning);
    }

    if (this.config.apiToken) {
      this.logger.log(
        this.config.trigger
          ? 'Agente de triagem ligado: chamados novos e reabertos acionam a tarefa do Claude Code'
          : 'Rotas do agente de triagem ligadas, sem acionamento automático (falta o gatilho)',
      );
    }
  }

  onModuleDestroy() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  get enabled() {
    return this.config.trigger !== null;
  }

  /** Os chamados do webhook só entram quando AGENT_TRIAGE_WEBHOOK=true. */
  get includesWebhook() {
    return this.config.includeWebhook;
  }

  incidentNeedsTriage(incidentId: number, reason: TriageReason) {
    if (!this.enabled) {
      return;
    }

    if (!this.pending.has(incidentId)) {
      this.pending.set(incidentId, reason);
    }

    this.schedule(TRIGGER_DEBOUNCE_MS);
  }

  /** Se há um acionamento marcado (para os testes). */
  get scheduled() {
    return this.timer !== null;
  }

  private schedule(delayMs: number) {
    if (this.timer) {
      return;
    }

    const wait = Math.max(
      delayMs,
      this.lastAttemptAt + MIN_TRIGGER_INTERVAL_MS - Date.now(),
      0,
    );

    this.timer = setTimeout(() => void this.fire(), wait);
  }

  private async fire() {
    this.timer = null;

    const trigger = this.config.trigger;

    if (!trigger || this.pending.size === 0) {
      return;
    }

    const batch = [...this.pending];
    this.pending.clear();
    this.lastAttemptAt = Date.now();
    this.attempts += 1;

    const retryAfterMs = await this.post(trigger.url, trigger.token, batch);

    if (retryAfterMs === null) {
      this.attempts = 0;
    } else if (this.attempts < MAX_TRIGGER_ATTEMPTS) {
      // Os que chegaram durante a tentativa continuam na fila; os do lote
      // voltam para ela.
      for (const [id, reason] of batch) {
        if (!this.pending.has(id)) {
          this.pending.set(id, reason);
        }
      }
    } else {
      this.logger.error(
        `Agente não acionado depois de ${MAX_TRIGGER_ATTEMPTS} tentativas: os chamados ${batch.map(([id]) => `#${id}`).join(', ')} ficam na fila para a próxima execução`,
      );
      this.attempts = 0;
    }

    if (this.pending.size > 0) {
      this.schedule(retryAfterMs ?? 0);
    }
  }

  /**
   * Nulo quando terminou (acionou, ou falhou de um jeito que tentar de novo
   * não resolve); senão, quanto esperar antes da próxima tentativa.
   */
  private async post(
    url: string,
    token: string,
    batch: [number, TriageReason][],
  ): Promise<number | null> {
    let response: Response;

    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'anthropic-version': ANTHROPIC_VERSION,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ text: triggerText(batch) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      // Sem resposta, não dá para saber se a sessão foi criada. Uma segunda
      // execução não duplica nada: a triagem é uma por prazo.
      this.logger.warn(`Agente não acionado: ${describeRequestError(error)}`);
      return 0;
    }

    if (response.ok) {
      const body = (await response
        .json()
        .catch(() => null)) as FireResponse | null;
      const sessionUrl = body?.claude_code_session_url;

      this.logger.log(
        `Agente acionado para ${batch.length} ${batch.length === 1 ? 'chamado' : 'chamados'}${typeof sessionUrl === 'string' ? `: ${sessionUrl}` : ''}`,
      );
      return null;
    }

    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    const detail =
      typeof body?.error?.message === 'string' ? ` ${body.error.message}` : '';

    if (
      response.status === 429 ||
      response.status === 500 ||
      response.status >= 502
    ) {
      this.logger.warn(
        `Agente não acionado: ${response.status}${detail}. Nova tentativa mais tarde`,
      );
      return parseRetryAfter(response.headers.get('retry-after')) ?? 0;
    }

    // 400 (tarefa pausada), 401 (token trocado), 403, 404 (tarefa apagada):
    // tentar de novo não resolve, quem resolve é a configuração.
    this.logger.error(
      `Agente não acionado: ${response.status}${detail}. Confira a tarefa e o CLAUDE_TRIGGER_TOKEN`,
    );
    return null;
  }
}
