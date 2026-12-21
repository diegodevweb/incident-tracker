import { Logger } from '@nestjs/common';
import type { AgentConfig } from './agent.config';
import {
  AgentTriggerService,
  MAX_TRIGGER_ATTEMPTS,
  MIN_TRIGGER_INTERVAL_MS,
  TRIGGER_DEBOUNCE_MS,
  describeWork,
  parseRetryAfter,
  triggerText,
} from './agent-trigger.service';

const TRIGGER = {
  url: 'https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire',
  token: 'sk-ant-oat01-token-de-teste',
};

const jsonResponse = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const fired = () =>
  jsonResponse(200, {
    type: 'routine_fire',
    claude_code_session_id: 'session_01',
    claude_code_session_url: 'https://claude.ai/code/session_01',
  });

const serviceWith = (trigger: typeof TRIGGER | null = TRIGGER) =>
  new AgentTriggerService({
    apiToken: 'a'.repeat(64),
    trigger,
    includeWebhook: false,
    warnings: [],
  } as unknown as AgentConfig);

describe('AgentTriggerService', () => {
  let fetchMock: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(fired());
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const sentRequests = () =>
    (fetchMock.mock.calls as [string, RequestInit][]).map(([url, init]) => ({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string) as { text: string },
    }));

  it('does nothing without the trigger', async () => {
    const service = serviceWith(null);

    service.incidentNeedsTriage(1, 'NEW');
    await jest.advanceTimersByTimeAsync(MIN_TRIGGER_INTERVAL_MS * 2);

    expect(service.scheduled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits a little and fires once for a burst of tickets', async () => {
    const service = serviceWith();

    service.incidentNeedsTriage(1, 'NEW');
    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS / 2);
    service.incidentNeedsTriage(2, 'REOPENED');
    service.incidentNeedsTriage(1, 'NEW');

    expect(fetchMock).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS / 2);

    expect(sentRequests()).toEqual([
      {
        url: TRIGGER.url,
        headers: {
          authorization: `Bearer ${TRIGGER.token}`,
          'anthropic-version': '2023-06-01',
          'anthropic-beta': 'experimental-cc-routine-2026-04-01',
          'content-type': 'application/json',
        },
        body: {
          text: triggerText([
            { kind: 'triage', incidentId: 1, reason: 'NEW' },
            { kind: 'triage', incidentId: 2, reason: 'REOPENED' },
          ]),
        },
      },
    ]);
  });

  it('never fires twice within the minimum interval', async () => {
    const service = serviceWith();

    service.incidentNeedsTriage(1, 'NEW');
    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // O intervalo conta da tentativa anterior, não do chamado novo.
    service.incidentNeedsTriage(2, 'NEW');
    await jest.advanceTimersByTimeAsync(MIN_TRIGGER_INTERVAL_MS - 1_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentRequests()[1].body.text).toContain('#2 (novo)');
    expect(sentRequests()[1].body.text).not.toContain('#1');
  });

  it('waits what Anthropic asks for on 429 and keeps the batch', async () => {
    const service = serviceWith();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        429,
        {
          type: 'error',
          error: { type: 'rate_limit_error', message: 'limite' },
        },
        { 'retry-after': '1200' },
      ),
    );

    service.incidentNeedsTriage(7, 'NEW');
    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1_200_000 - 1_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentRequests()[1].body.text).toContain('#7 (novo)');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('429 limite'));
  });

  it(`gives up on a batch after ${MAX_TRIGGER_ATTEMPTS} failed attempts`, async () => {
    const service = serviceWith();
    fetchMock.mockRejectedValue(
      Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNRESET' },
      }),
    );

    service.incidentNeedsTriage(3, 'NEW');
    await jest.advanceTimersByTimeAsync(
      TRIGGER_DEBOUNCE_MS + MIN_TRIGGER_INTERVAL_MS * MAX_TRIGGER_ATTEMPTS,
    );

    expect(fetchMock).toHaveBeenCalledTimes(MAX_TRIGGER_ATTEMPTS);
    expect(warn).toHaveBeenCalledWith('Agente não acionado: ECONNRESET');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('#3'));
    expect(service.scheduled).toBe(false);
  });

  it.each([400, 401, 403, 404])(
    'does not retry when the configuration is wrong (%s)',
    async (status) => {
      const service = serviceWith();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(status, { type: 'error', error: { message: 'não' } }),
      );

      service.incidentNeedsTriage(4, 'NEW');
      await jest.advanceTimersByTimeAsync(
        TRIGGER_DEBOUNCE_MS + MIN_TRIGGER_INTERVAL_MS * 3,
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('CLAUDE_TRIGGER_TOKEN'),
      );
    },
  );

  it('never logs the trigger token', async () => {
    const service = serviceWith();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, {}));

    service.incidentNeedsTriage(5, 'NEW');
    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS);

    const logged = JSON.stringify([warn.mock.calls, error.mock.calls]);
    expect(logged).not.toContain(TRIGGER.token);
  });

  it('cancels the pending fire when the API stops', () => {
    const service = serviceWith();

    service.incidentNeedsTriage(6, 'NEW');
    expect(service.scheduled).toBe(true);

    service.onModuleDestroy();
    expect(service.scheduled).toBe(false);
  });

  it('fires for a reviewed fix, keeping only the latest decision', async () => {
    const service = serviceWith();

    service.fixReviewed(5, 9, 'CHANGES_REQUESTED');
    service.incidentNeedsTriage(9, 'NEW');
    service.fixReviewed(5, 9, 'APPROVED');
    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS);

    expect(sentRequests().map((request) => request.body.text)).toEqual([
      triggerText([
        { kind: 'fix', fixId: 5, incidentId: 9, outcome: 'APPROVED' },
        { kind: 'triage', incidentId: 9, reason: 'NEW' },
      ]),
    ]);
  });

  it('does nothing for a reviewed fix while disabled', async () => {
    const service = serviceWith(null);

    service.fixReviewed(5, 9, 'APPROVED');
    await jest.advanceTimersByTimeAsync(TRIGGER_DEBOUNCE_MS);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('triggerText', () => {
  it('only carries ticket numbers, never text written by the client', () => {
    expect(
      triggerText([
        { kind: 'triage', incidentId: 12, reason: 'NEW' },
        { kind: 'triage', incidentId: 15, reason: 'REOPENED' },
      ]),
    ).toBe(
      'Chamados que pediram triagem: #12 (novo), #15 (reaberto). Siga a ordem das instruções: correções aprovadas (GET /agent/fixes?status=APPROVED), ajustes pedidos (GET /agent/fixes?status=CHANGES_REQUESTED) e a fila de triagem (GET /agent/queue), que também traz o que ficou para trás.',
    );
  });

  it('lists reviewed fixes before the triage, never the review note', () => {
    expect(
      triggerText([
        { kind: 'triage', incidentId: 12, reason: 'NEW' },
        { kind: 'fix', fixId: 5, incidentId: 9, outcome: 'APPROVED' },
        { kind: 'fix', fixId: 6, incidentId: 10, outcome: 'CHANGES_REQUESTED' },
      ]),
    ).toMatch(
      /^Correções aprovadas: #5 \(chamado #9\)\. Correções com ajuste pedido: #6 \(chamado #10\)\. Chamados que pediram triagem: #12 \(novo\)\. Siga a ordem/,
    );
  });
});

describe('describeWork', () => {
  it('counts each kind of work for the log', () => {
    expect(
      describeWork([
        { kind: 'triage', incidentId: 1, reason: 'NEW' },
        { kind: 'triage', incidentId: 2, reason: 'NEW' },
        { kind: 'fix', fixId: 5, incidentId: 9, outcome: 'APPROVED' },
        { kind: 'fix', fixId: 6, incidentId: 9, outcome: 'CHANGES_REQUESTED' },
      ]),
    ).toBe('2 chamados para triagem, 1 correção aprovada, 1 ajuste pedido');
  });
});

describe('parseRetryAfter', () => {
  const now = Date.UTC(2026, 11, 21, 12, 0, 0);

  it.each([
    ['120', 120_000],
    ['0', 0],
    ['999999', 60 * 60_000],
    [new Date(now + 90_000).toUTCString(), 90_000],
    [new Date(now - 90_000).toUTCString(), 0],
    ['amanhã', null],
    [null, null],
  ])('reads %s as %s ms', (value, expected) => {
    expect(parseRetryAfter(value, now)).toBe(expected);
  });
});
