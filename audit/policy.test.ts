import { describe, expect, it } from 'vitest';
import {
  buildUpstreamHeaders,
  parsePrivacyTier,
  pinDefaultModelFirst,
  sanitizeChatRequestBody,
  sanitizeEmbeddingsRequestBody,
  selectFreeTierCatalog,
  selectPaidTierModels,
  type CatalogModel,
} from './index.js';

describe('audit/policy', () => {
  it('parses valid privacy tiers and rejects invalid values', () => {
    expect(parsePrivacyTier('1')).toBe(1);
    expect(parsePrivacyTier(2)).toBe(2);
    expect(parsePrivacyTier('3')).toBe(3);
    expect(parsePrivacyTier('4')).toBeNull();
    expect(parsePrivacyTier('invalid')).toBeNull();
  });

  it('strips user identity, LibreChat branding, Cloudflare, and auth headers', () => {
    const headers = buildUpstreamHeaders(
      {
        authorization: 'Bearer gateway-secret',
        cookie: 'session=abc',
        'x-surveil-subject': 'usr_secret',
        'x-surveil-librechat-user': '65f000000000000000000001',
        'x-librechat-user-id': '65f000000000000000000001',
        'http-referer': 'https://librechat.ai',
        'x-title': 'LibreChat',
        'x-openrouter-title': 'LibreChat',
        'cf-connecting-ip': '203.0.113.10',
        'x-forwarded-for': '203.0.113.10',
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      'sk-or-v1-user-key',
    );

    expect(headers).toEqual({
      authorization: 'Bearer sk-or-v1-user-key',
      'content-type': 'application/json',
      accept: 'text/event-stream',
    });
  });

  it('strips client user/provider/modelKwargs and injects authoritative tier provider policy', () => {
    const incoming = {
      model: 'openai/gpt-4o-mini',
      messages: [{ role: 'user', content: 'hello' }],
      user: '65f000000000000000000001',
      provider: { data_collection: 'allow', zdr: false },
      modelKwargs: { provider: { data_collection: 'allow' } },
    };

    const t1 = sanitizeChatRequestBody(incoming, 1);
    expect(t1.user).toBeUndefined();
    expect(t1.provider).toBeUndefined();
    expect(t1.modelKwargs).toBeUndefined();

    const t2 = sanitizeChatRequestBody(incoming, 2);
    expect(t2.user).toBeUndefined();
    expect(t2.provider).toEqual({ data_collection: 'deny' });

    const t3 = sanitizeChatRequestBody(incoming, 3);
    expect(t3.user).toBeUndefined();
    expect(t3.provider).toEqual({ data_collection: 'deny', zdr: true });
  });

  it('defaults deepseek-v4.1-flash (including -1214) to non-thinking across all tiers unless explicitly configured', () => {
    for (const tier of [1, 2, 3] as const) {
      for (const model of ['deepseek/deepseek-v4.1-flash', 'deepseek/deepseek-v4.1-flash-1214']) {
        const omitted = sanitizeChatRequestBody({ model, messages: [] }, tier);
        expect(omitted.reasoning).toEqual({ effort: 'none' });

        // LibreChat ChatOpenRouter injects `{ enabled: true }` (from `include_reasoning: true`)
        // whenever the user has not chosen an explicit Reasoning Effort.
        const librechatDefault = sanitizeChatRequestBody(
          { model, messages: [], reasoning: { enabled: true }, include_reasoning: true },
          tier,
        );
        expect(librechatDefault.reasoning).toEqual({ effort: 'none' });
        expect(librechatDefault.include_reasoning).toBeUndefined();
      }
    }

    const explicitEffort = sanitizeChatRequestBody(
      {
        model: 'deepseek/deepseek-v4.1-flash-1214',
        messages: [],
        reasoning: { effort: 'high' },
      },
      1,
    );
    expect(explicitEffort.reasoning).toEqual({ effort: 'high' });

    const explicitBudget = sanitizeChatRequestBody(
      {
        model: 'deepseek/deepseek-v4.1-flash-1214',
        messages: [],
        reasoning: { max_tokens: 2048 },
      },
      3,
    );
    expect(explicitBudget.reasoning).toEqual({ max_tokens: 2048 });
  });

  it('sanitizes embeddings body and enforces data_collection=deny (+ optional ZDR)', () => {
    const std = sanitizeEmbeddingsRequestBody({
      model: 'openai/text-embedding-3-small',
      input: 'doc chunk',
      user: 'mongo-id',
      provider: { data_collection: 'allow' },
    });
    expect(std.user).toBeUndefined();
    expect(std.provider).toEqual({ data_collection: 'deny' });

    const zdr = sanitizeEmbeddingsRequestBody(
      { model: 'openai/text-embedding-3-small', input: 'doc chunk' },
      { enforceZdr: true },
    );
    expect(zdr.provider).toEqual({ data_collection: 'deny', zdr: true });
  });
});

describe('audit/catalog', () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const models: CatalogModel[] = [
    {
      id: 'deepseek/deepseek-v4.1-flash-1214',
      created: nowSec - 10 * 86_400,
      context_length: 128_000,
      architecture: { output_modalities: ['text'] },
      pricing: { prompt: '0.0000002', completion: '0.000002' }, // > $1/M, allowed because pinned
    },
    {
      id: 'openai/gpt-4o-mini',
      created: nowSec - 20 * 86_400,
      context_length: 128_000,
      architecture: { output_modalities: ['text'] },
      pricing: { prompt: '0.00000015', completion: '0.0000006' },
    },
    {
      id: 'anthropic/claude-sonnet-4',
      created: nowSec - 5 * 86_400,
      context_length: 200_000,
      architecture: { output_modalities: ['text'] },
      pricing: { prompt: '0.000003', completion: '0.000015' },
    },
    {
      id: 'openrouter/auto',
      created: nowSec,
      context_length: 999_999,
      architecture: { output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'meta/llama:free',
      created: nowSec,
      context_length: 128_000,
      architecture: { output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'black-forest-labs/flux',
      created: nowSec,
      context_length: 4_096,
      architecture: { output_modalities: ['image'] },
      pricing: { prompt: '0.000001', completion: '0.000001' },
    },
  ];

  it('filters non-text/meta/:free models and intersects Tier 3 with ZDR set', () => {
    const t1 = selectPaidTierModels(models, 1).map((m) => m.id);
    expect(t1).toEqual([
      'anthropic/claude-sonnet-4',
      'deepseek/deepseek-v4.1-flash-1214',
      'openai/gpt-4o-mini',
    ]);

    const t3 = selectPaidTierModels(models, 3, new Set(['anthropic/claude-sonnet-4'])).map(
      (m) => m.id,
    );
    expect(t3).toEqual(['anthropic/claude-sonnet-4']);
  });

  it('pins DeepSeek first and enforces output-price cap on non-pinned free models', () => {
    const free = selectFreeTierCatalog(models).map((m) => m.id);
    expect(free).toEqual(['deepseek/deepseek-v4.1-flash-1214', 'openai/gpt-4o-mini']);
  });

  it('pins the default chat model first while preserving the remaining rank order', () => {
    const ranked = selectPaidTierModels(models, 1);
    const pinned = pinDefaultModelFirst(ranked, 'deepseek/deepseek-v4.1-flash-1214');
    expect(pinned.map((m) => m.id)).toEqual([
      'deepseek/deepseek-v4.1-flash-1214',
      'anthropic/claude-sonnet-4',
      'openai/gpt-4o-mini',
    ]);

    expect(pinDefaultModelFirst(ranked, 'missing/model').map((m) => m.id)).toEqual(
      ranked.map((m) => m.id),
    );
  });
});
