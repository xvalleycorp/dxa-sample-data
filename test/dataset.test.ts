import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PRODUCTS } from "../src/catalog.ts";
import { addDays } from "../src/calendar.ts";
import { generateDataset } from "../src/generate.ts";
import type { Row } from "../src/types.ts";

const ds = generateDataset();
const t = ds.tables;
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const ids = (rows: Row[], col: string) => new Set(rows.map((r) => String(r[col])));
const defect = (id: string) => ds.defects.find((d) => d.id === id)!;

describe("5 bảng gốc khớp dxa-analytics (seed 20261211, cỡ S)", () => {
  // Hash lấy từ dxa-analytics/src/demo/generator.ts generateDemoTables() ngày 2026-12-12.
  it.each([
    ["commerce.orders_published", 12089, "ec6535b99b553911"],
    ["commerce.customers_curated", 1200, "2a465e7735680eca"],
    ["finance.cogs_ledger_curated", 11352, "dd3de1addb3af28e"],
    ["support.tickets_published", 8181, "86c2da45f8eba96e"],
    ["content.cms_engagement_published", 5840, "4cdd03fc1fd9b853"],
  ])("%s", (key, rows, h) => {
    expect(t[key].length).toBe(rows);
    expect(hash(t[key])).toBe(h);
  });
});

describe("tính tất định", () => {
  it("cùng seed → cùng dữ liệu; khác seed → khác", () => {
    const again = generateDataset();
    for (const k of Object.keys(t)) expect(hash(again.tables[k])).toBe(hash(t[k]));
    expect(hash(generateDataset({ seed: 7 }).tables["commerce.order_lines_published"])).not.toBe(hash(t["commerce.order_lines_published"]));
  });
});

describe("toàn vẹn dữ liệu", () => {
  const orders = t["commerce.orders_published"];
  const lines = t["commerce.order_lines_published"];

  it("tổng dòng đơn = gross / discount / net của đơn, không có số âm", () => {
    const sum = new Map<string, [number, number, number]>();
    for (const l of lines) {
      const s = sum.get(String(l.order_id)) ?? [0, 0, 0];
      sum.set(String(l.order_id), [s[0] + Number(l.line_gross_vnd), s[1] + Number(l.line_discount_vnd), s[2] + Number(l.line_net_vnd)]);
      expect(Number(l.line_net_vnd)).toBeGreaterThanOrEqual(0);
      expect(Number(l.line_discount_vnd)).toBeGreaterThanOrEqual(0);
    }
    for (const o of orders) expect(sum.get(String(o.order_id))).toEqual([o.gross_amount_vnd, o.discount_vnd, o.net_revenue_vnd]);
  });

  it("đơn giá thực bán sát giá niêm yết (p5..p95 trong 0,8..1,2)", () => {
    const list = new Map(t["commerce.products_curated"].map((p) => [String(p.sku), Number(p.list_price_vnd)]));
    const r = lines.map((l) => Number(l.unit_price_vnd) / list.get(String(l.sku))!).sort((a, b) => a - b);
    expect(r[Math.floor(r.length * 0.05)]).toBeGreaterThan(0.8);
    expect(r[Math.floor(r.length * 0.95)]).toBeLessThan(1.2);
  });

  it("SKU chỉ bán sau ngày ra mắt", () => {
    const launched = new Map(t["commerce.products_curated"].map((p) => [String(p.sku), String(p.launched_date)]));
    for (const l of lines) expect(String(l.order_date) >= launched.get(String(l.sku))!).toBe(true);
  });

  it("khoá ngoại đều trỏ tới dòng có thật", () => {
    const orderIds = ids(orders, "order_id");
    const lineIds = ids(lines, "order_line_id");
    const custIds = ids(t["commerce.customers_curated"], "customer_id");
    const skus = ids(t["commerce.products_curated"], "sku");
    const ticketIds = ids(t["support.tickets_published"], "ticket_id");
    const paymentIds = ids(t["commerce.payments_curated"], "payment_id");
    const check = (table: string, col: string, target: Set<string>, nullable = false) => {
      for (const r of t[table]) {
        if (r[col] === null && nullable) continue;
        expect(target.has(String(r[col])), `${table}.${col}=${r[col]}`).toBe(true);
      }
    };
    check("commerce.order_lines_published", "order_id", orderIds);
    check("commerce.order_lines_published", "sku", skus);
    check("commerce.payments_curated", "order_id", orderIds);
    check("commerce.returns_curated", "order_line_id", lineIds);
    check("commerce.order_events_raw", "order_id", orderIds);
    check("commerce.customer_contacts_raw", "customer_id", custIds);
    check("support.ticket_links_curated", "ticket_id", ticketIds);
    check("support.ticket_links_curated", "customer_id", custIds);
    check("support.ticket_links_curated", "order_id", orderIds, true);
    check("support.ticket_links_curated", "sku", skus, true);
    check("support.ticket_messages_raw", "ticket_id", ticketIds);
    check("marketing.web_sessions_raw", "customer_id", custIds, true);
    check("marketing.web_sessions_raw", "converted_order_id", orderIds, true);
    check("privacy.consent_events_curated", "customer_id", custIds);
    check("privacy.dsar_requests_curated", "customer_id", custIds);
    check("ml.customer_features_weekly", "customer_id", custIds);
    check("ml.churn_labels", "customer_id", custIds);
    check("ml.fraud_labels", "payment_id", paymentIds);
    check("ml.demand_daily", "sku", skus);
  });

  it("mỗi đơn E-Commerce có đúng một phiên chuyển đổi", () => {
    const ecom = orders.filter((o) => o.channel === "E-Commerce").length;
    const conv = t["marketing.web_sessions_raw"].filter((s) => s.converted_order_id !== null);
    expect(conv.length).toBe(ecom);
    expect(new Set(conv.map((s) => s.converted_order_id)).size).toBe(ecom);
  });

  it("đơn hoàn tiền có phiếu trả và giao dịch hoàn tiền âm", () => {
    const refunded = orders.filter((o) => o.order_status === "refunded");
    expect(t["commerce.returns_curated"].length).toBe(refunded.length);
    const neg = t["commerce.payments_curated"].filter((p) => p.status === "refunded");
    expect(neg.length).toBe(refunded.length);
    for (const p of neg) expect(Number(p.amount_vnd)).toBeLessThan(0);
  });
});

describe("ML: đúng thời điểm, không rò rỉ nhãn", () => {
  const orders = t["commerce.orders_published"];

  it("orders_90d chỉ đếm đơn trước as_of_date", () => {
    const feats = t["ml.customer_features_weekly"].filter((_, i) => i % 997 === 0);
    for (const f of feats) {
      const from = addDays(String(f.as_of_date), -90);
      const n = orders.filter((o) => o.customer_id === f.customer_id && o.order_status === "completed" && String(o.order_date) >= from && String(o.order_date) < String(f.as_of_date)).length;
      expect(f.orders_90d).toBe(n);
    }
  });

  it("nhãn rời bỏ khớp đơn trong 90 ngày sau mốc; nhãn chỉ có khi đủ cửa sổ", () => {
    for (const l of t["ml.churn_labels"].filter((_, i) => i % 211 === 0)) {
      const end = addDays(String(l.as_of_date), 90);
      const bought = orders.some((o) => o.customer_id === l.customer_id && o.order_status === "completed" && String(o.order_date) >= String(l.as_of_date) && String(o.order_date) < end);
      expect(l.churned).toBe(!bought);
      expect(String(l.label_available_date) <= "2026-11-30").toBe(true);
    }
  });

  it("nhãn gian lận có mặt nhưng hiếm (0,1%–3%)", () => {
    const fl = t["ml.fraud_labels"];
    const rate = fl.filter((r) => r.is_fraud).length / fl.length;
    expect(rate).toBeGreaterThan(0.001);
    expect(rate).toBeLessThan(0.03);
  });
});

describe("đáp án lỗi chất lượng khớp dữ liệu", () => {
  const raw = t["commerce.orders_raw"];

  it("trùng, thiếu, mồ côi, sai giá trị, sai trạng thái, đổi schema", () => {
    const cnt = new Map<string, number>();
    for (const r of raw) cnt.set(String(r.order_id), (cnt.get(String(r.order_id)) ?? 0) + 1);
    expect([...cnt.values()].filter((n) => n > 1).length).toBe(defect("DQ-ORD-DUP").count);
    const uniq = [...new Map(raw.map((r) => [String(r.order_id), r])).values()];
    expect(uniq.filter((r) => r.customer_id === null).length).toBe(defect("DQ-ORD-NULL-CUST").count);
    const custs = ids(t["commerce.customers_curated"], "customer_id");
    expect(uniq.filter((r) => r.customer_id !== null && !custs.has(String(r.customer_id))).length).toBe(defect("DQ-ORD-ORPHAN").count);
    expect(uniq.filter((r) => Number(r.net_revenue_vnd) > Number(r.gross_amount_vnd)).length).toBe(defect("DQ-ORD-NET-GT-GROSS").count);
    expect(uniq.filter((r) => !["completed", "refunded", "cancelled"].includes(String(r.order_status))).length).toBe(defect("DQ-ORD-STATUS").count);
    expect(uniq.filter((r) => r.channel === null).length).toBe(defect("DQ-ORD-SCHEMA-DRIFT").count);
    expect(uniq.filter((r) => r.channel === null).every((r) => String(r.order_date) >= "2026-09-01")).toBe(true);
  });

  it("sự kiện trùng event_id", () => {
    const cnt = new Map<string, number>();
    for (const e of t["commerce.order_events_raw"]) cnt.set(String(e.event_id), (cnt.get(String(e.event_id)) ?? 0) + 1);
    expect([...cnt.values()].filter((n) => n > 1).length).toBe(defect("DQ-EVT-DUP").count);
  });

  it("xoá theo yêu cầu: đúng 2 hồ sơ bị bỏ sót, các hồ sơ khác đã xoá PII", () => {
    const done = t["privacy.dsar_requests_curated"].filter((d) => d.request_type === "erasure" && d.status === "completed");
    const contacts = new Map(t["commerce.customer_contacts_raw"].map((c) => [String(c.customer_id), c]));
    const missed = done.filter((d) => contacts.get(String(d.customer_id))!.erased_at === null).map((d) => String(d.customer_id));
    expect(new Set(missed).size).toBe(defect("PRIV-ERASURE-MISSED").count);
    for (const d of done) {
      const c = contacts.get(String(d.customer_id))!;
      if (c.erased_at !== null) expect(c.contact_national_id).toBeNull();
    }
  });
});

describe("catalog", () => {
  it("mọi bảng có hợp đồng; cột dữ liệu đúng bằng cột trong hợp đồng", () => {
    expect(new Set(PRODUCTS.map((p) => p.key))).toEqual(new Set(Object.keys(t)));
    for (const p of PRODUCTS) {
      const declared = p.columns.map((c) => c.name).sort();
      const actual = new Set<string>();
      for (const r of t[p.key].slice(0, 2000)) for (const k of Object.keys(r)) actual.add(k);
      expect([...actual].sort(), p.key).toEqual(declared);
      expect(p.fqn).toBe(`acme-vn.${p.key}`);
    }
  });

  it("khoá chính duy nhất ở tầng curated/published", () => {
    for (const p of PRODUCTS.filter((x) => x.readiness_tier !== "raw" && x.primary_key.length)) {
      const keys = t[p.key].map((r) => p.primary_key.map((k) => String(r[k])).join("|"));
      expect(new Set(keys).size, p.key).toBe(keys.length);
    }
  });

  it("cột PII đều có cách che (trừ cột đã xoá theo yêu cầu)", () => {
    for (const p of PRODUCTS) for (const c of p.columns) if (c.classification === "PII") expect(c.masking, `${p.key}.${c.name}`).not.toBe("none");
  });

  it("dữ liệu giả lập: email example.com, CCCD mã tỉnh 000, IP dải tài liệu", () => {
    for (const c of t["commerce.customer_contacts_raw"]) {
      if (c.contact_email) expect(String(c.contact_email)).toMatch(/@example\.com$/);
      if (c.contact_national_id) expect(String(c.contact_national_id)).toMatch(/^000\d{9}$/);
    }
    for (const s of t["marketing.web_sessions_raw"].slice(0, 5000)) expect(String(s.client_ip)).toMatch(/^(192\.0\.2|198\.51\.100|203\.0\.113)\./);
  });
});

describe("KnowledgeBase", () => {
  it("SKU trong tài liệu đều tồn tại; id không trùng", () => {
    const skus = ids(t["commerce.products_curated"], "sku");
    for (const d of ds.kb) for (const s of d.related_skus) expect(skus.has(s)).toBe(true);
    expect(new Set(ds.kb.map((d) => d.id)).size).toBe(ds.kb.length);
  });

  it("tài liệu được hội thoại CSKH trích dẫn đều có", () => {
    const kbIds = new Set(ds.kb.map((d) => d.id));
    for (const m of t["support.ticket_messages_raw"]) {
      const ref = /mục (kb-[a-z-]+)/.exec(String(m.body));
      if (ref) expect(kbIds.has(ref[1])).toBe(true);
    }
  });
});
