import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AgentConfig } from './agent.config';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Autentica as rotas /agent pelo AGENT_API_TOKEN no header
 * "Authorization: Bearer". É o formato que o segredo de rede do ambiente do
 * Claude Code injeta, então o token nunca aparece no prompt nem nos comandos
 * do agente. Os hashes têm o mesmo tamanho, e a comparação leva o mesmo tempo
 * com qualquer token.
 */
@Injectable()
export class AgentTokenGuard implements CanActivate {
  constructor(private readonly config: AgentConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.apiToken;
    const request = context.switchToHttp().getRequest<Request>();
    const [scheme, presented] = (request.header('authorization') ?? '').split(
      ' ',
    );

    if (
      !expected ||
      scheme?.toLowerCase() !== 'bearer' ||
      !presented ||
      !timingSafeEqual(digest(presented), digest(expected))
    ) {
      throw new UnauthorizedException('Token do agente inválido ou ausente');
    }

    return true;
  }
}
