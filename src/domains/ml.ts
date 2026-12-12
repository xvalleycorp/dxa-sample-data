// Miền ml: dữ liệu cho FeatureStore và MLOps.
// - customer_features_weekly: ảnh chụp feature theo tuần, tính ĐÚNG THỜI ĐIỂM (chỉ dùng dữ liệu trước as_of_date)
//   → demo point-in-time join, chống rò rỉ nhãn.
// - churn_labels: nhãn "không mua trong 90 ngày tới", chỉ có khi đã đủ 90 ngày quan sát.
// - fraud_labels: nhãn gian lận đến trễ (chargeback 7–45 ngày) → demo độ trễ nhãn, đánh giá model trên dữ liệu chưa đủ nhãn.
// - demand_daily: số lượng bán theo SKU × ngày (kể cả ngày 0) cho dự báo nhu cầu.

import { RANGE, TET, addDays, dayDiff, days, demand, weekStart } from "../calendar.ts";
import { Rng, subSeed } from "../rng.ts";
import type { Dataset, Row } from "../types.ts";
import type { CommerceContext } from "./commerce.ts";
import type { LegacyResult } from "./legacy.ts";

const r2 = (v: number) => Math.round(v * 100) / 100;

export function generateMl(seed: number, legacy: LegacyResult, commerce: CommerceContext, ticketLinks: Row[]): Dataset {
  const rng = new Rng(subSeed(seed, "ml"));
  const custs = legacy.customers;

  // Đơn và ticket theo khách, sắp theo ngày.
  const ordersBy = new Map<string, Row[]>();
  for (const o of commerce.orders) {
    const id = String(o.customer_id);
    if (!ordersBy.has(id)) ordersBy.set(id, []);
    ordersBy.get(id)!.push(o);
  }
  const ticketById = new Map(legacy.tables["support.tickets_published"].map((t) => [String(t.ticket_id), t]));
  const ticketsBy = new Map<string, Row[]>();
  for (const l of ticketLinks) {
    const id = String(l.customer_id);
    if (!ticketsBy.has(id)) ticketsBy.set(id, []);
    ticketsBy.get(id)!.push(ticketById.get(String(l.ticket_id))!);
  }

  // ── Feature theo tuần ──
  const weeks = [...new Set(days(RANGE.start, RANGE.end).map(weekStart))].filter((w) => w >= RANGE.start);
  const features: Row[] = [];
  for (const c of custs) {
    const signup = commerce.signup.get(c.id)!;
    const os = ordersBy.get(c.id) ?? [];
    const ts = ticketsBy.get(c.id) ?? [];
    for (const asOf of weeks) {
      if (signup > asOf) continue;
      const from = addDays(asOf, -90);
      let n = 0, rev = 0, refunds = 0, last: string | null = null;
      for (const o of os) {
        const d = String(o.order_date);
        if (d >= asOf) break;
        if (o.order_status === "completed" || o.order_status === "refunded") last = d;
        if (d < from) continue;
        if (o.order_status === "completed") { n++; rev += Number(o.net_revenue_vnd); }
        if (o.order_status === "refunded") refunds++;
      }
      let tn = 0, csat = 0, slaMiss = 0;
      for (const t of ts) {
        const d = String(t.created_date);
        if (d >= asOf || d < from) continue;
        tn++; csat += Number(t.csat_score); if (!t.sla_met) slaMiss++;
      }
      features.push({
        customer_id: c.id,
        as_of_date: asOf,
        segment: c.segment,
        region: c.region,
        tenure_days: Math.max(0, Math.round(dayDiff(asOf, signup))),
        orders_90d: n,
        net_revenue_90d_vnd: rev,
        refunds_90d: refunds,
        days_since_last_order: last ? Math.round(dayDiff(asOf, last)) : null,
        tickets_90d: tn,
        avg_csat_90d: tn ? r2(csat / tn) : null,
        sla_missed_90d: slaMiss,
      });
    }
  }

  // ── Nhãn rời bỏ (theo tháng, cần đủ 90 ngày tương lai) ──
  const churn: Row[] = [];
  for (const asOf of ["2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"]) {
    const horizon = addDays(asOf, 90);
    for (const c of custs) {
      const os = (ordersBy.get(c.id) ?? []).filter((o) => o.order_status === "completed");
      const activeBefore = os.some((o) => String(o.order_date) < asOf && String(o.order_date) >= addDays(asOf, -180));
      if (!activeBefore) continue;
      const boughtAfter = os.some((o) => String(o.order_date) >= asOf && String(o.order_date) < horizon);
      churn.push({ customer_id: c.id, as_of_date: asOf, label_horizon_days: 90, churned: !boughtAfter, label_available_date: horizon });
    }
  }

  // ── Nhãn gian lận (đến trễ) ──
  const fraudLabels: Row[] = [];
  for (const p of commerce.payments) {
    if (p.ip_country === null || p.status !== "succeeded") continue;
    const fraud = Boolean(p.__fraud);
    const lag = fraud ? rng.int(7, 45) : rng.int(1, 3);
    const labeled = addDays(String(p.payment_date), lag);
    if (labeled > RANGE.end) continue; // nhãn chưa về → demo "unlabeled tail"
    fraudLabels.push({
      payment_id: p.payment_id,
      is_fraud: fraud,
      label_source: fraud ? rng.pick([["chargeback", 7], ["manual_review", 3]]) : "auto_clear",
      labeled_date: labeled,
    });
  }

  // ── Nhu cầu theo SKU × ngày ──
  const unitsBy = new Map<string, number>();
  const revBy = new Map<string, number>();
  const status = new Map(commerce.orders.map((o) => [String(o.order_id), String(o.order_status)]));
  for (const l of commerce.lines) {
    if (status.get(String(l.order_id)) === "cancelled") continue;
    const k = `${l.order_date}|${l.sku}`;
    unitsBy.set(k, (unitsBy.get(k) ?? 0) + Number(l.quantity));
    revBy.set(k, (revBy.get(k) ?? 0) + Number(l.line_net_vnd));
  }
  const demandDaily: Row[] = [];
  for (const d of days(RANGE.start, RANGE.end)) {
    const { promo } = demand(d);
    const toTet = dayDiff(TET, d);
    for (const p of commerce.products) {
      if (p.launched_date > d) continue;
      const k = `${d}|${p.sku}`;
      demandDaily.push({ date: d, sku: p.sku, category: p.category, units: unitsBy.get(k) ?? 0, net_revenue_vnd: revBy.get(k) ?? 0, promo_intensity: promo, tet_window: toTet > -14 && toTet <= 25 });
    }
  }

  return {
    "ml.customer_features_weekly": features,
    "ml.churn_labels": churn,
    "ml.fraud_labels": fraudLabels,
    "ml.demand_daily": demandDaily,
  };
}
