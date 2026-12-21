import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IncidentLevel } from '@prisma/client';
import { Trim } from '../../common/trim';
import { ProposedFixDto } from './proposed-fix.dto';
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_VARCHAR_LENGTH,
} from '../../incidents/limits';

export const MAX_CATEGORY_LENGTH = 100;

/** O que o agente manda depois de ler um chamado. Vazio vira nulo. */
export class CreateTriageDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_CATEGORY_LENGTH)
  category!: string;

  /** Só quando discorda da criticidade do chamado. */
  @IsOptional()
  @IsEnum(IncidentLevel)
  suggestedPriority?: IncidentLevel;

  @IsOptional()
  @IsBoolean()
  suggestedN1?: boolean;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  summary!: string;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  actionsTaken?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  nextSteps?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  questions?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  draftReply?: string;

  // O painel mostra o link para o admin: só endereços da própria sessão no
  // claude.ai, nunca um link qualquer escrito a partir do texto do cliente.
  @Trim()
  @IsOptional()
  @IsUrl({
    protocols: ['https'],
    require_protocol: true,
    host_whitelist: ['claude.ai'],
  })
  @MaxLength(MAX_VARCHAR_LENGTH)
  sessionUrl?: string;

  /**
   * A correção, quando o agente conseguiu resolver: o diff, sem commit. Ela
   * espera a aprovação da equipe no painel.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => ProposedFixDto)
  fix?: ProposedFixDto;
}
