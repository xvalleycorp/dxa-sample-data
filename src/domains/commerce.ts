// Miền commerce mở rộng: sản phẩm, dòng đơn (một–nhiều), thanh toán, trả hàng, tồn kho theo tuần,
// hồ sơ liên hệ khách hàng (PII đầy đủ) và luồng sự kiện đơn hàng (CDC, theo envelope chuẩn của DXA Lakehouse).
//
// Bất biến (có test): tổng dòng đơn = gross/discount/net của đơn; mọi khoá ngoại trỏ tới dòng có thật.

import { CATEGORY_BY_NAME, WAREHOUSE_BY_REGION, ascii, buildProducts, companyName, docIp, personName, PROVINCES_BY_REGION, streetAddress, type Product } from "../dicts.ts";
import { addDays, dayDiff, RANGE, vnTimestamp, weekStart, days } from "../calendar.ts";
import { Rng, cumulative, subSeed } from "../rng.ts";
import { ORG, type Dataset, type Row } from "../types.ts";
import type { LegacyResult } from "./legacy.ts";

const pad = (n: number, w: number) => String(n).padStart(w, "0");

const LINES_MEAN: Record<string, number> = { Enterprise: 3, "Mid-Market": 1.8, SME: 0.9 };

const PAYMENT_METHODS: Record<string, [string, number][]> = {
  "B2B Direct": [["Chuyển khoản", 55], ["Công nợ 30 ngày", 45]],
  Partner: [["Chuyển khoản", 70], ["Công nợ 30 ngày", 30]],
  "E-Commerce": [["Ví điện tử", 38], ["Thẻ", 30], ["COD", 22], ["Chuyển khoản", 10]],
  "Retail POS": [["Tiền mặt", 35], ["Thẻ", 30], ["QR chuyển khoản", 35]],
};
const RETURN_REASONS: [string, number][] = [
  ["Hàng lỗi kỹ thuật", 30], ["Giao sai sản phẩm", 14], ["Không đúng mô tả", 18], ["Đổi ý", 22], ["Giao trễ", 16],
];
const USER_AGENTS = ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", "Mozilla/5.0 (Linux; Android 15)", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_5)", "AcmePOS/4.2 (Android 13)"];

export interface CommerceContext {
  products: Product[];
  /** order_id → khoá phụ cần cho các miền khác. */
  orders: Row[];
  lines: Row[];
  payments: Row[];
  signup: Map<string, string>;
}

/** Phân bổ `total` theo trọng số: làm tròn xuống nghìn, phần dư (≥ 0) dồn vào phần tử lớn nhất → tổng luôn đúng, không âm. */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0) || 1;
  const out = weights.map((w) => Math.floor((total * w) / sum / 1000) * 1000);
  const big = weights.indexOf(Math.max(...weights));
  out[big] += total - out.reduce((s, v) => s + v, 0);
  return out;
}

export function generateCommerce(seed: number, scale: number, legacy: LegacyResult): { tables: Dataset; ctx: CommerceContext } {
  const rng = new Rng(subSeed(seed, "commerce"));
  const products = buildProducts(rng);
  const orders = legacy.tables["commerce.orders_published"];
  const custById = new Map(legacy.customers.map((c) => [c.id, c]));

  // ── Sản phẩm ──
  const productRows: Row[] = products.map((p) => ({
    sku: p.sku,
    product_name: p.name,
    category: p.category,
    brand: p.brand,
    list_price_vnd: p.list_price_vnd,
    unit_cost_vnd: p.unit_cost_vnd,
    uom: p.uom,
    is_stocked: p.stocked,
    launched_date: p.launched_date,
    status: p.status,
  }));

  // Trọng số SKU theo kênh (cộng dồn sẵn để chọn nhanh).
  const byChannel = new Map<string, { items: Product[]; cum: number[] }>();
  for (const ch of ["B2B Direct", "Partner", "E-Commerce", "Retail POS"]) {
    const items = products.filter((p) => p.status === "active" || ch !== "E-Commerce");
    byChannel.set(ch, { items, cum: cumulative(items.map((p) => p.popularity * (CATEGORY_BY_NAME.get(p.category)!.channel[ch] ?? 0.1))) });
  }

  // ── Dòng đơn ──
  const lines: Row[] = [];
  for (const o of orders) {
    const segment = custById.get(String(o.customer_id))!.segment;
    const gross = Number(o.gross_amount_vnd);
    const pool = byChannel.get(String(o.channel))!;
    const date = String(o.order_date);
    const k = 1 + rng.poisson(LINES_MEAN[segment]);
    // Chia ngân sách đơn cho k dòng, mỗi dòng chọn SKU có giá niêm yết vừa ngân sách dòng.
    const shares = Array.from({ length: k }, () => rng.lognormal(1, 0.5));
    const shareSum = shares.reduce((s, v) => s + v, 0);
    const chosen: Product[] = [];
    const qty: number[] = [];
    for (let i = 0; i < k; i++) {
      const budget = (gross * shares[i]) / shareSum;
      let pick: Product | null = null;
      for (let tries = 0; tries < 12 && !pick; tries++) {
        const p = rng.pickCum(pool.items, pool.cum);
        // SKU mới chỉ bán sau ngày ra mắt; không lặp SKU trong một đơn; giá phải vừa ngân sách dòng.
        if (p.launched_date <= date && !chosen.includes(p) && p.list_price_vnd <= budget * 1.1) pick = p;
      }
      if (!pick) continue;
      chosen.push(pick);
      qty.push(Math.max(1, Math.round(budget / pick.list_price_vnd)));
    }
    if (!chosen.length) {
      const cheapest = pool.items.filter((p) => p.launched_date <= date).sort((a, b) => a.list_price_vnd - b.list_price_vnd)[0];
      chosen.push(cheapest);
      qty.push(Math.max(1, Math.round(gross / cheapest.list_price_vnd)));
    }
    // Dòng bị bỏ (không tìm được SKU vừa ngân sách) → dồn số lượng vào dòng rẻ nhất để giá thực bán sát niêm yết.
    const base = chosen.reduce((s, p, i) => s + qty[i] * p.list_price_vnd, 0);
    if (gross / base > 1.12) {
      const j = chosen.reduce((m, p, i) => (p.list_price_vnd < chosen[m].list_price_vnd ? i : m), 0);
      qty[j] += Math.max(0, Math.round((gross - base) / chosen[j].list_price_vnd));
    }
    const weight = chosen.map((p, i) => qty[i] * p.list_price_vnd);
    const lg = allocate(gross, weight);
    const ld = allocate(Number(o.discount_vnd), weight);
    chosen.forEach((p, i) => {
      lines.push({
        order_line_id: `${o.order_id}-${i + 1}`,
        order_id: o.order_id,
        line_no: i + 1,
        order_date: o.order_date,
        sku: p.sku,
        quantity: qty[i],
        unit_price_vnd: Math.round(lg[i] / qty[i] / 100) * 100,
        line_gross_vnd: lg[i],
        line_discount_vnd: ld[i],
        line_net_vnd: lg[i] - ld[i],
      });
    });
  }

  // ── Ngày đăng ký của khách (trước đơn đầu tiên) ──
  const firstOrder = new Map<string, string>();
  for (const o of orders) if (!firstOrder.has(String(o.customer_id))) firstOrder.set(String(o.customer_id), String(o.order_date));
  const signup = new Map<string, string>();
  for (const c of legacy.customers) {
    const first = firstOrder.get(c.id);
    signup.set(c.id, first ? addDays(first, -rng.int(0, 400)) : addDays(RANGE.end, -rng.int(5, 700)));
  }

  // ── Thanh toán + gian lận ──
  const payments: Row[] = [];
  const seenCustomer = new Set<string>();
  let pseq = 0;
  for (const o of orders) {
    const cust = String(o.customer_id);
    const isNew = !seenCustomer.has(cust);
    seenCustomer.add(cust);
    const channel = String(o.channel);
    const method = rng.pick(PAYMENT_METHODS[channel]);
    const date = String(o.order_date);
    const online = channel === "E-Commerce" && (method === "Thẻ" || method === "Ví điện tử");
    const net = Number(o.net_revenue_vnd);
    const fraud = online && rng.chance(0.004 + (isNew ? 0.012 : 0) + (net > 5_000_000 ? 0.01 : 0));
    const foreign = fraud ? rng.chance(0.45) : rng.chance(0.015);
    const minute = fraud && rng.chance(0.4) ? rng.int(0, 5 * 60) : rng.int(7 * 60, 23 * 60);
    const attempts = fraud && rng.chance(0.5) ? rng.int(2, 4) : rng.chance(0.04) ? 2 : 1;
    const status = o.order_status === "cancelled" ? (rng.chance(0.6) ? "failed" : "voided") : "succeeded";
    const paidAt = method === "Công nợ 30 ngày" ? vnTimestamp(addDays(date, rng.int(20, 45)), rng.int(8 * 60, 17 * 60)) : vnTimestamp(date, minute);
    payments.push({
      payment_id: `TT${pad(++pseq, 7)}`,
      order_id: o.order_id,
      payment_date: paidAt.slice(0, 10),
      paid_at: paidAt,
      method,
      amount_vnd: net,
      status,
      attempt_count: attempts,
      is_first_order: isNew,
      ip_country: online ? (foreign ? rng.pick([["SG", 3], ["US", 2], ["NG", 1], ["RU", 1]]) : "VN") : null,
      card_bin_country: method === "Thẻ" ? (foreign && rng.chance(0.6) ? rng.pick([["US", 2], ["GB", 1], ["SG", 1]]) : "VN") : null,
      __fraud: fraud,
    });
    if (o.order_status === "refunded") {
      const rd = addDays(date, rng.int(3, 25));
      payments.push({
        payment_id: `TT${pad(++pseq, 7)}`,
        order_id: o.order_id,
        payment_date: rd,
        paid_at: vnTimestamp(rd, rng.int(9 * 60, 17 * 60)),
        method,
        amount_vnd: -net,
        status: "refunded",
        attempt_count: 1,
        is_first_order: false,
        ip_country: null,
        card_bin_country: null,
        __fraud: false,
      });
    }
  }

  // ── Trả hàng (mỗi đơn hoàn tiền một phiếu, gắn dòng giá trị lớn nhất) ──
  const linesByOrder = new Map<string, Row[]>();
  for (const l of lines) {
    const id = String(l.order_id);
    if (!linesByOrder.has(id)) linesByOrder.set(id, []);
    linesByOrder.get(id)!.push(l);
  }
  const returns: Row[] = [];
  let rseq = 0;
  for (const o of orders) {
    if (o.order_status !== "refunded") continue;
    const ls = linesByOrder.get(String(o.order_id))!;
    const top = ls.reduce((a, b) => (Number(b.line_net_vnd) > Number(a.line_net_vnd) ? b : a));
    const requested = addDays(String(o.order_date), rng.int(1, 14));
    returns.push({
      return_id: `TH${pad(++rseq, 6)}`,
      order_id: o.order_id,
      order_line_id: top.order_line_id,
      requested_date: requested,
      resolved_date: addDays(requested, rng.int(1, 10)),
      reason: rng.pick(RETURN_REASONS),
      refund_amount_vnd: o.net_revenue_vnd,
    });
  }

  // ── Tồn kho theo tuần (chỉ hàng có lưu kho) ──
  const regionOf = new Map(orders.map((o) => [String(o.order_id), String(o.region)]));
  const weeklySold = new Map<string, number>(); // week|wh|sku
  for (const l of lines) {
    const o = String(l.order_id);
    const key = `${weekStart(String(l.order_date))}|${WAREHOUSE_BY_REGION[regionOf.get(o)!]}|${l.sku}`;
    weeklySold.set(key, (weeklySold.get(key) ?? 0) + Number(l.quantity));
  }
  const inventory: Row[] = [];
  const weeks = [...new Set(days(RANGE.start, RANGE.end).map(weekStart))];
  for (const wh of ["WH-HCM", "WH-HN", "WH-DN"]) {
    for (const p of products.filter((x) => x.stocked)) {
      const avg = weeks.reduce((s, w) => s + (weeklySold.get(`${w}|${wh}|${p.sku}`) ?? 0), 0) / weeks.length;
      const reorderPoint = Math.ceil(avg * 2.5) + 2;
      const maxStock = Math.ceil(avg * 7) + 5;
      let onHand = Math.round(maxStock * rng.between(0.6, 1));
      let pending = 0;
      for (const w of weeks) {
        const received = pending;
        onHand += received;
        pending = 0;
        const sold = weeklySold.get(`${w}|${wh}|${p.sku}`) ?? 0;
        const backorder = Math.max(0, sold - onHand);
        onHand = Math.max(0, onHand - sold);
        if (onHand <= reorderPoint && (p.status === "active")) pending = maxStock - onHand; // về vào tuần sau
        inventory.push({
          snapshot_date: w,
          warehouse_id: wh,
          sku: p.sku,
          on_hand_units: onHand,
          units_sold_week: sold,
          units_received_week: received,
          backorder_units: backorder,
          reorder_point: reorderPoint,
        });
      }
    }
  }

  // ── Hồ sơ liên hệ khách hàng (PII đầy đủ, tầng raw) ──
  const customersCurated = legacy.tables["commerce.customers_curated"];
  const contacts: Row[] = customersCurated.map((c) => {
    const meta = custById.get(String(c.customer_id))!;
    const person = personName(rng);
    const birthYear = rng.int(1968, 2001);
    const dob = `${birthYear}-${pad(rng.int(1, 12), 2)}-${pad(rng.int(1, 28), 2)}`;
    const centuryGender = (birthYear >= 2000 ? 2 : 0) + (person.gender === "F" ? 1 : 0);
    const province = rng.pick(PROVINCES_BY_REGION[meta.region]);
    const given = ascii(person.name.split(" ").at(-1)!).toLowerCase();
    return {
      customer_id: c.customer_id,
      company_name: companyName(rng, meta.segment, String(c.industry)),
      tax_id: `0399${pad(rng.int(0, 999999), 6)}`,
      contact_full_name: person.name,
      contact_gender: person.gender,
      contact_dob: dob,
      contact_national_id: `000${centuryGender}${String(birthYear).slice(2)}${pad(rng.int(0, 999999), 6)}`,
      contact_phone: c.phone_number,
      contact_email: meta.email,
      contact_personal_email: rng.chance(0.35) ? `${given}.${pad(rng.int(1, 9999), 4)}@example.com` : null,
      billing_address: streetAddress(rng),
      province,
      region: meta.region,
      signup_date: signup.get(String(c.customer_id))!,
      erased_at: null,
    };
  });

  // ── Luồng sự kiện đơn hàng (CDC) theo envelope chuẩn của DXA Lakehouse ──
  const events: Row[] = [];
  let eseq = 0;
  const pushEvent = (o: Row, type: string, date: string, minute: number, status: string) => {
    const occurred = vnTimestamp(date, minute);
    events.push({
      tenant_id: ORG,
      event_id: `EV${pad(++eseq, 8)}`,
      event_type: type,
      occurred_at: occurred,
      ingested_at: new Date(Date.parse(occurred) + rng.int(1, 90) * 1000).toISOString().replace(".000Z", "Z"),
      client_ip: o.channel === "E-Commerce" ? docIp(rng) : null,
      user_agent: o.channel === "E-Commerce" || o.channel === "Retail POS" ? rng.one(USER_AGENTS) : null,
      country: "VN",
      order_id: o.order_id,
      payload: JSON.stringify({ order_id: o.order_id, status, channel: o.channel, net_revenue_vnd: o.net_revenue_vnd }),
    });
  };
  for (const o of orders) {
    const d = String(o.order_date);
    const m0 = rng.int(7 * 60, 22 * 60);
    pushEvent(o, "order.created", d, m0, "created");
    if (o.order_status === "cancelled") {
      pushEvent(o, "order.cancelled", d, m0 + rng.int(5, 600), "cancelled");
      continue;
    }
    pushEvent(o, "order.paid", d, m0 + rng.int(1, 30), "paid");
    const shipDays = rng.int(0, 2);
    pushEvent(o, "order.shipped", addDays(d, shipDays), rng.int(8 * 60, 18 * 60), "shipped");
    const delivered = addDays(d, shipDays + rng.int(1, o.region === "Miền Trung" ? 5 : 3));
    if (dayDiff(RANGE.end, delivered) >= 0) pushEvent(o, "order.delivered", delivered, rng.int(8 * 60, 20 * 60), "delivered");
    if (o.order_status === "refunded") {
      const r = addDays(delivered, rng.int(2, 15));
      if (dayDiff(RANGE.end, r) >= 0) pushEvent(o, "order.refunded", r, rng.int(9 * 60, 17 * 60), "refunded");
    }
  }
  events.sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));

  return {
    tables: {
      "commerce.products_curated": productRows,
      "commerce.order_lines_published": lines,
      "commerce.payments_curated": payments.map(({ __fraud, ...r }) => r),
      "commerce.returns_curated": returns,
      "commerce.inventory_weekly_curated": inventory,
      "commerce.customer_contacts_raw": contacts,
      "commerce.order_events_raw": events,
    },
    ctx: { products, orders, lines, payments, signup },
  };
}
