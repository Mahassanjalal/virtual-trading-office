import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResearchGenerationProvider } from './research-generation.provider';

const validDraft = {
  strategyName: 'Momentum',
  thesis: 'A testable momentum hypothesis that must be evaluated out of sample.',
  parameters: { lookback: 20, threshold: 0.02, allowShort: false },
  riskAssessment: { maxRiskUsd: 100, maxDrawdownPct: 8 },
  evidenceIndices: [0],
};

describe('ResearchGenerationProvider', () => {
  beforeEach(() => {
    vi.stubEnv('VTO_RESEARCH_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', 'test-only-key');
    vi.stubEnv('VTO_RESEARCH_BASE_URL', 'https://api.openai.com/v1');
    vi.stubEnv('VTO_RESEARCH_MODEL', 'gpt-4.1-mini');
    vi.stubEnv('VTO_RESEARCH_ALLOWED_MODELS', 'gpt-4.1-mini');
    vi.stubEnv('VTO_RESEARCH_ALLOWED_HOSTS', 'api.openai.com');
    vi.stubEnv('VTO_RESEARCH_INPUT_USD_PER_1M', '0.15');
    vi.stubEnv('VTO_RESEARCH_OUTPUT_USD_PER_1M', '0.6');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns a validated proposal and estimates usage cost without enabling tools', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toContain('/chat/completions');
      expect(init?.method).toBe('POST');
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(validDraft) } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const provider = new ResearchGenerationProvider();

    const result = await provider.generate({
      researchBrief: 'Evaluate a conservative trend-following hypothesis using the supplied source.',
      symbol: 'BTC/USD', timeframe: '1h', evidenceUrls: ['https://example.com/research'],
    });

    expect(result.draft.strategyName).toBe('Momentum');
    expect(result.draft.evidenceIndices).toEqual([0]);
    expect(result.inputTokens).toBe(100);
    expect(result.outputTokens).toBe(50);
    expect(result.estimatedCostUsd).toBe(0.000045);
    const request = fetchMock.mock.calls[0][1];
    expect(request?.redirect).toBe('error');
    const body = JSON.parse(String(request?.body));
    expect(body.tools).toBeUndefined();
    expect(body.messages[0].content).toContain('untrusted data');
    expect(request?.headers).toMatchObject({ Authorization: 'Bearer test-only-key' });
  });

  it('rejects model-generated evidence references outside the supplied sources', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ ...validDraft, evidenceIndices: [1] }) } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }), { status: 200 })));
    const provider = new ResearchGenerationProvider();
    await expect(provider.generate({
      researchBrief: 'Evaluate a conservative trend-following hypothesis using the supplied source.',
      symbol: 'BTC/USD', timeframe: '1h', evidenceUrls: ['https://example.com/research'],
    })).rejects.toMatchObject({ code: 'INVALID_EVIDENCE_REFERENCES' });
  });

  it('fails closed when the provider host is not allowlisted', async () => {
    vi.stubEnv('VTO_RESEARCH_ALLOWED_HOSTS', 'approved.example');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const provider = new ResearchGenerationProvider();
    await expect(provider.generate({
      researchBrief: 'Evaluate a conservative trend-following hypothesis using the supplied source.',
      symbol: 'BTC/USD', timeframe: '1h', evidenceUrls: [],
    })).rejects.toThrow(/not allowlisted/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid provider payloads and never accepts non-scalar model parameters', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        ...validDraft, parameters: { nested: { unsafe: true } },
      }) } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }), { status: 200 })));
    const provider = new ResearchGenerationProvider();
    await expect(provider.generate({
      researchBrief: 'Evaluate a conservative trend-following hypothesis using the supplied source.',
      symbol: 'BTC/USD', timeframe: '1h', evidenceUrls: [],
    })).rejects.toMatchObject({ code: 'INVALID_MODEL_SCHEMA' });
  });

  it('rejects strategy names that the paper engine does not implement',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({
      choices:[{message:{content:JSON.stringify({...validDraft,strategyName:'Autonomous neural arbitrage'})}}],
      usage:{prompt_tokens:1,completion_tokens:1},
    }),{status:200})));
    const provider=new ResearchGenerationProvider();
    await expect(provider.generate({
      researchBrief:'Evaluate a cautious strategy hypothesis and use the supplied source for review.',
      symbol:'BTC/USD',timeframe:'1h',evidenceUrls:[],
    })).rejects.toMatchObject({code:'INVALID_MODEL_SCHEMA'});
  });
});
