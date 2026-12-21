import { IncidentLevel, IncidentSource } from '@prisma/client';

/** O que a equipe recebe fora do painel quando o agente termina uma triagem. */
export type AgentTriageAlert = {
  incidentId: number;
  title: string;
  companyName: string;
  priority: IncidentLevel;
  source: IncidentSource;
  category: string;
  /** Nula quando o agente concorda com a criticidade do chamado. */
  suggestedPriority: IncidentLevel | null;
  suggestedN1: boolean;
  summary: string;
  actionsTaken: string | null;
  nextSteps: string | null;
  questions: string | null;
  /** O rascunho em si fica no painel, onde o admin revisa antes de enviar. */
  hasDraftReply: boolean;
  /** O repositório da correção que veio junto, esperando aprovação. */
  fixRepository: string | null;
};

/** O que aconteceu com uma correção do agente fora da triagem. */
export type AgentFixEvent =
  /** Versão nova, depois de um ajuste pedido: espera aprovação. */
  | 'PROPOSED'
  /** O agente abriu o PR da correção aprovada. */
  | 'PR_OPENED'
  /** O agente não conseguiu aplicar o diff ou abrir o PR. */
  | 'FAILED';

export type AgentFixAlert = {
  event: AgentFixEvent;
  incidentId: number;
  title: string;
  repository: string;
  summary: string;
  pullRequestUrl: string | null;
  failureReason: string | null;
};
