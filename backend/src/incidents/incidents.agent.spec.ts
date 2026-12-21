import {
  IncidentLevel,
  IncidentSource,
  IncidentStatus,
  UserRole,
} from '@prisma/client';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { PrismaService } from '../prisma/prisma.service';
import { IncidentsService } from './incidents.service';
import { TeamAlertsService } from '../team-alerts/team-alerts.service';
import { AgentTriggerService } from '../agent/agent-trigger.service';
import { CreateIncidentDto } from './dto/create-incident.dto';

const admin: JwtPayload = {
  sub: 1,
  email: 'admin@example.com',
  role: UserRole.ADMIN,
  companyId: null,
};
const client: JwtPayload = {
  sub: 2,
  email: 'cliente@example.com',
  role: UserRole.CLIENT,
  companyId: 7,
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const print = {
  buffer: PNG,
  originalname: 'print.png',
  mimetype: 'image/png',
  size: PNG.length,
};

const triage = {
  id: 3,
  incidentId: 10,
  cycleStartedAt: new Date('2026-10-05T12:00:00Z'),
  category: 'Bug',
  suggestedPriority: IncidentLevel.CRITICAL,
  suggestedN1: false,
  summary: 'Rejeição 539: CFOP errado no cadastro.',
  actionsTaken: null,
  nextSteps: 'Corrigir o cadastro com o cliente.',
  questions: 'O cliente mudou o cadastro?',
  draftReply: 'Olá! Pode conferir o CFOP do produto?',
  sessionUrl: 'https://claude.ai/code/session_01',
  createdAt: new Date('2026-10-05T12:05:00Z'),
};

describe('IncidentsService and the triage agent', () => {
  let prisma: {
    incident: { findUnique: jest.Mock; update: jest.Mock; create: jest.Mock };
    company: { findUnique: jest.Mock };
    user: { findMany: jest.Mock };
  };
  let agentTrigger: {
    incidentNeedsTriage: jest.Mock;
    includesWebhook: boolean;
  };
  let service: IncidentsService;

  const incidentRow = (overrides: Record<string, unknown> = {}) => ({
    id: 10,
    companyId: 7,
    title: 'Nota rejeitada',
    description: 'A nota não sai',
    correctiveActions: null,
    status: IncidentStatus.OPEN,
    priority: IncidentLevel.ERROR,
    source: IncidentSource.DASHBOARD,
    environment: 'production',
    createdAt: new Date('2026-10-05T12:00:00Z'),
    updatedAt: new Date('2026-10-05T12:00:00Z'),
    firstRespondedAt: null,
    responsePriority: null,
    reopenedAt: null,
    reopenRespondedAt: null,
    reopenResponsePriority: null,
    n1ClassifiedAt: null,
    deletedAt: null,
    company: { id: 7, name: 'Alfa' },
    createdBy: { id: 2, name: 'Cliente' },
    deletedBy: null,
    attachments: [],
    logs: [],
    events: [],
    comments: [],
    triages: [triage],
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      incident: {
        findUnique: jest.fn().mockResolvedValue(incidentRow()),
        update: jest.fn().mockResolvedValue(incidentRow()),
        create: jest.fn().mockResolvedValue(incidentRow()),
      },
      company: { findUnique: jest.fn().mockResolvedValue({ id: 7 }) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    agentTrigger = { incidentNeedsTriage: jest.fn(), includesWebhook: false };
    service = new IncidentsService(
      prisma as unknown as PrismaService,
      {
        uploadObject: jest.fn(({ key }: { key: string }) =>
          Promise.resolve({ key }),
        ),
        deleteObject: jest.fn(),
        getDownloadUrl: jest.fn().mockResolvedValue('https://signed.example/x'),
      },
      { newIncident: jest.fn() } as unknown as TeamAlertsService,
      agentTrigger as unknown as AgentTriggerService,
    );
  });

  describe('the triage in the ticket detail', () => {
    it('goes to the admin', async () => {
      const detail = await service.getIncident(10, admin);

      expect(detail).toHaveProperty('agentTriages', [
        {
          id: 3,
          cycleStartedAt: triage.cycleStartedAt,
          category: 'Bug',
          suggestedPriority: IncidentLevel.CRITICAL,
          suggestedN1: false,
          summary: triage.summary,
          actionsTaken: null,
          nextSteps: triage.nextSteps,
          questions: triage.questions,
          draftReply: triage.draftReply,
          sessionUrl: triage.sessionUrl,
          createdAt: triage.createdAt,
        },
      ]);
      expect(detail).not.toHaveProperty('triages');
    });

    it('never goes to the client, not even the draft reply', async () => {
      const detail = await service.getIncident(10, client);

      expect(detail).not.toHaveProperty('agentTriages');
      expect(detail).not.toHaveProperty('triages');
      expect(JSON.stringify(detail)).not.toContain(triage.draftReply);
      expect(JSON.stringify(detail)).not.toContain(triage.questions);
    });

    it('stays out of the client answer after the client writes', async () => {
      prisma.incident.update.mockResolvedValue(
        incidentRow({ status: IncidentStatus.RESOLVED }),
      );

      const detail = await service.updateIncident(
        10,
        { status: IncidentStatus.RESOLVED },
        client,
      );

      expect(detail).not.toHaveProperty('agentTriages');
      expect(JSON.stringify(detail)).not.toContain(triage.summary);
    });
  });

  describe('firing the agent', () => {
    const newTicket = () =>
      Object.assign(new CreateIncidentDto(), {
        title: 'Nota rejeitada',
        description: 'A nota não sai',
        environment: 'production',
        priority: IncidentLevel.ERROR,
      });

    it('fires for a ticket a client opens', async () => {
      prisma.incident.create.mockResolvedValue(incidentRow({ id: 42 }));

      await service.createIncident(newTicket(), [print], client);

      expect(agentTrigger.incidentNeedsTriage).toHaveBeenCalledWith(42, 'NEW');
    });

    it('does not fire for a ticket the team opens: it is born answered', async () => {
      prisma.incident.create.mockResolvedValue(incidentRow({ id: 43 }));

      await expect(
        service.createIncident(
          Object.assign(newTicket(), { companyId: 7 }),
          [],
          admin,
        ),
      ).resolves.toMatchObject({ data: { id: 43 } });

      expect(agentTrigger.incidentNeedsTriage).not.toHaveBeenCalled();
    });

    it('fires when the client reopens a resolved ticket', async () => {
      prisma.incident.findUnique.mockResolvedValue(
        incidentRow({ status: IncidentStatus.RESOLVED }),
      );

      await service.updateIncident(10, { status: IncidentStatus.OPEN }, client);

      expect(agentTrigger.incidentNeedsTriage).toHaveBeenCalledWith(
        10,
        'REOPENED',
      );
    });

    it.each([
      [
        'the team reopens it',
        admin,
        incidentRow({ status: IncidentStatus.RESOLVED }),
        IncidentStatus.OPEN,
      ],
      [
        'the ticket is N1',
        client,
        incidentRow({
          status: IncidentStatus.RESOLVED,
          n1ClassifiedAt: new Date('2026-10-05T13:00:00Z'),
        }),
        IncidentStatus.OPEN,
      ],
      [
        'the client resolves it',
        client,
        incidentRow(),
        IncidentStatus.RESOLVED,
      ],
    ])('does not fire when %s', async (_, user, row, status) => {
      prisma.incident.findUnique.mockResolvedValue(row);

      await service.updateIncident(10, { status }, user);

      expect(agentTrigger.incidentNeedsTriage).not.toHaveBeenCalled();
    });

    it.each([
      [false, 0],
      [true, 1],
    ])(
      'fires for webhook tickets only when configured (%s)',
      async (includesWebhook, calls) => {
        agentTrigger.includesWebhook = includesWebhook;
        prisma.incident.create.mockResolvedValue(
          incidentRow({ id: 50, source: IncidentSource.WEBHOOK }),
        );

        await service.createErrorLog(
          {
            title: 'Falha na emissão',
            description: 'Timeout na SEFAZ',
            message: 'ETIMEDOUT',
            environment: 'production',
          },
          { id: 1, companyId: 7 },
        );

        expect(agentTrigger.incidentNeedsTriage).toHaveBeenCalledTimes(calls);
      },
    );
  });
});
