import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  IncidentFixStatus,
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
import { ReviewFixDto } from './dto/review-fix.dto';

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

const PATCH =
  'diff --git a/src/cfop.ts b/src/cfop.ts\n@@ -1 +1 @@\n-5101\n+5102\n';

const fix = {
  id: 5,
  incidentId: 10,
  triageId: 3,
  repository: 'acme/notas',
  baseCommit: 'abc1234',
  summary: 'Troca o CFOP padrão para 5102.',
  patch: PATCH,
  testsRun: 'npm test: ok',
  status: IncidentFixStatus.PROPOSED,
  reviewedById: null,
  reviewedAt: null,
  reviewNote: null,
  pullRequestUrl: null,
  failureReason: null,
  createdAt: new Date('2026-10-05T12:05:00Z'),
  updatedAt: new Date('2026-10-05T12:05:00Z'),
  reviewedBy: null,
};

describe('IncidentsService and the triage agent', () => {
  let prisma: {
    incident: {
      findUnique: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      update: jest.Mock;
      create: jest.Mock;
    };
    incidentFix: { findFirst: jest.Mock; updateMany: jest.Mock };
    company: { findUnique: jest.Mock };
    user: { findMany: jest.Mock };
  };
  let agentTrigger: {
    incidentNeedsTriage: jest.Mock;
    fixReviewed: jest.Mock;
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
    fixes: [fix],
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      incident: {
        findUnique: jest.fn().mockResolvedValue(incidentRow()),
        findUniqueOrThrow: jest.fn().mockResolvedValue(incidentRow()),
        update: jest.fn().mockResolvedValue(incidentRow()),
        create: jest.fn().mockResolvedValue(incidentRow()),
      },
      incidentFix: {
        findFirst: jest.fn().mockResolvedValue({ id: 5 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      company: { findUnique: jest.fn().mockResolvedValue({ id: 7 }) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    agentTrigger = {
      incidentNeedsTriage: jest.fn(),
      fixReviewed: jest.fn(),
      includesWebhook: false,
    };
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

    it('brings the proposed fixes to the admin, and never to the client', async () => {
      const adminDetail = await service.getIncident(10, admin);
      const clientDetail = await service.getIncident(10, client);

      expect(adminDetail).toHaveProperty('agentFixes', [
        expect.objectContaining({
          id: 5,
          repository: 'acme/notas',
          patch: PATCH,
          status: IncidentFixStatus.PROPOSED,
          reviewedByName: null,
        }),
      ]);
      expect(adminDetail).not.toHaveProperty('fixes');
      expect(clientDetail).not.toHaveProperty('agentFixes');
      expect(clientDetail).not.toHaveProperty('fixes');
      expect(JSON.stringify(clientDetail)).not.toContain('acme/notas');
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

describe('IncidentsService reviewing a fix', () => {
  let prisma: {
    incident: { findUniqueOrThrow: jest.Mock };
    incidentFix: { findFirst: jest.Mock; updateMany: jest.Mock };
  };
  let agentTrigger: { fixReviewed: jest.Mock };
  let service: IncidentsService;

  const review = (decision: ReviewFixDto['decision'], note?: string) =>
    Object.assign(new ReviewFixDto(), { decision, note });

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-10-05T13:00:00Z') });
    prisma = {
      incident: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 10,
          companyId: 7,
          createdAt: new Date('2026-10-05T12:00:00Z'),
          priority: IncidentLevel.ERROR,
          status: IncidentStatus.OPEN,
          firstRespondedAt: null,
          responsePriority: null,
          reopenedAt: null,
          reopenRespondedAt: null,
          reopenResponsePriority: null,
          n1ClassifiedAt: null,
          deletedAt: null,
          attachments: [],
          events: [],
          comments: [],
          triages: [],
          fixes: [{ ...fix, status: IncidentFixStatus.APPROVED }],
        }),
      },
      incidentFix: {
        findFirst: jest.fn().mockResolvedValue({ id: 5 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    agentTrigger = { fixReviewed: jest.fn() };
    service = new IncidentsService(
      prisma as unknown as PrismaService,
      {
        uploadObject: jest.fn(),
        deleteObject: jest.fn(),
        getDownloadUrl: jest.fn(),
      },
      {} as TeamAlertsService,
      agentTrigger as unknown as AgentTriggerService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const updateArgs = () =>
    (
      prisma.incidentFix.updateMany.mock.calls as [
        [{ where: unknown; data: unknown }],
      ]
    )[0][0];

  it('approves a proposed fix and sends the agent to open the PR', async () => {
    const detail = await service.reviewFix(
      10,
      5,
      review('APPROVE', 'Título do PR: corrige o CFOP'),
      admin,
    );

    expect(prisma.incidentFix.findFirst).toHaveBeenCalledWith({
      where: { id: 5, incidentId: 10, incident: { deletedAt: null } },
      select: { id: true },
    });
    expect(updateArgs()).toEqual({
      where: {
        id: 5,
        status: {
          in: [IncidentFixStatus.PROPOSED, IncidentFixStatus.FAILED],
        },
      },
      data: {
        status: IncidentFixStatus.APPROVED,
        reviewedById: 1,
        reviewedAt: new Date('2026-10-05T13:00:00Z'),
        reviewNote: 'Título do PR: corrige o CFOP',
        failureReason: null,
      },
    });
    expect(agentTrigger.fixReviewed).toHaveBeenCalledWith(5, 10, 'APPROVED');
    expect(detail).toHaveProperty('agentFixes', [
      expect.objectContaining({ status: IncidentFixStatus.APPROVED }),
    ]);
  });

  it('asks for changes with the note the agent will follow', async () => {
    await service.reviewFix(
      10,
      5,
      review('REQUEST_CHANGES', 'Cubra também o CFOP 6102'),
      admin,
    );

    expect(updateArgs()).toMatchObject({
      data: {
        status: IncidentFixStatus.CHANGES_REQUESTED,
        reviewNote: 'Cubra também o CFOP 6102',
      },
    });
    expect(updateArgs().data).not.toHaveProperty('failureReason');
    expect(agentTrigger.fixReviewed).toHaveBeenCalledWith(
      5,
      10,
      'CHANGES_REQUESTED',
    );
  });

  it('refuses to ask for changes without saying which', async () => {
    await expect(
      service.reviewFix(10, 5, review('REQUEST_CHANGES', ''), admin),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.incidentFix.updateMany).not.toHaveBeenCalled();
    expect(agentTrigger.fixReviewed).not.toHaveBeenCalled();
  });

  it('discards without waking the agent', async () => {
    await service.reviewFix(10, 5, review('DISCARD'), admin);

    expect(updateArgs()).toMatchObject({
      where: {
        status: {
          in: [
            IncidentFixStatus.PROPOSED,
            IncidentFixStatus.CHANGES_REQUESTED,
            IncidentFixStatus.FAILED,
          ],
        },
      },
      data: { status: IncidentFixStatus.DISCARDED, reviewNote: null },
    });
    expect(agentTrigger.fixReviewed).not.toHaveBeenCalled();
  });

  it('answers 409 when the fix already moved on', async () => {
    prisma.incidentFix.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.reviewFix(10, 5, review('APPROVE'), admin),
    ).rejects.toThrow(ConflictException);
    expect(agentTrigger.fixReviewed).not.toHaveBeenCalled();
  });

  it('answers 404 for a fix of another or a deleted ticket', async () => {
    prisma.incidentFix.findFirst.mockResolvedValue(null);

    await expect(
      service.reviewFix(10, 5, review('APPROVE'), admin),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.incidentFix.updateMany).not.toHaveBeenCalled();
  });
});
