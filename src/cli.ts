// Sinh bộ dữ liệu và ghi ra thư mục:
//   node src/cli.ts [--scale s|m|<số>] [--seed 20261211] [--out out] [--format csv,ndjson]
//
// Kết quả (out/<cỡ>/):
//   data/<domain>/<product>.csv|.ndjson   một file mỗi data product
//   catalog.json                          domain, data product, hợp đồng cột, glossary (đầu vào Governance)
//   quality-defects.json                  đáp án lỗi chất lượng/quyền riêng tư cài sẵn
//   kb/*.md                               tài liệu KnowledgeBase
//   manifest.json                         số dòng, cột, sha256 từng file — để kiểm tra tính tất định

import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import { DOMAINS, GLOSSARY, PRODUCTS } from "./catalog.ts";
import { RANGE } from "./calendar.ts";
import { generateDataset } from "./generate.ts";
import { DEFAULT_SEED, ORG, SCALES, type Row } from "./types.ts";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const scaleArg = arg("scale", "s");
const scale = SCALES[scaleArg] ?? Number(scaleArg);
if (!Number.isFinite(scale) || scale <= 0) throw new Error(`--scale không hợp lệ: ${scaleArg}`);
const seed = Number(arg("seed", String(DEFAULT_SEED)));
const formats = new Set(arg("format", "csv,ndjson").split(","));
const outDir = join(arg("out", "out"), SCALES[scaleArg] ? scaleArg : `x${scale}`);

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function writeRows(file: string, rows: Row[], cols: string[], kind: "csv" | "ndjson"): Promise<string> {
  const hash = createHash("sha256");
  const out = createWriteStream(file);
  const emit = async (s: string) => {
    hash.update(s);
    if (!out.write(s)) await once(out, "drain");
  };
  if (kind === "csv") await emit(`${cols.join(",")}\n`);
  const BATCH = 5000;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await emit(
      chunk
        .map((r) => (kind === "csv" ? cols.map((c) => csvCell(r[c])).join(",") : JSON.stringify(Object.fromEntries(cols.map((c) => [c, r[c] ?? null])))))
        .join("\n") + "\n",
    );
  }
  out.end();
  await once(out, "finish");
  return hash.digest("hex");
}

const t0 = Date.now();
const ds = generateDataset({ seed, scale });
const tGen = Date.now() - t0;

const manifest: Record<string, unknown> = { org: ORG, seed, scale, range: RANGE, generated_by: "dxa-sample-data", tables: {} as Record<string, unknown> };
let total = 0;
for (const [key, rows] of Object.entries(ds.tables)) {
  const spec = PRODUCTS.find((p) => p.key === key);
  if (!spec) throw new Error(`Thiếu hợp đồng catalog cho ${key}`);
  const cols = spec.columns.map((c) => c.name);
  const [domain, product] = key.split(".");
  const dir = join(outDir, "data", domain);
  mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {};
  for (const kind of ["csv", "ndjson"] as const) {
    if (!formats.has(kind)) continue;
    files[`data/${domain}/${product}.${kind}`] = await writeRows(join(dir, `${product}.${kind}`), rows, cols, kind);
  }
  (manifest.tables as Record<string, unknown>)[key] = { fqn: spec.fqn, rows: rows.length, columns: cols, sha256: files };
  total += rows.length;
  console.log(`${key.padEnd(40)} ${String(rows.length).padStart(10)} dòng`);
}

writeFileSync(join(outDir, "catalog.json"), JSON.stringify({ org: ORG, domains: DOMAINS, products: PRODUCTS, glossary: GLOSSARY }, null, 2));
writeFileSync(join(outDir, "quality-defects.json"), JSON.stringify({ org: ORG, seed, scale, defects: ds.defects }, null, 2));
mkdirSync(join(outDir, "kb"), { recursive: true });
for (const d of ds.kb) writeFileSync(join(outDir, "kb", d.path), d.markdown);
writeFileSync(join(outDir, "manifest.json"), JSON.stringify({ ...manifest, total_rows: total, kb_docs: ds.kb.map((d) => d.path) }, null, 2));

console.log(`\nTổng ${total.toLocaleString("vi-VN")} dòng, ${Object.keys(ds.tables).length} bảng, ${ds.kb.length} tài liệu KB, ${ds.defects.length} lỗi cài sẵn`);
console.log(`Sinh ${(tGen / 1000).toFixed(1)}s, tổng ${((Date.now() - t0) / 1000).toFixed(1)}s → ${outDir}`);
