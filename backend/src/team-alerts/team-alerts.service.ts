import { Injectable, Logger } from '@nestjs/common';
import type { AgentFixAlert, AgentTriageAlert } from './agent-triage-alert';
import type { NewIncidentAlert } from './new-incident-alert';
import { TeamAlertChannel } from './team-alert-channel';

// O primeiro chamado de uma rajada sai na hora; os que chegam nos segundos
// seguintes vão juntos numa mensagem só. O webhook aceita centenas de erros
// por minuto, e o Telegram não entrega mais que uma mensagem por segundo na
// mesma conversa.
export const ALERT_INTERVAL_MS = 5_000;
// Os que passam disso numa rajada só entram na conta do "e mais N".
export const MAX_QUEUED_ALERTS = 20;

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Avisa a equipe, fora do painel, dos chamados que acabaram de chegar. */
@Injectable()
export class TeamAlertsService {
  private readonly logger = new Logger(TeamAlertsService.name);
  private queued: NewIncidentAlert[] = [];
  private omitted = 0;
  private sending: Promise<void> | null = null;

  constructor(private readonly channel: TeamAlertChannel) {}

  /**
   * Não espera o envio e nunca lança: o chamado já está gravado, e um
   * Telegram fora do ar não pode atrapalhar quem está abrindo o chamado.
   */
  newIncident(alert: NewIncidentAlert) {
    if (!this.channel.enabled) {
      return;
    }

    if (this.queued.length < MAX_QUEUED_ALERTS) {
      this.queued.push(alert);
    } else {
      this.omitted += 1;
    }

    this.sending ??= this.sendQueued();
  }

  /**
   * Uma mensagem por triagem, sem fila: o agente grava uma de cada vez. Como
   * o aviso de chamado novo, não espera o envio e nunca lança.
   */
  agentTriage(alert: AgentTriageAlert) {
    if (!this.channel.enabled) {
      return;
    }

    this.channel.sendAgentTriage(alert).catch((error: unknown) => {
      this.logger.error(
        `Triagem do chamado #${alert.incidentId} não enviada`,
        error instanceof Error ? error.stack : undefined,
      );
    });
  }

  /** Uma mensagem por evento de correção, como a triagem. */
  agentFix(alert: AgentFixAlert) {
    if (!this.channel.enabled) {
      return;
    }

    this.channel.sendAgentFix(alert).catch((error: unknown) => {
      this.logger.error(
        `Aviso da correção do chamado #${alert.incidentId} não enviado`,
        error instanceof Error ? error.stack : undefined,
      );
    });
  }

  /** Resolve quando a fila esvazia (para os testes). */
  async idle() {
    await this.sending;
  }

  private async sendQueued() {
    try {
      while (this.queued.length > 0) {
        const alerts = this.queued;
        const omitted = this.omitted;
        this.queued = [];
        this.omitted = 0;

        try {
          await this.channel.sendNewIncidents(alerts, omitted);
        } catch (error) {
          this.logger.error(
            `Aviso de ${alerts.length + omitted} chamado(s) novo(s) não enviado`,
            error instanceof Error ? error.stack : undefined,
          );
        }

        await wait(ALERT_INTERVAL_MS);
      }
    } finally {
      // Sem await entre a fila vazia e esta linha: nenhum aviso fica parado.
      this.sending = null;
    }
  }
}
