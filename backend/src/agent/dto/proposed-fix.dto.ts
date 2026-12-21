import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../common/trim';
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_VARCHAR_LENGTH,
} from '../../incidents/limits';

// O corpo JSON da API aceita até 100 kB; com os escapes do JSON, um diff deste
// tamanho cabe com folga. Correção maior que isso não é "pequena": o agente
// descreve a proposta em vez de mandar o diff.
export const MAX_PATCH_LENGTH = 60_000;

// owner/nome, como no GitHub.
export const REPOSITORY_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

/** A correção que o agente preparou, sem commit: o diff e como ele validou. */
export class ProposedFixDto {
  @Trim()
  @IsString()
  @Matches(REPOSITORY_PATTERN, {
    message: 'repository precisa ser owner/nome, como no GitHub',
  })
  @MaxLength(MAX_VARCHAR_LENGTH)
  repository!: string;

  @Trim()
  @IsOptional()
  @Matches(/^[0-9a-f]{7,40}$/, {
    message: 'baseCommit precisa ser o hash do commit (git rev-parse HEAD)',
  })
  baseCommit?: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  summary!: string;

  // Sem Trim: o diff vai para o git apply exatamente como saiu do git diff.
  @IsString()
  @Matches(/^diff --git /, {
    message: 'patch precisa ser a saída do git diff (começa com "diff --git")',
  })
  @MaxLength(MAX_PATCH_LENGTH)
  patch!: string;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LONG_TEXT_LENGTH)
  testsRun?: string;
}
