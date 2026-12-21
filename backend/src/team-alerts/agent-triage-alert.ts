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
};
