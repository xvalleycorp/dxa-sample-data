// Điều phối: sinh toàn bộ bộ dữ liệu acme-vn theo seed + scale.

import { buildKb, type KbDoc } from "./kb.ts";
import { generateCommerce } from "./domains/commerce.ts";
import { generateLegacy } from "./domains/legacy.ts";
import { generateMarketing } from "./domains/marketing.ts";
import { generateMl } from "./domains/ml.ts";
import { generatePrivacy } from "./domains/privacy.ts";
import { injectQuality, type Defect } from "./domains/quality.ts";
import { generateSupport } from "./domains/support.ts";
import { DEFAULT_SEED, type Dataset, type GenerateOptions } from "./types.ts";

export interface SampleDataset {
  tables: Dataset;
  defects: Defect[];
  kb: KbDoc[];
}

export function generateDataset(opts: Partial<GenerateOptions> = {}): SampleDataset {
  const seed = opts.seed ?? DEFAULT_SEED;
  const scale = opts.scale ?? 1;
  const legacy = generateLegacy(seed, scale);
  const commerce = generateCommerce(seed, scale, legacy);
  const support = generateSupport(seed, legacy, commerce.ctx);
  const marketing = generateMarketing(seed, scale, commerce.ctx);
  const privacy = generatePrivacy(seed, scale, commerce.ctx);
  const ml = generateMl(seed, legacy, commerce.ctx, support["support.ticket_links_curated"]);
  const merged: Dataset = { ...legacy.tables, ...commerce.tables, ...support, ...marketing, ...privacy.tables, ...ml };
  const { tables, defects } = injectQuality(seed, merged, privacy.erased, privacy.profilingWithdrawn);
  const ordered: Dataset = {};
  for (const k of Object.keys(tables).sort()) ordered[k] = tables[k];
  return { tables: ordered, defects, kb: buildKb(commerce.ctx.products) };
}
