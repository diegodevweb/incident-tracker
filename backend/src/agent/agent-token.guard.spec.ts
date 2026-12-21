import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AgentTokenGuard } from './agent-token.guard';
import type { AgentConfig } from './agent.config';

const TOKEN = 'b'.repeat(64);

const contextWith = (authorization?: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        header: (name: string) =>
          name === 'authorization' ? authorization : undefined,
      }),
    }),
  }) as unknown as ExecutionContext;

const guardWith = (apiToken: string | null) =>
  new AgentTokenGuard({ apiToken } as AgentConfig);

describe('AgentTokenGuard', () => {
  it('lets the agent in with its token', () => {
    expect(guardWith(TOKEN).canActivate(contextWith(`Bearer ${TOKEN}`))).toBe(
      true,
    );
  });

  it('accepts the scheme in any case', () => {
    expect(guardWith(TOKEN).canActivate(contextWith(`bearer ${TOKEN}`))).toBe(
      true,
    );
  });

  it.each([
    ['no header', undefined],
    ['another token', `Bearer ${'c'.repeat(64)}`],
    ['the token without the scheme', TOKEN],
    ['another scheme', `Basic ${TOKEN}`],
    ['a prefix of the token', `Bearer ${TOKEN.slice(0, 32)}`],
  ])('refuses %s', (_, authorization) => {
    expect(() =>
      guardWith(TOKEN).canActivate(contextWith(authorization)),
    ).toThrow(UnauthorizedException);
  });

  it('refuses everyone while AGENT_API_TOKEN is not set', () => {
    expect(() =>
      guardWith(null).canActivate(contextWith(`Bearer ${TOKEN}`)),
    ).toThrow(UnauthorizedException);
    expect(() => guardWith(null).canActivate(contextWith('Bearer '))).toThrow(
      UnauthorizedException,
    );
  });
});
