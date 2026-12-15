# Surveil-Me-Not Open-Source Privacy Audit Module (`audit/`)

This directory is a verbatim, zero-dependency mirror of `surveil-portal/src/audit/`. It is open-sourced alongside `librechat.yaml`, `Caddyfile`, and `deploy-surveil.yml` so anyone can inspect the exact privacy boundary enforced between LibreChat and OpenRouter:

- **`policy.ts`**:
  - Privacy tier specifications (`1: Anon`, `2: Anon + No Training`, `3: Anon + No Training + ZDR`).
  - `buildUpstreamHeaders`: strips `Authorization`, `Cookie`, `HTTP-Referer`, `Referer`, `Origin`, `X-Title`, `X-OpenRouter-Title`, `X-Surveil-*`, `X-LibreChat-*`, `X-Forwarded-*`, and `CF-*` headers before forwarding to OpenRouter.
  - `sanitizeChatRequestBody`: deletes client-supplied `user` (preventing LibreChat's Mongo user ID from reaching OpenRouter), `provider`, and `modelKwargs`, then injects the tier's authoritative `provider` policy (`data_collection: 'deny'` on Tier 2; `data_collection: 'deny', zdr: true` on Tier 3) and defaults DeepSeek V4.1 Flash to non-thinking unless explicitly requested.
  - `sanitizeEmbeddingsRequestBody`: strips `user`/`provider`/`modelKwargs` and enforces `data_collection: 'deny'` (plus optional `zdr: true`) on paid RAG embedding requests.
- **`catalog.ts`**:
  - Text-chat model filtering, context-length ranking, Tier 3 intersection with OpenRouter's live `/api/v1/endpoints/zdr` `model_id` catalog, and subsidized free-tier model policy selection.
- **`verify-tiers.ts`**:
  - Live `max_tokens=1` routing verification script testing all 3 tiers and checking Tier 3's selected upstream provider against OpenRouter's live ZDR provider list.
- **`policy.test.ts`**:
  - Unit tests verifying every scrubbing, tier-enforcement, and ZDR catalog invariant.
