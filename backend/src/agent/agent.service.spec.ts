import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  AttachmentCategory,
  IncidentFixStatus,
  IncidentLevel,
  IncidentSource,
  IncidentStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { StorageService } from '../storage/storage.types';
import type { TeamAlertsService } from '../team-alerts/team-alerts.service';
import type { IncidentsService } from '../incidents/incidents.service';
import type { AgentConfig } from './agent.config';
import { AgentService } from './agent.service';
import { CreateTriageDto } from './dto/create-triage.dto';
import { ProposedFixDto } from './dto/proposed-fix.dto';
import { FixResultDto } from './dto/fix-result.dto';

// Segunda-feira, 14h em Brasília (UTC-3): dentro do expediente do SLA.
const NOW = new Date('2026-12-14T17:00:00.000Z');
const brt = (time: string, day = '2026-12-14') =>
  new Date(`${day}T${time}:00.000-03:00`);

const waitingIncident = (
  id: number,
  priority: IncidentLevel,
  createdAt: Date,
  overrides: Record<string, unknown> = {},
) => ({
  id,
  title: `Chamado ${id}`,
  priority,
  status: IncidentStatus.OPEN,
  source: IncidentSource.DASHBOARD,
  environment: 'production',
  createdAt,
  firstRespondedAt: null,
  responsePriority: null,
  reopenedAt: null,
  reopenRespondedAt: null,
  reopenResponsePriority: null,
  n1ClassifiedAt: null,
  company: { id: 2, name: 'Alfa Ltda' },
  triages: [] as { cycleStartedAt: Date }[],
  ...overrides,
});

const PATCH =
  'diff --git a/src/cfop.ts b/src/cfop.ts\n--- a/src/cfop.ts\n+++ b/src/cfop.ts\n@@ -1 +1 @@\n-5101\n+5102\n';

const fixRow = (overrides: Record<string, unknown> = {}) => ({
  id: 5,
  incidentId: 9,
  triageId: 1,
  repository: 'acme/notas',
  baseCommit: 'abc1234',
  summary: 'Troca o CFOP padrão para 5102.',
  patch: PATCH,
  testsRun: 'npm test: 120 ok',
  status: IncidentFixStatus.PROPOSED,
  reviewedById: null,
  reviewedAt: null,
  reviewNote: null,
  pullRequestUrl: null,
  failureReason: null,
  createdAt: NOW,
  updatedAt: NOW,
  reviewedBy: null,
  incident: { title: 'Nota rejeitada', deletedAt: null },
  ...overrides,
});

const fixBody = (overrides: Partial<ProposedFixDto> = {}): ProposedFixDto =>
  Object.assign(new ProposedFixDto(), {
    repository: 'acme/notas',
    baseCommit: 'abc1234',
    summary: 'Troca o CFOP padrão para 5102.',
    patch: PATCH,
    testsRun: 'npm test: 120 ok',
    ...overrides,
  });

describe('AgentService', () => {
  let prisma: {
    incident: { findMany: jest.Mock; findUnique: jest.Mock; count: jest.Mock };
    incidentTriage: { create: jest.Mock };
    incidentFix: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      updateMany: jest.Mock;
      create: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let storage: { getDownloadUrl: jest.Mock };
  let teamAlerts: { agentTriage: jest.Mock; agentFix: jest.Mock };
  let config: { includeWebhook: boolean };
  let service: AgentService;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    prisma = {
      incident: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      incidentTriage: { create: jest.fn() },
      incidentFix: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    // A transação roda com o mesmo mock: o que importa é a ordem das escritas.
    prisma.$transaction.mockImplementation(
      (write: (tx: typeof prisma) => Promise<unknown>) => write(prisma),
    );
    storage = {
      getDownloadUrl: jest
        .fn()
        .mockImplementation((key: string) =>
          Promise.resolve(`https://storage.exemplo.com/${key}?assinado`),
        ),
    };
    teamAlerts = { agentTriage: jest.fn(), agentFix: jest.fn() };
    config = { includeWebhook: false };
    service = new AgentService(
      prisma as unknown as PrismaService,
      storage as unknown as StorageService,
      teamAlerts as unknown as TeamAlertsService,
      { getSlaRules: () => [] } as unknown as IncidentsService,
      config as unknown as AgentConfig,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('getQueue', () => {
    const queueWhere = () =>
      (prisma.incident.findMany.mock.calls as [[{ where: unknown }]])[0][0]
        .where;

    it('asks only for tickets still waiting for the team', async () => {
      await service.getQueue({});

      expect(queueWhere()).toEqual({
        deletedAt: null,
        status: { not: IncidentStatus.RESOLVED },
        n1ClassifiedAt: null,
        source: IncidentSource.DASHBOARD,
        OR: [
          { reopenedAt: null, firstRespondedAt: null },
          { reopenedAt: { not: null }, reopenRespondedAt: null },
        ],
      });
    });

    it('includes webhook tickets only when configured', async () => {
      config.includeWebhook = true;

      await service.getQueue({});

      expect(queueWhere()).not.toHaveProperty('source');
    });

    it('skips what is already triaged and puts the closest deadline first', async () => {
      prisma.incident.findMany.mockResolvedValue([
        // Médio, aberto às 9h: vence amanhã às 9h.
        waitingIncident(3, IncidentLevel.WARNING, brt('09:00')),
        // Alto, aberto às 10h: vence às 14h (agora).
        waitingIncident(1, IncidentLevel.ERROR, brt('10:00')),
        // Crítico, já vencido, mas já tem triagem neste prazo.
        waitingIncident(4, IncidentLevel.CRITICAL, brt('11:00'), {
          triages: [{ cycleStartedAt: brt('11:00') }],
        }),
        // Crítico, aberto às 13h: vence às 15h.
        waitingIncident(2, IncidentLevel.CRITICAL, brt('13:00')),
        // Reaberto às 13h30: a triagem da abertura não vale para o prazo novo.
        waitingIncident(5, IncidentLevel.ERROR, brt('09:00', '2026-12-11'), {
          firstRespondedAt: brt('10:00', '2026-12-11'),
          responsePriority: IncidentLevel.ERROR,
          reopenedAt: brt('13:30'),
          triages: [{ cycleStartedAt: brt('09:00', '2026-12-11') }],
        }),
      ]);

      const queue = await service.getQueue({});

      expect(queue.total).toBe(4);
      expect(queue.items.map((item) => item.id)).toEqual([1, 2, 5, 3]);
      expect(queue.items[2].sla).toMatchObject({
        cycle: 'REOPENING',
        state: 'ON_TIME',
        dueAt: brt('17:30'),
      });
      expect(queue.items[0]).toEqual({
        id: 1,
        title: 'Chamado 1',
        company: { id: 2, name: 'Alfa Ltda' },
        priority: IncidentLevel.ERROR,
        status: IncidentStatus.OPEN,
        source: IncidentSource.DASHBOARD,
        environment: 'production',
        createdAt: brt('10:00'),
        reopenedAt: null,
        sla: expect.objectContaining({ state: 'AT_RISK' }) as unknown,
      });
    });

    it('returns at most the limit, but counts the whole queue', async () => {
      prisma.incident.findMany.mockResolvedValue([
        waitingIncident(1, IncidentLevel.ERROR, brt('10:00')),
        waitingIncident(2, IncidentLevel.ERROR, brt('11:00')),
        waitingIncident(3, IncidentLevel.ERROR, brt('12:00')),
      ]);

      const queue = await service.getQueue({ limit: 2 });

      expect(queue.total).toBe(3);
      expect(queue.items.map((item) => item.id)).toEqual([1, 2]);
    });
  });

  describe('getIncident', () => {
    const detailRow = (overrides: Record<string, unknown> = {}) => ({
      ...waitingIncident(9, IncidentLevel.ERROR, brt('10:00')),
      description: 'A nota não sai',
      correctiveActions: null,
      updatedAt: brt('10:00'),
      deletedAt: null,
      createdBy: { name: 'Maria Souza' },
      attachments: [
        {
          id: 1,
          filename: 'print.png',
          mimeType: 'image/png',
          category: AttachmentCategory.GENERAL,
          url: 'incidents/abc-print.png',
          createdAt: brt('10:00'),
        },
        {
          id: 2,
          filename: 'antigo.png',
          mimeType: 'image/png',
          category: AttachmentCategory.GENERAL,
          url: 'https://antigo.exemplo.com/antigo.png',
          createdAt: brt('10:00'),
        },
      ],
      logs: [
        {
          message: 'Rejeição 539',
          level: IncidentLevel.ERROR,
          occurredAt: brt('09:59'),
          metadata: { codigo: 539 },
          createdAt: brt('10:00'),
        },
      ],
      comments: [
        {
          message: 'Pode mandar o XML?',
          createdAt: brt('10:30'),
          author: { name: 'Ana Admin', role: UserRole.ADMIN },
        },
      ],
      triages: [],
      fixes: [],
      ...overrides,
    });

    it('returns the whole ticket with signed prints', async () => {
      prisma.incident.findUnique.mockResolvedValue(detailRow());

      const incident = await service.getIncident(9);

      expect(incident).toMatchObject({
        id: 9,
        description: 'A nota não sai',
        openedBy: 'Maria Souza',
        n1: false,
        company: { id: 2, name: 'Alfa Ltda' },
        logs: [{ message: 'Rejeição 539', metadata: { codigo: 539 } }],
        comments: [
          {
            authorName: 'Ana Admin',
            authorRole: UserRole.ADMIN,
            message: 'Pode mandar o XML?',
          },
        ],
        triages: [],
      });
      expect(incident.attachments.map((attachment) => attachment.url)).toEqual([
        'https://storage.exemplo.com/incidents/abc-print.png?assinado',
        'https://antigo.exemplo.com/antigo.png',
      ]);
    });

    it.each([
      ['missing', null],
      ['deleted', detailRow({ deletedAt: brt('11:00') })],
    ])('answers 404 for a %s ticket', async (_, row) => {
      prisma.incident.findUnique.mockResolvedValue(row);

      await expect(service.getIncident(9)).rejects.toThrow(NotFoundException);
    });
  });

  describe('searchIncidents', () => {
    it('searches title, description and corrective action, without deleted tickets', async () => {
      prisma.incident.findMany.mockResolvedValue([
        {
          ...waitingIncident(8, IncidentLevel.ERROR, brt('10:00')),
          description: 'x'.repeat(5_000),
          correctiveActions: 'Reemitir com o CFOP 5102',
          status: IncidentStatus.RESOLVED,
        },
      ]);
      prisma.incident.count.mockResolvedValue(1);

      const result = await service.searchIncidents({
        q: 'rejeição 539',
        status: IncidentStatus.RESOLVED,
      });

      const [[args]] = prisma.incident.findMany.mock.calls as [
        [{ where: unknown; take: number }],
      ];
      expect(args.where).toEqual({
        deletedAt: null,
        status: IncidentStatus.RESOLVED,
        OR: [
          { title: { contains: 'rejeição 539' } },
          { description: { contains: 'rejeição 539' } },
          { correctiveActions: { contains: 'rejeição 539' } },
        ],
      });
      expect(args.take).toBe(10);
      expect(result.total).toBe(1);
      expect(result.items[0].description).toHaveLength(1_000);
      expect(result.items[0].correctiveActions).toBe(
        'Reemitir com o CFOP 5102',
      );
    });
  });

  describe('createTriage', () => {
    const incidentRow = (overrides: Record<string, unknown> = {}) => ({
      id: 9,
      title: 'Nota rejeitada',
      priority: IncidentLevel.ERROR,
      source: IncidentSource.DASHBOARD,
      createdAt: brt('10:00'),
      reopenedAt: null,
      deletedAt: null,
      company: { name: 'Alfa Ltda' },
      ...overrides,
    });

    const body = (overrides: Partial<CreateTriageDto> = {}): CreateTriageDto =>
      Object.assign(new CreateTriageDto(), {
        category: 'Bug',
        suggestedPriority: IncidentLevel.CRITICAL,
        suggestedN1: false,
        summary: 'A rejeição 539 vem do CFOP errado no cadastro.',
        actionsTaken: 'Achei o chamado #8, igual, resolvido em novembro.',
        nextSteps: '',
        questions: 'O cliente mudou o cadastro do produto?',
        draftReply: 'Olá! Pode conferir o CFOP do produto?',
        ...overrides,
      });

    beforeEach(() => {
      prisma.incidentTriage.create.mockImplementation(
        ({
          data: { fixes, ...data },
        }: {
          data: { fixes?: { create: Record<string, unknown> } };
        }) =>
          Promise.resolve({
            id: 1,
            createdAt: NOW,
            ...data,
            fixes: fixes
              ? [fixRow({ ...fixes.create, id: 7, incident: undefined })]
              : [],
          }),
      );
    });

    const createdData = () =>
      (
        prisma.incidentTriage.create.mock.calls as [
          [{ data: Record<string, unknown> }],
        ]
      )[0][0].data;

    it('saves the triage for the current deadline and tells the team', async () => {
      prisma.incident.findUnique.mockResolvedValue(incidentRow());

      const triage = await service.createTriage(9, body());

      expect(createdData()).toEqual({
        incidentId: 9,
        cycleStartedAt: brt('10:00'),
        category: 'Bug',
        suggestedPriority: IncidentLevel.CRITICAL,
        suggestedN1: false,
        summary: 'A rejeição 539 vem do CFOP errado no cadastro.',
        actionsTaken: 'Achei o chamado #8, igual, resolvido em novembro.',
        nextSteps: null,
        questions: 'O cliente mudou o cadastro do produto?',
        draftReply: 'Olá! Pode conferir o CFOP do produto?',
        sessionUrl: null,
      });
      expect(triage).not.toHaveProperty('incidentId');
      expect(teamAlerts.agentTriage).toHaveBeenCalledWith({
        incidentId: 9,
        title: 'Nota rejeitada',
        companyName: 'Alfa Ltda',
        priority: IncidentLevel.ERROR,
        source: IncidentSource.DASHBOARD,
        category: 'Bug',
        suggestedPriority: IncidentLevel.CRITICAL,
        suggestedN1: false,
        summary: 'A rejeição 539 vem do CFOP errado no cadastro.',
        actionsTaken: 'Achei o chamado #8, igual, resolvido em novembro.',
        nextSteps: null,
        questions: 'O cliente mudou o cadastro do produto?',
        hasDraftReply: true,
        fixRepository: null,
      });
      expect(triage.fix).toBeNull();
      expect(prisma.incidentFix.updateMany).not.toHaveBeenCalled();
    });

    it('saves the proposed fix with the triage, waiting for the team', async () => {
      prisma.incident.findUnique.mockResolvedValue(incidentRow());

      const triage = await service.createTriage(9, body({ fix: fixBody() }));

      expect(createdData().fixes).toEqual({
        create: {
          incidentId: 9,
          repository: 'acme/notas',
          baseCommit: 'abc1234',
          summary: 'Troca o CFOP padrão para 5102.',
          patch: PATCH,
          testsRun: 'npm test: 120 ok',
        },
      });
      expect(triage.fix).toMatchObject({
        id: 7,
        status: IncidentFixStatus.PROPOSED,
        patch: PATCH,
      });
      // As que ainda esperavam no chamado saem de cena; a nova fica.
      expect(prisma.incidentFix.updateMany).toHaveBeenCalledWith({
        where: {
          incidentId: 9,
          id: { not: 7 },
          status: {
            in: [
              IncidentFixStatus.PROPOSED,
              IncidentFixStatus.CHANGES_REQUESTED,
              IncidentFixStatus.FAILED,
            ],
          },
        },
        data: { status: IncidentFixStatus.SUPERSEDED },
      });
      expect(teamAlerts.agentTriage).toHaveBeenCalledWith(
        expect.objectContaining({ fixRepository: 'acme/notas' }),
      );
    });

    it('treats the current criticality as no suggestion', async () => {
      prisma.incident.findUnique.mockResolvedValue(incidentRow());

      await service.createTriage(
        9,
        body({ suggestedPriority: IncidentLevel.ERROR }),
      );

      expect(createdData().suggestedPriority).toBeNull();
    });

    it('binds the triage of a reopened ticket to the reopening', async () => {
      prisma.incident.findUnique.mockResolvedValue(
        incidentRow({ reopenedAt: brt('13:30') }),
      );

      await service.createTriage(9, body());

      expect(createdData().cycleStartedAt).toEqual(brt('13:30'));
    });

    it('answers 409 when another run already triaged this deadline', async () => {
      prisma.incident.findUnique.mockResolvedValue(incidentRow());
      prisma.incidentTriage.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '6.0.0',
        }),
      );

      await expect(service.createTriage(9, body())).rejects.toThrow(
        ConflictException,
      );
      expect(teamAlerts.agentTriage).not.toHaveBeenCalled();
    });

    it.each([
      ['missing', null],
      ['deleted', incidentRow({ deletedAt: brt('11:00') })],
    ])('answers 404 for a %s ticket', async (_, row) => {
      prisma.incident.findUnique.mockResolvedValue(row);

      await expect(service.createTriage(9, body())).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.incidentTriage.create).not.toHaveBeenCalled();
    });
  });
});

describe('AgentService fixes', () => {
  let prisma: {
    incidentFix: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      updateMany: jest.Mock;
      create: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let teamAlerts: { agentTriage: jest.Mock; agentFix: jest.Mock };
  let service: AgentService;

  beforeEach(() => {
    prisma = {
      incidentFix: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      (write: (tx: typeof prisma) => Promise<unknown>) => write(prisma),
    );
    teamAlerts = { agentTriage: jest.fn(), agentFix: jest.fn() };
    service = new AgentService(
      prisma as unknown as PrismaService,
      {} as StorageService,
      teamAlerts as unknown as TeamAlertsService,
      {} as IncidentsService,
      { includeWebhook: false } as unknown as AgentConfig,
    );
  });

  describe('listFixes', () => {
    it('lists only the asked status, oldest first, without deleted tickets', async () => {
      prisma.incidentFix.findMany.mockResolvedValue([
        fixRow({
          status: IncidentFixStatus.APPROVED,
          reviewedBy: { name: 'Ana Admin' },
          reviewNote: 'Pode abrir o PR',
        }),
      ]);
      prisma.incidentFix.count.mockResolvedValue(12);

      const result = await service.listFixes({
        status: IncidentFixStatus.APPROVED,
      });

      const [[args]] = prisma.incidentFix.findMany.mock.calls as [
        [{ where: unknown; orderBy: unknown; take: number }],
      ];
      expect(args.where).toEqual({
        status: IncidentFixStatus.APPROVED,
        incident: { deletedAt: null },
      });
      expect(args.orderBy).toEqual([{ updatedAt: 'asc' }, { id: 'asc' }]);
      expect(args.take).toBe(10);
      expect(result.total).toBe(12);
      expect(result.items).toEqual([
        expect.objectContaining({
          id: 5,
          incidentId: 9,
          incidentTitle: 'Nota rejeitada',
          patch: PATCH,
          reviewedByName: 'Ana Admin',
          reviewNote: 'Pode abrir o PR',
        }),
      ]);
      expect(result.items[0]).not.toHaveProperty('incident');
    });
  });

  describe('reviseFix', () => {
    beforeEach(() => {
      prisma.incidentFix.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve(fixRow({ ...data, id: 6, incident: undefined })),
      );
    });

    it('replaces the fix that asked for changes with a new version', async () => {
      prisma.incidentFix.findUnique.mockResolvedValue(
        fixRow({
          status: IncidentFixStatus.CHANGES_REQUESTED,
          reviewNote: 'Cubra também o CFOP 6102',
        }),
      );

      const fix = await service.reviseFix(
        5,
        fixBody({ summary: 'Agora com o 6102.' }),
      );

      expect(prisma.incidentFix.updateMany).toHaveBeenCalledWith({
        where: { id: 5, status: IncidentFixStatus.CHANGES_REQUESTED },
        data: { status: IncidentFixStatus.SUPERSEDED },
      });
      expect(prisma.incidentFix.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            incidentId: 9,
            triageId: 1,
            repository: 'acme/notas',
            baseCommit: 'abc1234',
            summary: 'Agora com o 6102.',
            patch: PATCH,
            testsRun: 'npm test: 120 ok',
          },
        }),
      );
      expect(fix).toMatchObject({ id: 6, status: IncidentFixStatus.PROPOSED });
      expect(teamAlerts.agentFix).toHaveBeenCalledWith({
        event: 'PROPOSED',
        incidentId: 9,
        title: 'Nota rejeitada',
        repository: 'acme/notas',
        summary: 'Agora com o 6102.',
        pullRequestUrl: null,
        failureReason: null,
      });
    });

    it('answers 409 when the team no longer waits for changes', async () => {
      prisma.incidentFix.findUnique.mockResolvedValue(
        fixRow({ status: IncidentFixStatus.DISCARDED }),
      );
      prisma.incidentFix.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.reviseFix(5, fixBody())).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.incidentFix.create).not.toHaveBeenCalled();
      expect(teamAlerts.agentFix).not.toHaveBeenCalled();
    });

    it.each([
      ['missing', null],
      [
        'of a deleted ticket',
        fixRow({ incident: { title: 'x', deletedAt: NOW } }),
      ],
    ])('answers 404 for a %s fix', async (_, row) => {
      prisma.incidentFix.findUnique.mockResolvedValue(row);

      await expect(service.reviseFix(5, fixBody())).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.incidentFix.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('recordFixResult', () => {
    const result = (overrides: Partial<FixResultDto>) =>
      Object.assign(new FixResultDto(), overrides);

    beforeEach(() => {
      prisma.incidentFix.findUnique.mockResolvedValue(
        fixRow({ status: IncidentFixStatus.APPROVED }),
      );
    });

    it('records the pull request of an approved fix and tells the team', async () => {
      const fix = await service.recordFixResult(
        5,
        result({
          outcome: 'PR_OPENED',
          pullRequestUrl: 'https://github.com/Acme/Notas/pull/42',
        }),
      );

      expect(prisma.incidentFix.updateMany).toHaveBeenCalledWith({
        where: { id: 5, status: IncidentFixStatus.APPROVED },
        data: {
          status: IncidentFixStatus.PR_OPENED,
          pullRequestUrl: 'https://github.com/Acme/Notas/pull/42',
        },
      });
      expect(fix).toMatchObject({
        status: IncidentFixStatus.PR_OPENED,
        pullRequestUrl: 'https://github.com/Acme/Notas/pull/42',
      });
      expect(teamAlerts.agentFix).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'PR_OPENED',
          pullRequestUrl: 'https://github.com/Acme/Notas/pull/42',
        }),
      );
    });

    it('records why the pull request was not opened', async () => {
      const fix = await service.recordFixResult(
        5,
        result({
          outcome: 'FAILED',
          failureReason: 'git apply: patch does not apply',
        }),
      );

      expect(prisma.incidentFix.updateMany).toHaveBeenCalledWith({
        where: { id: 5, status: IncidentFixStatus.APPROVED },
        data: {
          status: IncidentFixStatus.FAILED,
          failureReason: 'git apply: patch does not apply',
        },
      });
      expect(fix.failureReason).toBe('git apply: patch does not apply');
      expect(teamAlerts.agentFix).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'FAILED' }),
      );
    });

    it.each([
      ['without a link', { outcome: 'PR_OPENED' as const }],
      [
        'with a link to another repository',
        {
          outcome: 'PR_OPENED' as const,
          pullRequestUrl: 'https://github.com/outro/repo/pull/1',
        },
      ],
      [
        'with a link that is not a pull request',
        {
          outcome: 'PR_OPENED' as const,
          pullRequestUrl: 'https://github.com/acme/notas/issues/1',
        },
      ],
      ['failed without a reason', { outcome: 'FAILED' as const }],
    ])('answers 400 %s', async (_, body) => {
      await expect(service.recordFixResult(5, result(body))).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.incidentFix.updateMany).not.toHaveBeenCalled();
    });

    it('answers 409 when the fix is not approved', async () => {
      prisma.incidentFix.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.recordFixResult(
          5,
          result({
            outcome: 'PR_OPENED',
            pullRequestUrl: 'https://github.com/acme/notas/pull/42',
          }),
        ),
      ).rejects.toThrow(ConflictException);
      expect(teamAlerts.agentFix).not.toHaveBeenCalled();
    });

    it('answers 404 for a missing fix', async () => {
      prisma.incidentFix.findUnique.mockResolvedValue(null);

      await expect(
        service.recordFixResult(5, result({ outcome: 'FAILED' })),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
