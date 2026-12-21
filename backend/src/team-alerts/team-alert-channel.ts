import type { AgentFixAlert, AgentTriageAlert } from './agent-triage-alert';
import type { NewIncidentAlert } from './new-incident-alert';

/**
 * Por onde a equipe recebe os avisos fora do painel (hoje, o Telegram). A regra
 * de quando avisar fica no TeamAlertsService; o canal só formata e entrega.
 */
export abstract class TeamAlertChannel {
  /** Desligado quando falta configuração: aí nada é enviado. */
  abstract readonly enabled: boolean;

  /**
   * Um aviso com os chamados novos. `omitted` conta os que chegaram na mesma
   * rajada mas não cabem na lista. Não deve lançar: falha de entrega só vai
   * para o log.
   */
  abstract sendNewIncidents(
    alerts: NewIncidentAlert[],
    omitted: number,
  ): Promise<void>;

  /** A triagem que o agente acabou de gravar. Também não deve lançar. */
  abstract sendAgentTriage(alert: AgentTriageAlert): Promise<void>;

  /** Correção nova, PR aberto ou falha. Também não deve lançar. */
  abstract sendAgentFix(alert: AgentFixAlert): Promise<void>;
}
