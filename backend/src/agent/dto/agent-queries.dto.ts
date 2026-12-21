import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IncidentStatus } from '@prisma/client';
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
