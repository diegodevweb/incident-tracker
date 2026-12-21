import { IsIn, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';
import { Trim } from '../../common/trim';
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_VARCHAR_LENGTH,
} from '../../incidents/limits';

export const FIX_OUTCOMES = ['PR_OPENED', 'FAILED'] as const;
export type FixOutcome = (typeof FIX_OUTCOMES)[number];

/** O que aconteceu com uma correção aprovada: o PR aberto, ou por que não. */
export class FixResultDto {
  @IsIn(FIX_OUTCOMES)
  outcome!: FixOutcome;

  /** Obrigatório com PR_OPENED; o service confere que é do repositório da correção. */
  @Trim()
  @IsOptional()
  @IsUrl({
    protocols: ['https'],
    require_protocol: true,
    host_whitelist: ['github.com'],
  })
  @MaxLength(MAX_VARCHAR_LENGTH)
  pullRequestUrl?: string;

  /** Obrigatório com FAILED: a mensagem do git ou do GitHub, e o que tentou. */
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  failureReason?: string;
}
