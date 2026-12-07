import { IncidentLevel, IncidentSource } from '@prisma/client';

/** O que a equipe precisa saber de um chamado que acabou de chegar. */
export type NewIncidentAlert = {
  id: number;
  title: string;
  priority: IncidentLevel;
  source: IncidentSource;
  environment: string;
  companyName: string;
  /** Quem abriu pelo painel; o webhook não tem autor. */
  openedBy: string | null;
};

export function toNewIncidentAlert(incident: {
  id: number;
  title: string;
  priority: IncidentLevel;
  source: IncidentSource;
  environment: string;
  company: { name: string };
  createdBy?: { name: string } | null;
}): NewIncidentAlert {
  return {
    id: incident.id,
    title: incident.title,
    priority: incident.priority,
    source: incident.source,
    environment: incident.environment,
    companyName: incident.company.name,
    openedBy: incident.createdBy?.name ?? null,
  };
}

// Os mesmos nomes do painel (frontend/lib/labels.ts): quem abre pelo painel
// escolhe Baixa/Média/Alta/Crítica; o webhook manda níveis de log.
const DASHBOARD_PRIORITY_LABEL: Record<IncidentLevel, string> = {
  INFO: 'Baixa',
  WARNING: 'Média',
  ERROR: 'Alta',
  CRITICAL: 'Crítica',
};

const WEBHOOK_PRIORITY_LABEL: Record<IncidentLevel, string> = {
  INFO: 'Informativo',
  WARNING: 'Aviso',
  ERROR: 'Erro',
  CRITICAL: 'Crítico',
};

export const priorityLabel = (
  priority: IncidentLevel,
  source: IncidentSource,
) =>
  source === IncidentSource.DASHBOARD
    ? DASHBOARD_PRIORITY_LABEL[priority]
    : WEBHOOK_PRIORITY_LABEL[priority];

const ENVIRONMENT_LABEL: Record<string, string> = {
  production: 'Produção',
  staging: 'Homologação',
  local: 'Local',
};

// O webhook pode mandar qualquer texto como ambiente: o que não é conhecido
// aparece como veio.
export const environmentLabel = (environment: string) =>
  ENVIRONMENT_LABEL[environment] ?? environment;

// Do mais grave para o menos grave, para a lista de uma rajada.
export const PRIORITY_SEVERITY: Record<IncidentLevel, number> = {
  CRITICAL: 0,
  ERROR: 1,
  WARNING: 2,
  INFO: 3,
};
