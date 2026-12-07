import { FIRST_RESPONSE_TARGET_LABEL } from '../incidents/sla';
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
