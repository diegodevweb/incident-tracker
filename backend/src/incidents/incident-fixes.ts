import { IncidentFixStatus, Prisma } from '@prisma/client';
import type { FixDecision } from './dto/review-fix.dto';

/** As correções do agente no detalhe do chamado: a mais recente primeiro. */
export const INCIDENT_FIXES_QUERY = {
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  include: { reviewedBy: { select: { name: true } } },
} satisfies Prisma.Incident$fixesArgs;

export type IncidentFixRow = Prisma.IncidentFixGetPayload<{
  include: typeof INCIDENT_FIXES_QUERY.include;
}>;

/**
 * Correções ainda em aberto: uma versão nova do agente toma o lugar delas
 * (SUPERSEDED). Aprovada, com PR ou descartada já tem destino.
 */
export const OPEN_FIX_STATUSES: IncidentFixStatus[] = [
  IncidentFixStatus.PROPOSED,
  IncidentFixStatus.CHANGES_REQUESTED,
  IncidentFixStatus.FAILED,
];

/**
 * De onde cada decisão do admin pode partir. Aprovar depois de uma falha é
 * tentar de novo; o que já foi aprovado, virou PR ou foi substituído não volta.
 */
export const FIX_REVIEW_FROM: Record<FixDecision, IncidentFixStatus[]> = {
  APPROVE: [IncidentFixStatus.PROPOSED, IncidentFixStatus.FAILED],
  REQUEST_CHANGES: [IncidentFixStatus.PROPOSED, IncidentFixStatus.FAILED],
  DISCARD: OPEN_FIX_STATUSES,
};

export const FIX_REVIEW_TO: Record<FixDecision, IncidentFixStatus> = {
  APPROVE: IncidentFixStatus.APPROVED,
  REQUEST_CHANGES: IncidentFixStatus.CHANGES_REQUESTED,
  DISCARD: IncidentFixStatus.DISCARDED,
};

/** A correção como sai da API, sempre para admin ou para o próprio agente. */
export function toAgentFix(fix: IncidentFixRow) {
  return {
    id: fix.id,
    incidentId: fix.incidentId,
    triageId: fix.triageId,
    repository: fix.repository,
    baseCommit: fix.baseCommit,
    summary: fix.summary,
    patch: fix.patch,
    testsRun: fix.testsRun,
    status: fix.status,
    reviewedByName: fix.reviewedBy?.name ?? null,
    reviewedAt: fix.reviewedAt,
    reviewNote: fix.reviewNote,
    pullRequestUrl: fix.pullRequestUrl,
    failureReason: fix.failureReason,
    createdAt: fix.createdAt,
    updatedAt: fix.updatedAt,
  };
}
