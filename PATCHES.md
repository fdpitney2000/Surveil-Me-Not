# Surveil-Me-Not — Open-Source LibreChat Patch Manifest

Surveil-Me-Not runs a **sidecar portal + config architecture**: authentication (WorkOS AuthKit + embedded OIDC Identity Provider), live Stripe billing, OpenRouter key custody, privacy-tier routing, RAG embedding billing, and user/support administration all live outside LibreChat in `surveil-portal`.

This repository contains:
1. **Open-source routing & tier configs:** `librechat.yaml`, `Caddyfile`, `deploy-surveil.yml`.
2. **Open-source privacy audit module:** `audit/` (exact verbatim copy of the gateway's zero-dependency header/body scrubbing, tier policy injection, Tier 3 ZDR catalog intersection, and `verify-tiers.ts` live probe).
3. **Minimal LibreChat delta (Option A)** against `upstream/main` — every modified upstream code file is listed below so users and contributors can audit 100% of our differences from stock LibreChat.

## Modified Upstream Code Files

| File | Why It Exists | Upstreamable? |
| --- | --- | --- |
| `api/server/routes/admin/users.js` | Re-enables `DELETE /api/admin/users/:id` so `surveil-portal` can trigger LibreChat's full `eraseUserData` cascade during self-service and admin account deletion. | Yes |
| `api/strategies/openidStrategy.js` | Opt-in loopback-only (`localhost` / `127.0.0.1`) `OPENID_ALLOW_INSECURE=true` flag for local Docker OIDC smoke tests against `http://localhost:4000/oidc` (impossible to activate for any non-loopback hostname in production). | Yes |
| `packages/api/src/app/checks.ts` | Skips RAG health probe startup warning when `RAG_API_URL` is unset. | Yes |
| `packages/data-provider/src/config.ts` & `packages/data-provider/src/types.ts` | Adds optional `description?: string` on custom endpoints so privacy-tier one-liners can be declared in `librechat.yaml`. | Yes |
| `packages/api/src/endpoints/custom/config.ts` (+ `config.spec.ts`) | Passes custom endpoint `description` through to the client startup config. | Yes |
| `client/src/common/selector.ts`, `client/src/hooks/Endpoint/useEndpoints.ts`, `client/src/components/Chat/Menus/Endpoints/components/EndpointItem.tsx` | Displays each tier's `modelDisplayLabel` + `description` subtitle and hides custom endpoints whose per-user gateway model catalog is empty (so Tier 2 & Tier 3 hide cleanly for free-tier users and unlock automatically on subscription or trial top-up). | Yes |
| `client/src/components/Chat/Menus/Endpoints/components/EndpointModelItem.tsx` | Tail-truncates long gateway model ids (`…deepseek-v4.1-flash-1214`) so the distinguishing end of the name stays readable on narrow mobile screens. | Yes |
| `client/src/components/Chat/Menus/Endpoints/ModelSelector.tsx` | Adds a visible `Change` + chevron cue on the model picker trigger and tail-truncates the selected model name so mobile users see its end. | Yes |
| `client/src/components/Chat/Header.tsx` & `client/src/components/Chat/Menus/HeaderMenu.tsx` | Honors `interface.multiConvo: false` from `librechat.yaml`. | Yes |
| `client/src/hooks/Plugins/useToolToggle.ts` (+ spec), `client/src/hooks/Conversations/useDefaultConvo.ts`, `client/src/hooks/useNewConvo.ts` | Defaults native web search ON for new conversations when `interface.webSearch: true` while preserving explicit user opt-out. | Optional |
| `client/src/components/Nav/AccountSettings.tsx` | Adds **Account & Billing** (`https://surveil-me-not.com/account`) and **Home** (`https://surveil-me-not.com/`) links in the user menu. | Deployment-specific |
| `client/index.html`, `client/vite.config.ts`, `client/src/mobile.css`, & `client/public/assets/{logo.svg,favicon-*,icon-*,apple-touch-icon-*,maskable-icon.png}` | Brand title, static icons, rebranded standalone PWA manifest (`Surveil Me Not`, `start_url: '/c/new'`), and iOS/Android standalone safe-area inset padding. | Deployment-specific |

New supporting UI file (not an upstream modification): `client/src/components/Chat/Menus/Endpoints/components/TailTruncatedText.tsx` renders a single line that keeps its ending visible (leading `…`) by measuring the real font and re-fitting on resize. It is used by the model picker trigger, model rows, and tier labels/descriptions.

## What Is Zero-Patch (100% Stock LibreChat)

- **OIDC Login, Admin Role Sync & Coordinated Logout:** Stock `openidStrategy.js` + `LogoutController.js` via `OPENID_ISSUER`, `OPENID_AUTO_REDIRECT=true`, `ALLOW_EMAIL_LOGIN=false`, `ALLOW_REGISTRATION=false`, `ALLOW_ACCOUNT_DELETION=false`, `OPENID_ADMIN_ROLE=admin`, `OPENID_USE_END_SESSION_ENDPOINT=true`.
- **Per-User Model Catalog & Privacy-Tier Gateway:** Stock `fetchModels` + `resolveConfigHeaders` forwarding `{{LIBRECHAT_USER_OPENIDID}}` and `{{LIBRECHAT_USER_ID}}` to `http://portal:4001/v1/tier/{1,2,3}`.
- **Per-User RAG Identity:** Stock `RAG_API_URL` HS256 JWT auth verified by our zero-fork `rag_api` wrapper and billed against the subscriber's OpenRouter key via `http://portal:4001/v1/embeddings`.
- **Web Search:** Stock `librechat.yaml` `webSearch` block (currently Tavily; config-only swap when ZDR web search credentials are wired).
