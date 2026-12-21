import { Logger } from '@nestjs/common';
import { IncidentLevel, IncidentSource } from '@prisma/client';
import type { NewIncidentAlert } from './new-incident-alert';
import {
  ALERT_INTERVAL_MS,
  MAX_QUEUED_ALERTS,
  TeamAlertsService,
} from './team-alerts.service';

const alert = (id: number): NewIncidentAlert => ({
  id,
  title: `Chamado ${id}`,
  priority: IncidentLevel.ERROR,
  source: IncidentSource.DASHBOARD,
  environment: 'production',
  companyName: 'Alfa Ltda',
  openedBy: 'Maria Souza',
});

describe('TeamAlertsService', () => {
  let channel: {
    enabled: boolean;
    sendNewIncidents: jest.Mock;
    sendAgentTriage: jest.Mock;
    sendAgentFix: jest.Mock;
  };
  let service: TeamAlertsService;

  beforeEach(() => {
    jest.useFakeTimers();
    channel = {
      enabled: true,
      sendNewIncidents: jest.fn().mockResolvedValue(undefined),
      sendAgentTriage: jest.fn().mockResolvedValue(undefined),
      sendAgentFix: jest.fn().mockResolvedValue(undefined),
    };
    service = new TeamAlertsService(channel);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('sends the first ticket right away', () => {
    service.newIncident(alert(1));

    expect(channel.sendNewIncidents).toHaveBeenCalledTimes(1);
    expect(channel.sendNewIncidents).toHaveBeenCalledWith([alert(1)], 0);
  });

  it('groups the tickets of a burst into one message', async () => {
    service.newIncident(alert(1));
    service.newIncident(alert(2));
    service.newIncident(alert(3));

    expect(channel.sendNewIncidents).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(ALERT_INTERVAL_MS);

    expect(channel.sendNewIncidents).toHaveBeenCalledTimes(2);
    expect(channel.sendNewIncidents).toHaveBeenLastCalledWith(
      [alert(2), alert(3)],
      0,
    );
  });

  it('sends right away again once the burst is over', async () => {
    service.newIncident(alert(1));
    await jest.advanceTimersByTimeAsync(ALERT_INTERVAL_MS);
    await service.idle();

    service.newIncident(alert(2));

    expect(channel.sendNewIncidents).toHaveBeenCalledTimes(2);
    expect(channel.sendNewIncidents).toHaveBeenLastCalledWith([alert(2)], 0);
  });

  it('only counts the tickets of a burst that do not fit', async () => {
    service.newIncident(alert(0));
    for (let id = 1; id <= MAX_QUEUED_ALERTS + 5; id++) {
      service.newIncident(alert(id));
    }

    await jest.advanceTimersByTimeAsync(ALERT_INTERVAL_MS);

    const [alerts, omitted] = channel.sendNewIncidents.mock.calls[1] as [
      NewIncidentAlert[],
      number,
    ];
    expect(alerts).toHaveLength(MAX_QUEUED_ALERTS);
    expect(omitted).toBe(5);
  });

  it('keeps going after a failed send', async () => {
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    channel.sendNewIncidents.mockRejectedValueOnce(new Error('fora do ar'));

    service.newIncident(alert(1));
    service.newIncident(alert(2));
    await jest.advanceTimersByTimeAsync(ALERT_INTERVAL_MS);

    expect(channel.sendNewIncidents).toHaveBeenLastCalledWith([alert(2)], 0);
    expect(logError).toHaveBeenCalledWith(
      'Aviso de 1 chamado(s) novo(s) não enviado',
      expect.stringContaining('fora do ar'),
    );
  });

  it('does nothing when the channel is off', async () => {
    channel.enabled = false;

    service.newIncident(alert(1));
    await jest.advanceTimersByTimeAsync(ALERT_INTERVAL_MS);

    expect(channel.sendNewIncidents).not.toHaveBeenCalled();
  });

  describe('agentTriage', () => {
    const triage = {
      incidentId: 42,
      title: 'Nota rejeitada',
      companyName: 'Alfa Ltda',
      priority: IncidentLevel.ERROR,
      source: IncidentSource.DASHBOARD,
      category: 'Bug',
      suggestedPriority: null,
      suggestedN1: false,
      summary: 'Resumo',
      actionsTaken: null,
      nextSteps: null,
      questions: null,
      hasDraftReply: false,
      fixRepository: null,
    };

    it('sends each triage right away', () => {
      service.agentTriage(triage);

      expect(channel.sendAgentTriage).toHaveBeenCalledWith(triage);
    });

    it('sends nothing while the channel is off', () => {
      channel.enabled = false;

      service.agentTriage(triage);

      expect(channel.sendAgentTriage).not.toHaveBeenCalled();
    });

    it('only logs a failed delivery', async () => {
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      channel.sendAgentTriage.mockRejectedValueOnce(new Error('fora do ar'));

      expect(() => service.agentTriage(triage)).not.toThrow();
      await jest.advanceTimersByTimeAsync(0);

      expect(error).toHaveBeenCalledWith(
        'Triagem do chamado #42 não enviada',
        expect.any(String),
      );
    });
  });

  describe('agentFix', () => {
    const fix = {
      event: 'PR_OPENED' as const,
      incidentId: 42,
      title: 'Nota rejeitada',
      repository: 'acme/notas',
      summary: 'Troca o CFOP',
      pullRequestUrl: 'https://github.com/acme/notas/pull/7',
      failureReason: null,
    };

    it('sends each fix event right away', () => {
      service.agentFix(fix);

      expect(channel.sendAgentFix).toHaveBeenCalledWith(fix);
    });

    it('sends nothing while the channel is off', () => {
      channel.enabled = false;

      service.agentFix(fix);

      expect(channel.sendAgentFix).not.toHaveBeenCalled();
    });

    it('only logs a failed delivery', async () => {
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      channel.sendAgentFix.mockRejectedValueOnce(new Error('fora do ar'));

      expect(() => service.agentFix(fix)).not.toThrow();
      await jest.advanceTimersByTimeAsync(0);

      expect(error).toHaveBeenCalledWith(
        'Aviso da correção do chamado #42 não enviado',
        expect.any(String),
      );
    });
  });
});
