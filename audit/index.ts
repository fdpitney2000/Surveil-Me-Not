export {
  PRIVACY_TIERS,
  STRIPPED_BODY_FIELDS,
  STRIPPED_HEADERS,
  STRIPPED_HEADER_PREFIXES,
  DEFAULT_NON_THINKING_PREFIXES,
  parsePrivacyTier,
  buildUpstreamHeaders,
  sanitizeChatRequestBody,
  sanitizeEmbeddingsRequestBody,
} from './policy.js';
export type { PrivacyTier, OpenRouterProviderPolicy, TierSpec } from './policy.js';
export {
  DEFAULT_CHAT_MODEL,
  DEFAULT_FREE_CATALOG_POLICY,
  isTextChatModel,
  pinDefaultModelFirst,
  rankCatalogModels,
  selectPaidTierModels,
  selectFreeTierCatalog,
} from './catalog.js';
export type { CatalogModel, FreeCatalogPolicy } from './catalog.js';
