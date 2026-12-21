import { IncidentTriage, Prisma } from '@prisma/client';

/** As triagens do agente no detalhe do chamado: a mais recente primeiro. */
export const INCIDENT_TRIAGES_QUERY = {
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
} satisfies Prisma.Incident$triagesArgs;

/** A triagem como sai da API, sempre para admin ou para o próprio agente. */
export function toAgentTriage(triage: IncidentTriage) {
  return {
    id: triage.id,
    cycleStartedAt: triage.cycleStartedAt,
    category: triage.category,
    suggestedPriority: triage.suggestedPriority,
    suggestedN1: triage.suggestedN1,
    summary: triage.summary,
    actionsTaken: triage.actionsTaken,
    nextSteps: triage.nextSteps,
    questions: triage.questions,
    draftReply: triage.draftReply,
    sessionUrl: triage.sessionUrl,
    createdAt: triage.createdAt,
  };
}
