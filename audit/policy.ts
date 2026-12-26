/**
 * OPEN-SOURCE PRIVACY AUDIT MODULE — ZERO INTERNAL DEPENDENCIES.
 *
 * This module defines the exact privacy-tier policies, outbound header scrubbing,
 * outbound request-body scrubbing, and provider-routing enforcement applied by the
 * Surveil-Me-Not gateway before any request reaches OpenRouter.
 *
 * Keep this directory free of imports from billing, WorkOS, admin, or DB code so it
 * can be mirrored verbatim into the public `Surveil-Me-Not` repository for auditing.
 */

export type PrivacyTier = 1 | 2 | 3;

export interface OpenRouterProviderPolicy {
  data_collection?: 'deny';
  zdr?: true;
}

export interface TierSpec {
  readonly tier: PrivacyTier;
  readonly endpointName: string;
  readonly label: string;
  readonly description: string;
  readonly requiresPaidSubscription: boolean;
  readonly providerPolicy?: Readonly<OpenRouterProviderPolicy>;
}

export const PRIVACY_TIERS: Readonly<Record<PrivacyTier, TierSpec>> = Object.freeze({
  1: Object.freeze({
    tier: 1,
    endpointName: 'Max Model Selection',
    label: 'Anon',
    description: 'your identity is protected',
    requiresPaidSubscription: false,
  }),
  2: Object.freeze({
    tier: 2,
    endpointName: 'Commercial Privacy',
    label: 'Anon + No Training',
    description: 'your data will not be used to improve AI',
    requiresPaidSubscription: true,
    providerPolicy: Object.freeze({ data_collection: 'deny' as const }),
  }),
  3: Object.freeze({
    tier: 3,
    endpointName: 'Enterprise Vault',
    label: 'Anon + No Training + ZDR',
    description: 'Zero Data Retention for max privacy',
    requiresPaidSubscription: true,
    providerPolicy: Object.freeze({ data_collection: 'deny' as const, zdr: true as const }),
  }),
});

export function parsePrivacyTier(raw: string | number): PrivacyTier | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (n === 1 || n === 2 || n === 3) return n;
  return null;
}

/**
 * Headers that MUST NEVER be forwarded upstream to OpenRouter.
 * Includes user/internal identity headers, cookies, auth headers, and LibreChat default
 * referer/title branding headers.
 */
export const STRIPPED_HEADER_PREFIXES = [
  'x-surveil-',
  'x-librechat-',
  'x-forwarded-',
  'cf-',
] as const;

export const STRIPPED_HEADERS = new Set<string>([
  'authorization',
  'cookie',
  'host',
  'content-length',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'http-referer',
  'referer',
  'origin',
  'x-title',
  'x-openrouter-title',
  'x-openrouter-categories',
  'x-real-ip',
  'true-client-ip',
  'forwarded',
]);

/**
 * Fields stripped from every outbound OpenAI/OpenRouter JSON body before forwarding:
 * - `user`: LibreChat sends the user's Mongo ID in OpenAI requests; stripping it guarantees
 *   no user identifier leaks in request payloads.
 * - `provider` & `modelKwargs`: prevents client or stored-agent payloads from overriding
 *   the tier's server-enforced routing policy.
 */
export const STRIPPED_BODY_FIELDS = ['user', 'provider', 'modelKwargs'] as const;

/** Models that default to non-thinking unless the caller explicitly sets `reasoning`. */
export const DEFAULT_NON_THINKING_PREFIXES = ['deepseek/deepseek-v4.1-flash'] as const;

/** Build sanitized upstream headers for OpenRouter with the user's provisioned API key. */
export function buildUpstreamHeaders(
  incomingHeaders: Record<string, string | string[] | undefined>,
  openRouterApiKey: string,
): Record<string, string> {
  const out: Record<string, string> = {};

  for (const [rawKey, rawVal] of Object.entries(incomingHeaders)) {
    if (rawVal === undefined) continue;
    const lower = rawKey.toLowerCase();
    if (STRIPPED_HEADERS.has(lower)) continue;
    if (STRIPPED_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix))) continue;
    if (lower !== 'content-type' && lower !== 'accept') continue;
    out[lower] = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
  }

  out['authorization'] = `Bearer ${openRouterApiKey}`;
  out['content-type'] = out['content-type'] ?? 'application/json';
  out['accept'] = out['accept'] ?? 'text/event-stream, application/json';
  return out;
}

/**
 * Returns true when the caller did not specify an explicit reasoning budget.
 * LibreChat's `ChatOpenRouter` injects `reasoning: { enabled: true }` whenever the user
 * leaves Reasoning Effort unset (`include_reasoning: true` fallback), so that implicit
 * wrapper is treated as unset for models in `DEFAULT_NON_THINKING_PREFIXES`.
 */
function isImplicitDefaultReasoning(body: Record<string, unknown>): boolean {
  if (typeof body.reasoning_effort === 'string' && body.reasoning_effort.trim() !== '') {
    return false;
  }
  const reasoning = body.reasoning;
  if (reasoning === undefined || reasoning === null) return true;
  if (typeof reasoning !== 'object' || Array.isArray(reasoning)) return false;
  const obj = reasoning as Record<string, unknown>;
  const hasExplicitBudget =
    (typeof obj.effort === 'string' && obj.effort.trim() !== '') ||
    (typeof obj.max_tokens === 'number' && Number.isFinite(obj.max_tokens));
  if (hasExplicitBudget) return false;
  if (obj.enabled === false) return false;
  return obj.enabled === true || obj.enabled === undefined;
}

/**
 * Sanitize a chat-completions request body and enforce the authoritative tier policy.
 * Returns a fresh object without mutating the input.
 */
export function sanitizeChatRequestBody(
  body: Record<string, unknown>,
  tier: PrivacyTier,
): Record<string, unknown> {
  const spec = PRIVACY_TIERS[tier];
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(body)) {
    if ((STRIPPED_BODY_FIELDS as readonly string[]).includes(key)) {
      continue;
    }
    sanitized[key] = value;
  }

  if (spec.providerPolicy) {
    sanitized.provider = { ...spec.providerPolicy };
  }

  const model = typeof sanitized.model === 'string' ? sanitized.model : '';
  const isDefaultNonThinking = DEFAULT_NON_THINKING_PREFIXES.some((prefix) =>
    model.startsWith(prefix),
  );
  if (isDefaultNonThinking && isImplicitDefaultReasoning(sanitized)) {
    delete sanitized.include_reasoning;
    sanitized.reasoning = { effort: 'none' };
  }

  return sanitized;
}

/**
 * Sanitize an embeddings request body (paid RAG) and strip identity/override fields.
 */
export function sanitizeEmbeddingsRequestBody(
  body: Record<string, unknown>,
  options: { enforceZdr?: boolean } = {},
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if ((STRIPPED_BODY_FIELDS as readonly string[]).includes(key)) {
      continue;
    }
    sanitized[key] = value;
  }

  sanitized.provider = options.enforceZdr
    ? { data_collection: 'deny', zdr: true }
    : { data_collection: 'deny' };

  return sanitized;
}
