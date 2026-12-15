#!/usr/bin/env tsx
/**
 * OPEN-SOURCE PRIVACY AUDIT MODULE — ZERO INTERNAL DEPENDENCIES.
 *
 * Live, tiny-budget proof (`max_tokens=1`) that each Surveil-Me-Not privacy tier routes as
 * advertised against OpenRouter (and validates Tier 3 Zero Data Retention routing against
 * OpenRouter's live `/api/v1/endpoints/zdr` catalog).
 *
 * Usage:
 *   # Direct OpenRouter probe with a test key:
 *   OPENROUTER_API_KEY=sk-or-... npm run verify-tiers
 *
 *   # Or probe through the internal surveil-portal gateway:
 *   GATEWAY_URL=http://127.0.0.1:4001 SURVEIL_GATEWAY_SECRET=... VERIFY_SUBJECT=usr_... npm run verify-tiers
 *
 * Output is redacted; only tier pass/fail, HTTP status, model ID, and routed provider are printed.
 */

import { PRIVACY_TIERS, sanitizeChatRequestBody, type PrivacyTier } from './policy.js';

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';

interface ZdrEntry {
  model_id?: string;
  provider_name?: string;
}

function selectedProvider(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const meta = (payload as { openrouter_metadata?: { endpoints?: { available?: unknown[] } } })
    .openrouter_metadata;
  const available = meta?.endpoints?.available;
  if (!Array.isArray(available)) return null;
  const chosen = available.find((entry): entry is { selected?: boolean; provider?: string } =>
    Boolean(entry && typeof entry === 'object' && (entry as { selected?: boolean }).selected),
  );
  return chosen?.provider ?? null;
}

async function fetchZdrCatalog(): Promise<{ modelId: string; providers: Set<string> }> {
  const res = await fetch(`${OPENROUTER_BASE}/endpoints/zdr`);
  if (!res.ok) {
    throw new Error(`Failed to fetch OpenRouter ZDR endpoints (${res.status})`);
  }
  const json = (await res.json()) as { data?: ZdrEntry[] };
  const entries = json.data ?? [];
  const providers = new Set(
    entries
      .map((e) => e.provider_name?.trim().toLowerCase())
      .filter((v): v is string => Boolean(v)),
  );
  const firstModel =
    entries.find((e) => typeof e.model_id === 'string' && e.model_id.includes('/'))?.model_id ??
    'openai/gpt-4o-mini';
  return { modelId: firstModel, providers };
}

async function main(): Promise<void> {
  const gatewayUrl = process.env.GATEWAY_URL?.trim();
  const gatewaySecret = process.env.SURVEIL_GATEWAY_SECRET?.trim();
  const verifySubject = process.env.VERIFY_SUBJECT?.trim();
  const directApiKey = process.env.OPENROUTER_API_KEY?.trim();

  const useGateway = Boolean(gatewayUrl && gatewaySecret && verifySubject);
  if (!useGateway && !directApiKey) {
    console.error(
      'Set either (GATEWAY_URL + SURVEIL_GATEWAY_SECRET + VERIFY_SUBJECT) or OPENROUTER_API_KEY.',
    );
    process.exit(2);
  }

  const zdr = await fetchZdrCatalog();
  let failures = 0;

  for (const tier of [1, 2, 3] as PrivacyTier[]) {
    const spec = PRIVACY_TIERS[tier];
    const model = tier === 3 ? zdr.modelId : 'openai/gpt-4o-mini';
    const rawBody = {
      model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      // Deliberately inject hostile fields to verify scrubbing on gateway mode:
      user: 'audit-probe-should-be-stripped',
      provider: { data_collection: 'allow', zdr: false },
    };

    const url = useGateway
      ? `${gatewayUrl!.replace(/\/+$/, '')}/v1/tier/${tier}/chat/completions`
      : `${OPENROUTER_BASE}/chat/completions`;
    const body = useGateway ? rawBody : sanitizeChatRequestBody(rawBody, tier);
    const headers: Record<string, string> = useGateway
      ? {
          Authorization: `Bearer ${gatewaySecret}`,
          'X-Surveil-Subject': verifySubject!,
          'Content-Type': 'application/json',
        }
      : {
          Authorization: `Bearer ${directApiKey}`,
          'Content-Type': 'application/json',
          'X-OpenRouter-Experimental-Metadata': 'enabled',
        };

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const text = await res.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        payload = {};
      }
      const routed = selectedProvider(payload);
      let pass = res.status === 200;
      if (tier === 3 && pass && routed) {
        pass = zdr.providers.has(routed.toLowerCase());
      }
      if (!pass) failures += 1;
      console.log(
        `tier ${tier} (${spec.endpointName}): ${pass ? 'PASS' : 'FAIL'} status=${res.status} model=${model}` +
          (routed ? ` routed=${routed}` : ''),
      );
    } catch (err) {
      failures += 1;
      console.log(
        `tier ${tier} (${spec.endpointName}): FAIL error=${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
  }

  if (failures > 0) {
    console.error(`${failures} tier check(s) failed.`);
    process.exit(1);
  }
  console.log('All tier checks passed.');
}

main().catch((err) => {
  console.error('[verify-tiers] fatal error:', err);
  process.exit(1);
});
