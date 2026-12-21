import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  IncidentSource,
  IncidentStatus,
  IncidentTriage,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.types';
import { TeamAlertsService } from '../team-alerts/team-alerts.service';
import { IncidentsService } from '../incidents/incidents.service';
import { INCIDENT_COMMENTS_QUERY } from '../incidents/incident-comments';
import {
  INCIDENT_TRIAGES_QUERY,
  toAgentTriage,
} from '../incidents/incident-triages';
import { PUBLIC_COMPANY_SELECT } from '../incidents/public-selects';
import { type ResponseSla, responseSla } from '../incidents/sla';
import { AgentConfig } from './agent.config';
import { CreateTriageDto } from './dto/create-triage.dto';
import {
  AgentQueueQueryDto,
  AgentSearchQueryDto,
  DEFAULT_QUEUE_LIMIT,
  DEFAULT_SEARCH_PAGE_SIZE,
} from './dto/agent-queries.dto';

// A fila é ordenada pelo prazo, que o banco não sabe calcular (expediente e
// feriados): os candidatos vêm para cá, até este limite, os mais antigos antes.
export const MAX_QUEUE_CANDIDATES = 500;
// Os logs mais recentes bastam para entender o erro; um chamado do webhook
// pode acumular muitos.
export const MAX_AGENT_LOGS = 20;
// Na busca, o começo da descrição e da solução bastam para reconhecer um caso
// parecido; o agente abre o chamado inteiro se quiser.
const SEARCH_DESCRIPTION_LENGTH = 1_000;
const SEARCH_CORRECTIVE_ACTIONS_LENGTH = 2_000;

const clip = (text: string | null, maxLength: number) =>
  text && text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;

const emptyToNull = (text: string | undefined) => text || null;

/** O prazo como o agente precisa dele: estado, meta e quanto falta. */
const agentSla = (sla: ResponseSla | null) =>
  sla && {
    cycle: sla.cycle,
    state: sla.state,
    target: sla.target,
    startedAt: sla.startedAt,
    dueAt: sla.dueAt,
    respondedAt: sla.respondedAt,
    remainingMinutes: sla.remainingMinutes,
    overdueMinutes: sla.overdueMinutes,
  };

const AGENT_INCIDENT_INCLUDE = {
  company: { select: PUBLIC_COMPANY_SELECT },
  createdBy: { select: { name: true } },
  attachments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  logs: {
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    take: MAX_AGENT_LOGS,
  },
  comments: INCIDENT_COMMENTS_QUERY,
  triages: INCIDENT_TRIAGES_QUERY,
} satisfies Prisma.IncidentInclude;

/**
 * O que o agente de triagem lê e grava. Lê como a equipe lê (todas as
 * empresas, sem os excluídos) e só grava triagens: não escreve na conversa,
 * não muda status nem criticidade, e por isso nunca para o relógio do SLA.
 */
@Injectable()
export class AgentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
    private readonly teamAlerts: TeamAlertsService,
    private readonly incidents: IncidentsService,
    private readonly config: AgentConfig,
  ) {}

  /**
   * Os chamados que esperam a resposta da equipe e ainda não têm triagem no
   * prazo atual (o da abertura ou o da última reabertura), o que vence antes
   * primeiro. N1, resolvidos e excluídos ficam de fora.
   */
  async getQueue(query: AgentQueueQueryDto) {
    const candidates = await this.prisma.incident.findMany({
      where: {
        deletedAt: null,
        status: { not: IncidentStatus.RESOLVED },
        n1ClassifiedAt: null,
        ...(this.config.includeWebhook
          ? {}
          : { source: IncidentSource.DASHBOARD }),
        OR: [
          { reopenedAt: null, firstRespondedAt: null },
          { reopenedAt: { not: null }, reopenRespondedAt: null },
        ],
      },
      include: {
        company: { select: PUBLIC_COMPANY_SELECT },
        triages: { select: { cycleStartedAt: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_QUEUE_CANDIDATES,
    });

    const now = new Date();
    const waiting = candidates
      .filter((incident) => {
        const cycleStartedAt = (
          incident.reopenedAt ?? incident.createdAt
        ).getTime();

        return !incident.triages.some(
          (triage) => triage.cycleStartedAt.getTime() === cycleStartedAt,
        );
      })
      .map((incident) => ({ incident, sla: responseSla(incident, now) }))
      .sort(
        (a, b) =>
          (a.sla?.dueAt.getTime() ?? Infinity) -
            (b.sla?.dueAt.getTime() ?? Infinity) ||
          a.incident.id - b.incident.id,
      );

    return {
      total: waiting.length,
      items: waiting
        .slice(0, query.limit ?? DEFAULT_QUEUE_LIMIT)
        .map(({ incident, sla }) => ({
          id: incident.id,
          title: incident.title,
          company: incident.company,
          priority: incident.priority,
          status: incident.status,
          source: incident.source,
          environment: incident.environment,
          createdAt: incident.createdAt,
          reopenedAt: incident.reopenedAt,
          sla: agentSla(sla),
        })),
    };
  }

  /** O chamado inteiro: descrição, prints, logs, conversa e triagens anteriores. */
  async getIncident(id: number) {
    const incident = await this.prisma.incident.findUnique({
      where: { id },
      include: AGENT_INCIDENT_INCLUDE,
    });

    if (!incident || incident.deletedAt) {
      throw new NotFoundException(`Incidente não encontrado para o ID ${id}`);
    }

    return {
      id: incident.id,
      title: incident.title,
      description: incident.description,
      status: incident.status,
      priority: incident.priority,
      source: incident.source,
      environment: incident.environment,
      company: incident.company,
      openedBy: incident.createdBy?.name ?? null,
      n1: Boolean(incident.n1ClassifiedAt),
      correctiveActions: incident.correctiveActions,
      createdAt: incident.createdAt,
      updatedAt: incident.updatedAt,
      reopenedAt: incident.reopenedAt,
      sla: agentSla(responseSla(incident)),
      attachments: await Promise.all(
        incident.attachments.map(async (attachment) => ({
          id: attachment.id,
          filename: attachment.filename,
          mimeType: attachment.mimeType,
          category: attachment.category,
          createdAt: attachment.createdAt,
          // URL assinada e temporária, a mesma que o painel usa.
          url: attachment.url.startsWith('http')
            ? attachment.url
            : await this.storageService.getDownloadUrl(attachment.url),
        })),
      ),
      logs: incident.logs.map((log) => ({
        message: log.message,
        level: log.level,
        occurredAt: log.occurredAt,
        metadata: log.metadata,
        createdAt: log.createdAt,
      })),
      comments: incident.comments.map((comment) => ({
        authorName: comment.author.name,
        authorRole: comment.author.role,
        message: comment.message,
        createdAt: comment.createdAt,
      })),
      triages: incident.triages.map(toAgentTriage),
    };
  }

  /**
   * Busca em todos os chamados (resolvidos inclusive), para achar casos
   * parecidos e como foram resolvidos. O texto procura no título, na
   * descrição e na ação corretiva.
   */
  async searchIncidents(query: AgentSearchQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_SEARCH_PAGE_SIZE;
    const where: Prisma.IncidentWhereInput = {
      deletedAt: null,
      ...(query.companyId ? { companyId: query.companyId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q } },
              { description: { contains: query.q } },
              { correctiveActions: { contains: query.q } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.incident.findMany({
        where,
        include: { company: { select: PUBLIC_COMPANY_SELECT } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.incident.count({ where }),
    ]);

    return {
      page,
      pageSize,
      total,
      items: items.map((incident) => ({
        id: incident.id,
        title: incident.title,
        description: clip(incident.description, SEARCH_DESCRIPTION_LENGTH),
        status: incident.status,
        priority: incident.priority,
        source: incident.source,
        company: incident.company,
        n1: Boolean(incident.n1ClassifiedAt),
        correctiveActions: clip(
          incident.correctiveActions,
          SEARCH_CORRECTIVE_ACTIONS_LENGTH,
        ),
        createdAt: incident.createdAt,
      })),
    };
  }

  /** O que cada criticidade quer dizer, com exemplos: a mesma régua do cliente. */
  getSlaRules() {
    return this.incidents.getSlaRules();
  }

  /**
   * Grava a triagem do prazo atual e avisa a equipe no Telegram. Uma por
   * prazo: se outra execução do agente já gravou, responde 409.
   */
  async createTriage(id: number, data: CreateTriageDto) {
    const incident = await this.prisma.incident.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        priority: true,
        source: true,
        createdAt: true,
        reopenedAt: true,
        deletedAt: true,
        company: { select: { name: true } },
      },
    });

    if (!incident || incident.deletedAt) {
      throw new NotFoundException(`Incidente não encontrado para o ID ${id}`);
    }

    // Concordar com a criticidade atual é o mesmo que não sugerir outra.
    const suggestedPriority =
      data.suggestedPriority && data.suggestedPriority !== incident.priority
        ? data.suggestedPriority
        : null;

    let triage: IncidentTriage;

    try {
      triage = await this.prisma.incidentTriage.create({
        data: {
          incidentId: incident.id,
          cycleStartedAt: incident.reopenedAt ?? incident.createdAt,
          category: data.category,
          suggestedPriority,
          suggestedN1: data.suggestedN1 ?? false,
          summary: data.summary,
          actionsTaken: emptyToNull(data.actionsTaken),
          nextSteps: emptyToNull(data.nextSteps),
          questions: emptyToNull(data.questions),
          draftReply: emptyToNull(data.draftReply),
          sessionUrl: emptyToNull(data.sessionUrl),
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Este chamado já tem uma triagem para o prazo atual',
        );
      }

      throw error;
    }

    this.teamAlerts.agentTriage({
      incidentId: incident.id,
      title: incident.title,
      companyName: incident.company.name,
      priority: incident.priority,
      source: incident.source,
      category: triage.category,
      suggestedPriority: triage.suggestedPriority,
      suggestedN1: triage.suggestedN1,
      summary: triage.summary,
      actionsTaken: triage.actionsTaken,
      nextSteps: triage.nextSteps,
      questions: triage.questions,
      hasDraftReply: Boolean(triage.draftReply),
    });

    return toAgentTriage(triage);
  }
}
