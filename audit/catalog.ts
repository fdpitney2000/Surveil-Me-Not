/**
 * OPEN-SOURCE PRIVACY AUDIT MODULE — ZERO INTERNAL DEPENDENCIES.
 *
 * Pure catalog filtering and ranking rules shared by the gateway and public audit tooling.
 */

import type { PrivacyTier } from './policy.js';

export interface CatalogModel {
  id: string;
  created?: number;
  context_length?: number;
  architecture?: {
    output_modalities?: string[];
  };
  pricing?: {
    prompt?: string | number;
    completion?: string | number;
  };
}

export interface FreeCatalogPolicy {
  maxModels: number;
  maxOutputPricePerMillionUsd: number;
  maxAgeDays: number;
  pinnedModel: string;
}

/**
 * Default chat model: pinned first in every tier's catalog so LibreChat's `models[0]` default
 * selects it for new users instead of the longest-context model in the ranking.
 */
export const DEFAULT_CHAT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';

export const DEFAULT_FREE_CATALOG_POLICY: Readonly<FreeCatalogPolicy> = Object.freeze({
  maxModels: 10,
  maxOutputPricePerMillionUsd: 1.0,
  maxAgeDays: 180,
  pinnedModel: DEFAULT_CHAT_MODEL,
});

/** True when an OpenRouter model is a standard paid text-chat model (not meta/free/batch/media). */
export function isTextChatModel(model: CatalogModel): boolean {
  const id = model.id;
  if (!id || id.startsWith('openrouter/')) return false;
  if (id.endsWith(':free') || id.endsWith(':batch')) return false;

  const outputs = model.architecture?.output_modalities;
  if (Array.isArray(outputs) && outputs.length > 0 && !outputs.includes('text')) {
    return false;
  }

  const promptPrice = Number(model.pricing?.prompt ?? 0);
  const completionPrice = Number(model.pricing?.completion ?? 0);
  if (Number.isNaN(promptPrice) || Number.isNaN(completionPrice)) return false;
  if (promptPrice < 0 || completionPrice < 0) return false;
  return true;
}

/** Rank models by largest context length first, newest creation timestamp as tie-breaker. */
export function rankCatalogModels<T extends CatalogModel>(models: readonly T[]): T[] {
  return [...models].sort((a, b) => {
    const ctxDiff = (b.context_length ?? 0) - (a.context_length ?? 0);
    if (ctxDiff !== 0) return ctxDiff;
    const createdDiff = (b.created ?? 0) - (a.created ?? 0);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

/** Select the paid catalog for a privacy tier; Tier 3 intersects with live ZDR model IDs. */
export function selectPaidTierModels(
  allModels: readonly CatalogModel[],
  tier: PrivacyTier,
  zdrModelIds?: ReadonlySet<string>,
): CatalogModel[] {
  const textModels = allModels.filter(isTextChatModel);
  const tierFiltered =
    tier === 3 && zdrModelIds
      ? textModels.filter((model) => zdrModelIds.has(model.id))
      : textModels;
  return rankCatalogModels(tierFiltered);
}

/**
 * Move the default chat model to the front of a ranked catalog so LibreChat's `models[0]`
 * default picks it for new users. Leaves the remaining rank order untouched; no-op when the
 * model is absent from the catalog.
 */
export function pinDefaultModelFirst<T extends CatalogModel>(
  models: readonly T[],
  defaultModel: string = DEFAULT_CHAT_MODEL,
): T[] {
  const index = models.findIndex((model) => model.id === defaultModel);
  if (index <= 0) return [...models];
  return [models[index]!, ...models.slice(0, index), ...models.slice(index + 1)];
}

/**
 * Select the subsidized free-tier catalog (Tier 1 only):
 * pinned model first (exempt from price/age caps), followed by up to `maxModels - 1`
 * recent low-cost text-chat models ranked by context length.
 */
export function selectFreeTierCatalog(
  allModels: readonly CatalogModel[],
  policy: FreeCatalogPolicy = DEFAULT_FREE_CATALOG_POLICY,
  nowMs: number = Date.now(),
): CatalogModel[] {
  const textModels = allModels.filter(isTextChatModel);
  const pinned = textModels.find((m) => m.id === policy.pinnedModel);
  const cutoffEpochSec = Math.floor(nowMs / 1000) - policy.maxAgeDays * 86_400;
  const maxCompletionPerToken = policy.maxOutputPricePerMillionUsd / 1_000_000;

  const eligible = rankCatalogModels(
    textModels.filter((m) => {
      if (m.id === policy.pinnedModel) return false;
      const completion = Number(m.pricing?.completion ?? Number.POSITIVE_INFINITY);
      if (!Number.isFinite(completion) || completion <= 0 || completion > maxCompletionPerToken) {
        return false;
      }
      if (m.created !== undefined && m.created < cutoffEpochSec) {
        return false;
      }
      return true;
    }),
  );

  const selected: CatalogModel[] = [];
  if (pinned) selected.push(pinned);
  for (const model of eligible) {
    if (selected.length >= policy.maxModels) break;
    selected.push(model);
  }
  return selected;
}
