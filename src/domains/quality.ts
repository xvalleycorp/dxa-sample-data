// Lỗi chất lượng cài sẵn (có đáp án) — để demo Data Quality, Observability và Governance trên dữ liệu thật,
// không chỉ trên metadata. Bảng published/curated giữ sạch; lỗi nằm ở tầng raw, như hệ thống thật:
//
//   commerce.orders_raw          bản ghi nguồn của orders_published + lỗi cài sẵn + ingested_at/source_system
//   commerce.order_events_raw    trùng event_id, đến trễ (ingested_at muộn nhiều ngày)
//   commerce.customer_contacts_raw  yêu cầu xoá đã hoàn tất nhưng còn PII (phần lớn đã xoá đúng)
//
// Mọi lỗi được liệt kê trong `defects` (loại, bảng, khoá dòng, câu kiểm tra gợi ý) → quality-defects.json.

import { Rng, subSeed } from "../rng.ts";
import type { Dataset, Row } from "../types.ts";

export interface Defect {
  id: string;
  table: string;
  kind: string;
  description: string;
  /** Câu SQL gợi ý để phát hiện (cú pháp chung, chạy được trên DuckDB/Basin SQL). */
  check_sql: string;
  /** Số dòng/khoá bị ảnh hưởng (đáp án để chấm bộ kiểm tra chất lượng). */
  count: number;
  /** Tối đa 20 khoá mẫu. */
  sample_keys: string[];
}

const SCHEMA_DRIFT_FROM = "2026-09-01";

export function injectQuality(seed: number, tables: Dataset, erased: Map<string, string>, profilingWithdrawn: Map<string, string>): { tables: Dataset; defects: Defect[] } {
  const rng = new Rng(subSeed(seed, "quality"));
  const defects: Defect[] = [];
  const add = (d: Omit<Defect, "count" | "sample_keys">, keys: string[]) =>
    keys.length && defects.push({ ...d, count: keys.length, sample_keys: keys.slice(0, 20) });

  // ── commerce.orders_raw ──
  const customers = new Set(tables["commerce.customers_curated"].map((c) => String(c.customer_id)));
  const raw: Row[] = [];
  const dup: string[] = [], nullCust: string[] = [], badAmount: string[] = [], unitError: string[] = [], dirtyStatus: string[] = [], orphan: string[] = [], late: string[] = [];
  for (const o of tables["commerce.orders_published"]) {
    const date = String(o.order_date);
    const drift = date >= SCHEMA_DRIFT_FROM;
    const lateDays = rng.chance(0.02) ? rng.int(3, 20) : 0;
    const ingested = new Date(Date.parse(`${date}T23:30:00+07:00`) + (lateDays * 86400 + rng.int(60, 3600)) * 1000).toISOString().replace(".000Z", "Z");
    const r: Row = {
      ...o,
      channel: drift ? null : o.channel,
      sales_channel: drift ? o.channel : null,
      source_system: o.channel === "Retail POS" ? "pos-sync" : o.channel === "E-Commerce" ? "web-shop" : "erp",
      ingested_at: ingested,
    };
    if (lateDays) late.push(String(o.order_id));
    const roll = rng.u();
    if (roll < 0.003) { r.customer_id = null; nullCust.push(String(o.order_id)); }
    else if (roll < 0.005) {
      // Mã khách ngoài dải đã cấp (KH9xxxxx) → chắc chắn không có trong customers_curated.
      r.customer_id = `KH9${String(rng.int(0, 99999)).padStart(5, "0")}`;
      if (!customers.has(String(r.customer_id))) orphan.push(String(o.order_id));
      else r.customer_id = o.customer_id;
    }
    else if (roll < 0.006) { r.net_revenue_vnd = Number(o.gross_amount_vnd) + 1000 * rng.int(1, 500); badAmount.push(String(o.order_id)); }
    else if (roll < 0.0065) { r.gross_amount_vnd = Number(o.gross_amount_vnd) * 1000; unitError.push(String(o.order_id)); }
    else if (roll < 0.0085) { r.order_status = rng.one(["COMPLETED", "Completed ", " completed", "hoàn tất"]); dirtyStatus.push(String(o.order_id)); }
    raw.push(r);
    if (rng.chance(0.005)) { raw.push({ ...r, ingested_at: new Date(Date.parse(ingested) + rng.int(1, 600) * 1000).toISOString().replace(".000Z", "Z") }); dup.push(String(o.order_id)); }
  }
  const T = "commerce.orders_raw";
  add({ id: "DQ-ORD-DUP", table: T, kind: "duplicate", description: "Bản ghi đơn bị nạp hai lần (đồng bộ lại từ nguồn).", check_sql: `SELECT order_id, COUNT(*) AS n FROM ${T} GROUP BY order_id HAVING COUNT(*) > 1` }, dup);
  add({ id: "DQ-ORD-NULL-CUST", table: T, kind: "completeness", description: "Thiếu customer_id.", check_sql: `SELECT order_id FROM ${T} WHERE customer_id IS NULL` }, nullCust);
  add({ id: "DQ-ORD-ORPHAN", table: T, kind: "referential_integrity", description: "customer_id không có trong commerce.customers_curated.", check_sql: `SELECT r.order_id FROM ${T} r LEFT JOIN commerce.customers_curated c ON c.customer_id = r.customer_id WHERE r.customer_id IS NOT NULL AND c.customer_id IS NULL` }, orphan);
  add({ id: "DQ-ORD-NET-GT-GROSS", table: T, kind: "validity", description: "Doanh thu thuần lớn hơn giá trị gộp.", check_sql: `SELECT order_id FROM ${T} WHERE net_revenue_vnd > gross_amount_vnd` }, badAmount);
  add({ id: "DQ-ORD-UNIT", table: T, kind: "outlier", description: "Sai đơn vị (nhân 1.000) ở gross_amount_vnd.", check_sql: `SELECT order_id FROM ${T} WHERE gross_amount_vnd > 1000 * net_revenue_vnd` }, unitError);
  add({ id: "DQ-ORD-STATUS", table: T, kind: "validity", description: "Giá trị order_status ngoài danh mục (hoa/thường, khoảng trắng, tiếng Việt).", check_sql: `SELECT order_id, order_status FROM ${T} WHERE order_status NOT IN ('completed','refunded','cancelled')` }, dirtyStatus);
  add({ id: "DQ-ORD-LATE", table: T, kind: "timeliness", description: "Đến trễ ≥ 3 ngày so với ngày đơn.", check_sql: `SELECT order_id FROM ${T} WHERE CAST(ingested_at AS DATE) - CAST(order_date AS DATE) >= 3` }, late);
  const driftKeys = [...new Set(raw.filter((r) => r.channel === null && r.sales_channel !== null).map((r) => String(r.order_id)))];
  add({ id: "DQ-ORD-SCHEMA-DRIFT", table: T, kind: "schema_drift", description: `Từ ${SCHEMA_DRIFT_FROM} nguồn đổi tên cột channel → sales_channel.`, check_sql: `SELECT MIN(order_date) FROM ${T} WHERE channel IS NULL AND sales_channel IS NOT NULL` }, driftKeys);

  // ── commerce.order_events_raw: trùng và đến trễ ──
  const events = tables["commerce.order_events_raw"];
  const evOut: Row[] = [];
  const evDup: string[] = [], evLate: string[] = [];
  for (const e of events) {
    const r = { ...e };
    if (rng.chance(0.015)) {
      r.ingested_at = new Date(Date.parse(String(e.occurred_at)) + rng.int(1, 10) * 86400_000).toISOString().replace(".000Z", "Z");
      evLate.push(String(e.event_id));
    }
    evOut.push(r);
    if (rng.chance(0.003)) { evOut.push({ ...r }); evDup.push(String(e.event_id)); }
  }
  tables["commerce.order_events_raw"] = evOut;
  const E = "commerce.order_events_raw";
  add({ id: "DQ-EVT-DUP", table: E, kind: "duplicate", description: "Sự kiện gửi lặp (at-least-once) — cần khử trùng theo event_id.", check_sql: `SELECT event_id, COUNT(*) FROM ${E} GROUP BY event_id HAVING COUNT(*) > 1` }, evDup);
  add({ id: "DQ-EVT-LATE", table: E, kind: "timeliness", description: "Sự kiện đến trễ 1–10 ngày (out-of-order).", check_sql: `SELECT event_id FROM ${E} WHERE ingested_at > occurred_at + INTERVAL '1' DAY` }, evLate);

  // ── Xoá theo yêu cầu: phần lớn đã xoá đúng, cố ý bỏ sót 2 hồ sơ ──
  const C = "commerce.customer_contacts_raw";
  const missed: string[] = [];
  let i = 0;
  for (const c of tables[C]) {
    const done = erased.get(String(c.customer_id));
    if (!done) continue;
    if (i++ < 2) { missed.push(String(c.customer_id)); continue; }
    for (const k of ["contact_full_name", "contact_dob", "contact_national_id", "contact_phone", "contact_email", "contact_personal_email", "billing_address"]) c[k] = null;
    c.erased_at = done;
  }
  add({ id: "PRIV-ERASURE-MISSED", table: C, kind: "privacy", description: "Yêu cầu xoá đã ghi 'completed' trong privacy.dsar_requests_curated nhưng hồ sơ vẫn còn PII.", check_sql: `SELECT d.customer_id FROM privacy.dsar_requests_curated d JOIN ${C} c ON c.customer_id = d.customer_id WHERE d.request_type = 'erasure' AND d.status = 'completed' AND c.erased_at IS NULL` }, missed);

  // ── Theo dõi sau khi rút đồng ý phân tích hành vi (phát sinh tự nhiên, chỉ thống kê) ──
  const tracked = new Set<string>();
  for (const s of tables["marketing.web_sessions_raw"]) {
    const w = s.customer_id ? profilingWithdrawn.get(String(s.customer_id)) : undefined;
    if (w && String(s.session_start) > w) tracked.add(String(s.session_id));
  }
  add({ id: "PRIV-PROFILING-AFTER-WITHDRAW", table: "marketing.web_sessions_raw", kind: "privacy", description: "Phiên web vẫn gắn customer_id sau khi khách rút đồng ý analytics_profiling.", check_sql: "SELECT s.session_id FROM marketing.web_sessions_raw s JOIN privacy.consent_events_curated c ON c.customer_id = s.customer_id AND c.purpose = 'analytics_profiling' AND c.action = 'withdraw' WHERE s.session_start > c.captured_at" }, [...tracked]);

  // ── PII trong văn bản tự do ──
  const M = "support.ticket_messages_raw";
  const piiMsgs = tables[M].filter((m) => /\+84 \d{3} \d{3} \d{3}/.test(String(m.body))).map((m) => String(m.message_id));
  add({ id: "PII-FREE-TEXT", table: M, kind: "privacy", description: "Số điện thoại lẫn trong nội dung hội thoại (cột body không được phân loại PII).", check_sql: `SELECT message_id FROM ${M} WHERE regexp_matches(body, '\\+84 [0-9]{3} [0-9]{3} [0-9]{3}')` }, piiMsgs);

  tables[T] = raw;
  return { tables, defects };
}
