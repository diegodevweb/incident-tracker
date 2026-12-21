import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/trim';
import { MAX_LONG_TEXT_LENGTH } from '../limits';

export const FIX_DECISIONS = ['APPROVE', 'REQUEST_CHANGES', 'DISCARD'] as const;
export type FixDecision = (typeof FIX_DECISIONS)[number];

/** A decisão do admin sobre a correção que o agente propôs. */
export class ReviewFixDto {
  @IsIn(FIX_DECISIONS)
  decision!: FixDecision;

  /** Obrigatório para pedir ajuste: é o que o agente vai seguir. */
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  note?: string;
}
