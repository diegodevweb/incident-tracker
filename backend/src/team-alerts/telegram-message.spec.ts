import { IncidentLevel, IncidentSource } from '@prisma/client';
import type { AgentFixAlert, AgentTriageAlert } from './agent-triage-alert';
import type { NewIncidentAlert } from './new-incident-alert';
import {
  MAX_LISTED_INCIDENTS,
  agentFixMessage,
  agentTriageMessage,
  newIncidentsMessage,
} from './telegram-message';

const PANEL = 'https://painel.exemplo.com';

const alert = (
  overrides: Partial<NewIncidentAlert> = {},
): NewIncidentAlert => ({
  id: 42,
  title: 'Nota rejeitada na filial 3',
  priority: IncidentLevel.CRITICAL,
  source: IncidentSource.DASHBOARD,
  environment: 'production',
  companyName: 'Alfa Ltda',
  openedBy: 'Maria Souza',
  ...overrides,
});

describe('newIncidentsMessage', () => {
  it('describes a single ticket with the panel names, the target and the link', () => {
    expect(newIncidentsMessage([alert()], 0, PANEL)).toBe(
      [
        '🆕 <b>Novo chamado #42</b>',
        '<b>Nota rejeitada na filial 3</b>',
        '',
        'Cliente: Alfa Ltda',
        'Criticidade: Crítica (responder até 2h úteis)',
        'Ambiente: Produção',
        'Aberto no painel por Maria Souza',
        '',
        '<a href="https://painel.exemplo.com/dashboard/incidents/42">Abrir no painel</a>',
      ].join('\n'),
    );
  });

  it('uses the log level names for a webhook ticket', () => {
    const text = newIncidentsMessage(
      [
        alert({
          source: IncidentSource.WEBHOOK,
          priority: IncidentLevel.ERROR,
          environment: 'qa-2',
          openedBy: null,
        }),
      ],
      0,
      PANEL,
    );

    expect(text).toContain('Criticidade: Erro (responder até 4h úteis)');
    expect(text).toContain('Ambiente: qa-2');
    expect(text).toContain('Aberto pelo webhook');
  });

  it('leaves the link out when the panel address is not set', () => {
    const text = newIncidentsMessage([alert()], 0, null);

    expect(text).not.toContain('<a ');
    expect(text.endsWith('Aberto no painel por Maria Souza')).toBe(true);
  });

  it('escapes what the client typed, so the HTML stays valid', () => {
    const text = newIncidentsMessage(
      [
        alert({
          title: 'Erro <b>"500"</b> & cia',
          companyName: 'A&B <Comércio>',
        }),
      ],
      0,
      PANEL,
    );

    expect(text).toContain(
      '<b>Erro &lt;b&gt;&quot;500&quot;&lt;/b&gt; &amp; cia</b>',
    );
    expect(text).toContain('Cliente: A&amp;B &lt;Comércio&gt;');
  });

  it('cuts a very long title', () => {
    const text = newIncidentsMessage(
      [alert({ title: 'x'.repeat(500) })],
      0,
      PANEL,
    );

    expect(text).toContain(`<b>${'x'.repeat(199)}…</b>`);
  });

  it('lists a burst, the most critical first', () => {
    const text = newIncidentsMessage(
      [
        alert({ id: 1, priority: IncidentLevel.INFO, title: 'Dúvida' }),
        alert({ id: 2, priority: IncidentLevel.CRITICAL, title: 'Fora do ar' }),
      ],
      0,
      PANEL,
    );

    expect(text).toBe(
      [
        '🆕 <b>2 chamados novos</b>',
        '',
        '• <a href="https://painel.exemplo.com/dashboard/incidents/2">#2</a> Crítica · Alfa Ltda: Fora do ar',
        '• <a href="https://painel.exemplo.com/dashboard/incidents/1">#1</a> Baixa · Alfa Ltda: Dúvida',
        '',
        '<a href="https://painel.exemplo.com/dashboard/incidents">Abrir no painel</a>',
      ].join('\n'),
    );
  });

  it('counts what did not fit in the list', () => {
    const alerts = Array.from({ length: MAX_LISTED_INCIDENTS + 2 }, (_, i) =>
      alert({ id: i + 1 }),
    );

    const text = newIncidentsMessage(alerts, 5, null);

    expect(text.startsWith('🆕 <b>15 chamados novos</b>')).toBe(true);
    expect(text.match(/^• /gm)).toHaveLength(MAX_LISTED_INCIDENTS);
    expect(text).toContain('… e mais 7');
  });

  it('turns a single alert plus omitted ones into a list', () => {
    const text = newIncidentsMessage([alert()], 3, null);

    expect(text).toContain('<b>4 chamados novos</b>');
    expect(text).toContain('… e mais 3');
  });

  it('stays under the Telegram limit with the longest possible fields', () => {
    const alerts = Array.from({ length: 20 }, (_, i) =>
      alert({
        id: 100000 + i,
        title: '&'.repeat(191),
        companyName: '<'.repeat(191),
      }),
    );

    // O Telegram conta o texto depois de ler o HTML: as entidades viram um
    // caractere e as tags somem.
    const visible = newIncidentsMessage(alerts, 999, PANEL)
      .replace(/<[^>]+>/g, '')
      .replace(/&[a-z]+;/g, '_');

    expect(visible.length).toBeLessThan(4096);
  });
});

describe('agentTriageMessage', () => {
  const triage = (
    overrides: Partial<AgentTriageAlert> = {},
  ): AgentTriageAlert => ({
    incidentId: 42,
    title: 'Nota rejeitada na filial 3',
    companyName: 'Alfa Ltda',
    priority: IncidentLevel.ERROR,
    source: IncidentSource.DASHBOARD,
    category: 'Bug',
    suggestedPriority: null,
    suggestedN1: false,
    summary: 'Rejeição 539: CFOP errado no cadastro do produto.',
    actionsTaken: null,
    nextSteps: null,
    questions: null,
    hasDraftReply: false,
    fixRepository: null,
    ...overrides,
  });

  it('says what the agent understood, with the link', () => {
    expect(agentTriageMessage(triage(), PANEL)).toBe(
      [
        '🤖 <b>Triagem do chamado #42</b>',
        '<b>Nota rejeitada na filial 3</b>',
        '',
        'Cliente: Alfa Ltda',
        'Criticidade: Alta (responder até 4h úteis)',
        'Categoria: Bug',
        '',
        '<b>Resumo</b>',
        'Rejeição 539: CFOP errado no cadastro do produto.',
        '',
        '<a href="https://painel.exemplo.com/dashboard/incidents/42">Abrir no painel</a>',
      ].join('\n'),
    );
  });

  it('highlights the suggestions and the questions for the team', () => {
    const text = agentTriageMessage(
      triage({
        suggestedPriority: IncidentLevel.CRITICAL,
        suggestedN1: true,
        actionsTaken: 'Achei o chamado #8, igual.',
        nextSteps: 'Corrigir o cadastro.',
        questions: 'O cliente mudou o cadastro?',
        hasDraftReply: true,
      }),
      PANEL,
    );

    expect(text).toContain('⚠️ Sugere mudar a criticidade para Crítica');
    expect(text).toContain('⚠️ Sugere classificar como N1');
    expect(text).toContain('<b>O que já fez</b>\nAchei o chamado #8, igual.');
    expect(text).toContain('<b>Próximos passos</b>\nCorrigir o cadastro.');
    expect(text).toContain(
      '<b>Dúvidas para a equipe</b>\nO cliente mudou o cadastro?',
    );
    expect(text).toContain('rascunho de resposta ao cliente no painel');
  });

  it('says when a fix waits for approval', () => {
    const text = agentTriageMessage(
      triage({ fixRepository: 'acme/notas' }),
      PANEL,
    );

    expect(text).toContain(
      '🛠 <b>Correção proposta</b> em acme/notas: revise o diff e aprove no painel. Nada vai para o repositório antes disso.',
    );
  });

  it('escapes what the agent wrote and keeps the message short', () => {
    const text = agentTriageMessage(
      triage({
        category: '<b>Bug</b>',
        summary: '<script>'.repeat(500),
        questions: 'x'.repeat(5_000),
      }),
      null,
    );

    expect(text).toContain('Categoria: &lt;b&gt;Bug&lt;/b&gt;');
    expect(text).not.toContain('<script>');
    expect(text).not.toContain('<a ');
    // O Telegram conta o texto sem as tags e com os escapes desfeitos.
    const visible = text
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
    expect(visible.length).toBeLessThan(4096);
  });
});

describe('agentFixMessage', () => {
  const fix = (overrides: Partial<AgentFixAlert> = {}): AgentFixAlert => ({
    event: 'PR_OPENED',
    incidentId: 42,
    title: 'Nota rejeitada na filial 3',
    repository: 'acme/notas',
    summary: 'Troca o CFOP padrão para 5102.',
    pullRequestUrl: 'https://github.com/acme/notas/pull/7',
    failureReason: null,
    ...overrides,
  });

  it('links the pull request and leaves merge and deploy to the team', () => {
    expect(agentFixMessage(fix(), PANEL)).toBe(
      [
        '✅ <b>PR aberto para o chamado #42</b>',
        '<b>Nota rejeitada na filial 3</b>',
        '',
        'Repositório: acme/notas',
        '',
        '<a href="https://github.com/acme/notas/pull/7">Ver o pull request</a>',
        'O merge e o deploy ficam com você.',
        '',
        '<a href="https://painel.exemplo.com/dashboard/incidents/42">Abrir no painel</a>',
      ].join('\n'),
    );
  });

  it('asks for a review of a new version', () => {
    const text = agentFixMessage(
      fix({ event: 'PROPOSED', pullRequestUrl: null }),
      PANEL,
    );

    expect(text).toContain('🛠 <b>Nova versão da correção do chamado #42</b>');
    expect(text).toContain('Troca o CFOP padrão para 5102.');
    expect(text).toContain('Revise o diff e aprove no painel.');
    expect(text).not.toContain('github.com');
  });

  it('says why the pull request was not opened, escaped', () => {
    const text = agentFixMessage(
      fix({
        event: 'FAILED',
        pullRequestUrl: null,
        failureReason: 'error: patch failed: <src/cfop.ts>:1',
      }),
      null,
    );

    expect(text).toContain('⚠️ <b>Não consegui abrir o PR do chamado #42</b>');
    expect(text).toContain(
      'Motivo: error: patch failed: &lt;src/cfop.ts&gt;:1',
    );
    expect(text).not.toContain('<a ');
  });
});
