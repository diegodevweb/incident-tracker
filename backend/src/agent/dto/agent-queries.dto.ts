import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IncidentFixStatus, IncidentStatus } from '@prisma/client';
import { MAX_VARCHAR_LENGTH } from '../../incidents/limits';

export const DEFAULT_QUEUE_LIMIT = 10;
export const MAX_QUEUE_LIMIT = 50;
export const DEFAULT_SEARCH_PAGE_SIZE = 10;
export const MAX_SEARCH_PAGE_SIZE = 20;

export class AgentQueueQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_QUEUE_LIMIT)
  limit?: number;
}

/** Busca nos chamados (inclusive os resolvidos), para achar casos parecidos. */
export class AgentSearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_VARCHAR_LENGTH)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  companyId?: number;

  @IsOptional()
  @IsEnum(IncidentStatus)
  status?: IncidentStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_SEARCH_PAGE_SIZE)
  pageSize?: number;
}

/** O agente só busca o que é trabalho dele: as aprovadas e os ajustes pedidos. */
export const AGENT_FIX_STATUSES = [
  IncidentFixStatus.APPROVED,
  IncidentFixStatus.CHANGES_REQUESTED,
] as const;

export class AgentFixesQueryDto {
  @IsIn(AGENT_FIX_STATUSES)
  status!: (typeof AGENT_FIX_STATUSES)[number];
}
