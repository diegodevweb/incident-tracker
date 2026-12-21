import { FIRST_RESPONSE_TARGET_LABEL } from '../incidents/sla';
import type { AgentFixAlert, AgentTriageAlert } from './agent-triage-alert';
import {
  type NewIncidentAlert,
  PRIORITY_SEVERITY,
  environmentLabel,
  priorityLabel,
} from './new-incident-alert';

// Numa rajada, a lista mostra os mais graves; o resto vira "e mais N". Com os
// textos cortados, a mensagem fica longe do limite de 4096 caracteres.
export const MAX_LISTED_INCIDENTS = 8;
const MAX_TITLE_LENGTH = 200;
const MAX_LISTED_TITLE_LENGTH = 80;
const MAX_NAME_LENGTH = 60;

/**
 * O texto vai com parse_mode HTML: sem escape, um título com "<" faria o
 * Telegram recusar a mensagem inteira. As aspas protegem o href dos links.
 */
export const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const clip = (text: string, maxLength: number) =>
  text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;

const plain = (text: string, maxLength: number) =>
  escapeHtml(clip(text.trim(), maxLength));

const link = (url: string, label: string) =>
  `<a href="${escapeHtml(url)}">${label}</a>`;

const incidentUrl = (panelUrl: string, id: number) =>
  `${panelUrl}/dashboard/incidents/${id}`;

/**
 * A mensagem do Telegram para os chamados que acabaram de chegar: o chamado
 * inteiro quando é um só, uma lista quando vieram vários juntos.
 */
export function newIncidentsMessage(
  alerts: NewIncidentAlert[],
  omitted: number,
  panelUrl: string | null,
) {
  if (alerts.length === 1 && omitted === 0) {
    return singleIncidentMessage(alerts[0], panelUrl);
  }

  return incidentListMessage(alerts, omitted, panelUrl);
}

function singleIncidentMessage(
  alert: NewIncidentAlert,
  panelUrl: string | null,
) {
  const lines = [
    `🆕 <b>Novo chamado #${alert.id}</b>`,
    `<b>${plain(alert.title, MAX_TITLE_LENGTH)}</b>`,
    '',
    `Cliente: ${plain(alert.companyName, MAX_NAME_LENGTH)}`,
    `Criticidade: ${priorityLabel(alert.priority, alert.source)} (responder ${FIRST_RESPONSE_TARGET_LABEL[alert.priority]})`,
    `Ambiente: ${plain(environmentLabel(alert.environment), MAX_NAME_LENGTH)}`,
    alert.openedBy
      ? `Aberto no painel por ${plain(alert.openedBy, MAX_NAME_LENGTH)}`
      : 'Aberto pelo webhook',
  ];

  if (panelUrl) {
    lines.push('', link(incidentUrl(panelUrl, alert.id), 'Abrir no painel'));
  }

  return lines.join('\n');
}

function incidentListMessage(
  alerts: NewIncidentAlert[],
  omitted: number,
  panelUrl: string | null,
) {
  const listed = [...alerts]
    .sort(
      (a, b) =>
        PRIORITY_SEVERITY[a.priority] - PRIORITY_SEVERITY[b.priority] ||
        a.id - b.id,
    )
    .slice(0, MAX_LISTED_INCIDENTS);
  const notListed = alerts.length - listed.length + omitted;

  const lines = [
    `🆕 <b>${alerts.length + omitted} chamados novos</b>`,
    '',
    ...listed.map((alert) => {
      const id = panelUrl
        ? link(incidentUrl(panelUrl, alert.id), `#${alert.id}`)
        : `#${alert.id}`;

      return `• ${id} ${priorityLabel(alert.priority, alert.source)} · ${plain(alert.companyName, MAX_NAME_LENGTH)}: ${plain(alert.title, MAX_LISTED_TITLE_LENGTH)}`;
    }),
  ];

  if (notListed > 0) {
    lines.push(`… e mais ${notListed}`);
  }

  if (panelUrl) {
    lines.push('', link(`${panelUrl}/dashboard/incidents`, 'Abrir no painel'));
  }

  return lines.join('\n');
}

// Cada parte da triagem cortada no seu limite: somadas, ficam longe dos 4096
// caracteres do Telegram (que conta o texto já sem as tags e os escapes).
const MAX_CATEGORY_LENGTH = 100;
const MAX_SUMMARY_LENGTH = 900;
const MAX_SECTION_LENGTH = 600;

/**
 * A triagem do agente no Telegram: o que ele entendeu, o que fez, o que
 * propõe e o que precisa saber. O rascunho de resposta ao cliente fica só no
 * painel, onde o admin revisa antes de enviar.
 */
export function agentTriageMessage(
  alert: AgentTriageAlert,
  panelUrl: string | null,
) {
  const current = priorityLabel(alert.priority, alert.source);
  const lines = [
    `🤖 <b>Triagem do chamado #${alert.incidentId}</b>`,
    `<b>${plain(alert.title, MAX_TITLE_LENGTH)}</b>`,
    '',
    `Cliente: ${plain(alert.companyName, MAX_NAME_LENGTH)}`,
    `Criticidade: ${current} (responder ${FIRST_RESPONSE_TARGET_LABEL[alert.priority]})`,
    `Categoria: ${plain(alert.category, MAX_CATEGORY_LENGTH)}`,
  ];

  if (alert.suggestedPriority) {
    lines.push(
      `⚠️ Sugere mudar a criticidade para ${priorityLabel(alert.suggestedPriority, alert.source)}`,
    );
  }

  if (alert.suggestedN1) {
    lines.push('⚠️ Sugere classificar como N1');
  }

  lines.push('', '<b>Resumo</b>', plain(alert.summary, MAX_SUMMARY_LENGTH));

  const sections: [string, string | null][] = [
    ['O que já fez', alert.actionsTaken],
    ['Próximos passos', alert.nextSteps],
    ['Dúvidas para a equipe', alert.questions],
  ];

  for (const [title, text] of sections) {
    if (text?.trim()) {
      lines.push('', `<b>${title}</b>`, plain(text, MAX_SECTION_LENGTH));
    }
  }

  if (alert.fixRepository) {
    lines.push(
      '',
      `🛠 <b>Correção proposta</b> em ${plain(alert.fixRepository, MAX_NAME_LENGTH)}: revise o diff e aprove no painel. Nada vai para o repositório antes disso.`,
    );
  }

  if (alert.hasDraftReply) {
    lines.push('', '✍️ Tem um rascunho de resposta ao cliente no painel.');
  }

  if (panelUrl) {
    lines.push(
      '',
      link(incidentUrl(panelUrl, alert.incidentId), 'Abrir no painel'),
    );
  }

  return lines.join('\n');
}

const FIX_HEADLINE: Record<AgentFixAlert['event'], string> = {
  PROPOSED: '🛠 <b>Nova versão da correção do chamado #{id}</b>',
  PR_OPENED: '✅ <b>PR aberto para o chamado #{id}</b>',
  FAILED: '⚠️ <b>Não consegui abrir o PR do chamado #{id}</b>',
};

/**
 * O que aconteceu com uma correção: versão nova esperando aprovação, PR
 * aberto (o merge e o deploy são da equipe) ou falha ao aplicar o diff.
 */
export function agentFixMessage(alert: AgentFixAlert, panelUrl: string | null) {
  const lines = [
    FIX_HEADLINE[alert.event].replace('{id}', String(alert.incidentId)),
    `<b>${plain(alert.title, MAX_TITLE_LENGTH)}</b>`,
    '',
    `Repositório: ${plain(alert.repository, MAX_NAME_LENGTH)}`,
  ];

  if (alert.event === 'PROPOSED') {
    lines.push(
      '',
      plain(alert.summary, MAX_SUMMARY_LENGTH),
      '',
      'Revise o diff e aprove no painel.',
    );
  }

  if (alert.event === 'PR_OPENED' && alert.pullRequestUrl) {
    lines.push(
      '',
      link(alert.pullRequestUrl, 'Ver o pull request'),
      'O merge e o deploy ficam com você.',
    );
  }

  if (alert.event === 'FAILED') {
    lines.push(
      '',
      `Motivo: ${plain(alert.failureReason ?? 'não informado', MAX_SECTION_LENGTH)}`,
      '',
      'No painel, tente de novo ou peça um ajuste.',
    );
  }

  if (panelUrl) {
    lines.push(
      '',
      link(incidentUrl(panelUrl, alert.incidentId), 'Abrir no painel'),
    );
  }

  return lines.join('\n');
}
