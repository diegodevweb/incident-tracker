import { ConfigService } from '@nestjs/config';
import { AgentConfig } from './agent.config';

const API_TOKEN = 'a'.repeat(64);
const TRIGGER_URL =
  'https://api.anthropic.com/v1/claude_code/routines/trig_01ABCDEFGHJKLMNOPQRSTUVW/fire';
const TRIGGER_TOKEN = 'sk-ant-oat01-token-de-teste';

const configWith = (env: Record<string, string | undefined>) =>
  new AgentConfig({
    get: (key: string) => env[key],
  } as unknown as ConfigService);

describe('AgentConfig', () => {
  it('stays off, without warnings, when nothing is set', () => {
    const config = configWith({});

    expect(config.apiToken).toBeNull();
    expect(config.trigger).toBeNull();
    expect(config.includeWebhook).toBe(false);
    expect(config.warnings).toEqual([]);
  });

  it('turns on with the API token and the trigger', () => {
    const config = configWith({
      AGENT_API_TOKEN: ` ${API_TOKEN} `,
      CLAUDE_TRIGGER_URL: TRIGGER_URL,
      CLAUDE_TRIGGER_TOKEN: TRIGGER_TOKEN,
    });

    expect(config.apiToken).toBe(API_TOKEN);
    expect(config.trigger).toEqual({ url: TRIGGER_URL, token: TRIGGER_TOKEN });
    expect(config.warnings).toEqual([]);
  });

  it('serves the routes without the trigger', () => {
    const config = configWith({ AGENT_API_TOKEN: API_TOKEN });

    expect(config.apiToken).toBe(API_TOKEN);
    expect(config.trigger).toBeNull();
    expect(config.warnings).toEqual([]);
  });

  it.each(['curto', `${'a'.repeat(20)} ${'b'.repeat(20)}`])(
    'refuses a weak API token without repeating it (%s)',
    (token) => {
      const config = configWith({ AGENT_API_TOKEN: token });

      expect(config.apiToken).toBeNull();
      expect(config.warnings).toHaveLength(1);
      expect(config.warnings[0]).toContain('AGENT_API_TOKEN');
      expect(config.warnings[0]).not.toContain(token);
    },
  );

  it.each([
    [{ CLAUDE_TRIGGER_URL: TRIGGER_URL }, 'falta CLAUDE_TRIGGER_TOKEN'],
    [{ CLAUDE_TRIGGER_TOKEN: TRIGGER_TOKEN }, 'falta CLAUDE_TRIGGER_URL'],
  ])('leaves the trigger off and says what is missing (%o)', (env, missing) => {
    const config = configWith({ AGENT_API_TOKEN: API_TOKEN, ...env });

    expect(config.trigger).toBeNull();
    expect(config.warnings).toEqual([
      expect.stringContaining(missing) as string,
    ]);
  });

  it.each([
    'https://example.com/v1/claude_code/routines/trig_01/fire',
    'http://api.anthropic.com/v1/claude_code/routines/trig_01/fire',
    'https://api.anthropic.com/v1/claude_code/routines/trig_01/fire?x=1',
    'https://api.anthropic.com.evil.com/v1/claude_code/routines/trig_01/fire',
  ])('never sends the trigger token anywhere but Anthropic (%s)', (url) => {
    const config = configWith({
      AGENT_API_TOKEN: API_TOKEN,
      CLAUDE_TRIGGER_URL: url,
      CLAUDE_TRIGGER_TOKEN: TRIGGER_TOKEN,
    });

    expect(config.trigger).toBeNull();
    expect(config.warnings[0]).toContain('CLAUDE_TRIGGER_URL');
  });

  it('does not fire a task that could not read the tickets', () => {
    const config = configWith({
      CLAUDE_TRIGGER_URL: TRIGGER_URL,
      CLAUDE_TRIGGER_TOKEN: TRIGGER_TOKEN,
    });

    expect(config.trigger).toBeNull();
    expect(config.warnings).toEqual([
      expect.stringContaining('sem AGENT_API_TOKEN') as string,
    ]);
    expect(config.warnings.join(' ')).not.toContain(TRIGGER_TOKEN);
  });

  it.each([
    ['true', true],
    [' true ', true],
    ['false', false],
    ['1', false],
    [undefined, false],
  ])('reads AGENT_TRIAGE_WEBHOOK=%s as %s', (value, expected) => {
    expect(configWith({ AGENT_TRIAGE_WEBHOOK: value }).includeWebhook).toBe(
      expected,
    );
  });
});
