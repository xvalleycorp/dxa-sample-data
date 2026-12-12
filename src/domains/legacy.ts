// Năm bảng gốc của acme-vn — chuyển nguyên từ dxa-analytics/src/demo/generator.ts (cùng tác giả, Apache-2.0).
// Ở scale = 1 kết quả khớp từng dòng với bộ demo trong Analytics (test/legacy-parity.test.ts ghim số liệu),
// nên số liệu demo của Analytics và dữ liệu thật trên Lakehouse là một.
// KHÔNG đổi thứ tự gọi rng trong file này: mọi thay đổi làm lệch toàn bộ bảng phía sau.

import { RANGE as DEMO_RANGE, dayDiff, days, demand } from "../calendar.ts";
import { Rng } from "../rng.ts";
import type { Dataset, Row } from "../types.ts";

// ── Từ điển ───────────────────────────────────────────────────────────────────

export const REGIONS: [string, number][] = [
  ["Miền Nam", 46],
  ["Miền Bắc", 37],
  ["Miền Trung", 17],
];
export const SEGMENTS: [string, number][] = [
  ["Enterprise", 8],
  ["Mid-Market", 27],
  ["SME", 65],
];
export const INDUSTRIES: [string, number][] = [
  ["Bán lẻ", 22],
  ["Sản xuất", 18],
  ["Tài chính", 9],
  ["Logistics", 11],
  ["F&B", 14],
  ["Giáo dục", 8],
  ["Y tế", 7],
  ["Công nghệ", 11],
];
const CHANNEL_BY_SEGMENT: Record<string, [string, number][]> = {
  Enterprise: [
    ["B2B Direct", 70],
    ["Partner", 20],
    ["E-Commerce", 10],
  ],
  "Mid-Market": [
    ["B2B Direct", 35],
    ["E-Commerce", 30],
    ["Retail POS", 20],
    ["Partner", 15],
  ],
  SME: [
    ["E-Commerce", 45],
    ["Retail POS", 40],
    ["Partner", 10],
    ["B2B Direct", 5],
  ],
};
const BASKET_MEDIAN: Record<string, number> = { Enterprise: 14_000_000, "Mid-Market": 3_600_000, SME: 1_150_000 };
const CHANNEL_MULT: Record<string, number> = { "B2B Direct": 1.35, Partner: 1.05, "E-Commerce": 0.8, "Retail POS": 0.7 };
const BASE_DISCOUNT: Record<string, number> = { "B2B Direct": 0.05, Partner: 0.07, "E-Commerce": 0.1, "Retail POS": 0.03 };
const COGS_RATE: Record<string, number> = { "B2B Direct": 0.56, Partner: 0.6, "E-Commerce": 0.6, "Retail POS": 0.63 };
const WAREHOUSE_RATE: Record<string, [number, number]> = {
  "B2B Direct": [0.012, 0.022],
  Partner: [0.018, 0.03],
  "E-Commerce": [0.04, 0.065],
  "Retail POS": [0.02, 0.035],
};

export const TICKET_CHANNELS: [string, number][] = [
  ["Web Chat", 35],
  ["Zalo OA", 32],
  ["Hotline", 17],
  ["Email", 16],
];
export const TICKET_CATEGORIES: [string, number][] = [
  ["Thanh toán", 26],
  ["Kỹ thuật", 30],
  ["Giao vận", 26],
  ["Tài khoản", 18],
];
const RESPONSE_MEDIAN: Record<string, number> = { "Web Chat": 2.6, "Zalo OA": 3.8, Hotline: 5.2, Email: 10.5 };
const SLA_MIN: Record<string, number> = { "Web Chat": 7, "Zalo OA": 8, Hotline: 12, Email: 24 };
export const RESOLUTIONS: Record<string, string[]> = {
  "Thanh toán": ["Hoàn tiền giao dịch trùng", "Xác nhận thanh toán chuyển khoản", "Cập nhật hoá đơn điện tử", "Hướng dẫn trả góp"],
  "Kỹ thuật": ["Đặt lại cấu hình tích hợp", "Sửa lỗi đồng bộ đơn hàng", "Hướng dẫn kết nối API", "Cập nhật phiên bản ứng dụng"],
  "Giao vận": ["Điều phối lại đơn giao trễ", "Cập nhật địa chỉ nhận hàng", "Xử lý đổi trả hàng lỗi", "Theo dõi vận đơn"],
  "Tài khoản": ["Mở khoá tài khoản", "Đổi người quản trị", "Xác minh danh tính doanh nghiệp", "Phân quyền người dùng"],
};

const TOPICS: [string, number, number][] = [
  // chủ đề, trọng số lượt xem, tỷ lệ lead gốc
  ["AI Agent Doanh nghiệp", 1.12, 0.033],
  ["Lakehouse & Data Mesh", 1.0, 0.038],
  ["Bảo mật & PDPL", 0.7, 0.025],
  ["Chuyển đổi số SME", 0.62, 0.018],
];
const SOURCES: [string, number, number][] = [
  ["Organic Search", 1.0, 1.0],
  ["LinkedIn", 0.5, 1.25],
  ["Newsletter", 0.32, 0.75],
  ["Direct", 0.27, 0.3],
];

// ── Sinh bảng ─────────────────────────────────────────────────────────────────

const pad = (n: number, w: number) => String(n).padStart(w, "0");
const roundK = (v: number) => Math.round(v / 1000) * 1000;

export interface CustomerMeta {
  id: string;
  segment: string;
  region: string;
  email: string;
  weight: number;
}

export interface LegacyResult {
  tables: Dataset;
  customers: CustomerMeta[];
  dailyOrders: Map<string, number>;
}

export function generateLegacy(seed: number, scale = 1): LegacyResult {
  const rng = new Rng(seed);
  const calendar = days(DEMO_RANGE.start, DEMO_RANGE.end);

  // Khách hàng
  const customers: Row[] = [];
  const custMeta: CustomerMeta[] = [];
  for (let i = 1; i <= 1200 * scale; i++) {
    const id = `KH${pad(i, 5)}`;
    const segment = rng.pick(SEGMENTS);
    const region = rng.pick(REGIONS);
    const churn = Math.min(0.98, Math.max(0.01, rng.between(0.02, 0.5) + (segment === "SME" ? 0.15 : 0) + 0.1 * rng.normal()));
    customers.push({
      customer_id: id,
      segment,
      industry: rng.pick(INDUSTRIES),
      phone_number: `+84 900 ${pad(rng.int(0, 999), 3)} ${pad(i % 1000, 3)}`,
      churn_risk_score: Number(churn.toFixed(3)),
    });
    custMeta.push({
      id,
      segment,
      region,
      email: `kh${pad(i, 5)}@example.com`,
      weight: (segment === "Enterprise" ? 2.4 : segment === "Mid-Market" ? 1.4 : 1) * rng.lognormal(1, 0.5),
    });
  }
  const custCum: number[] = [];
  custMeta.reduce((s, c) => (custCum.push(s + c.weight), s + c.weight), 0);

  // Đơn hàng + sổ giá vốn
  const orders: Row[] = [];
  const ledger: Row[] = [];
  const dailyOrders = new Map<string, number>();
  let seq = 0;
  for (const date of calendar) {
    const { factor, promo } = demand(date);
    const n = rng.poisson(26 * factor * scale);
    dailyOrders.set(date, n);
    for (let k = 0; k < n; k++) {
      const c = rng.pickCum(custMeta, custCum);
      const channel = rng.pick(CHANNEL_BY_SEGMENT[c.segment]);
      const gross = roundK(rng.lognormal(BASKET_MEDIAN[c.segment] * CHANNEL_MULT[channel], 0.42));
      const promoDisc = channel === "E-Commerce" ? 0.14 * promo : channel === "Retail POS" ? 0.06 * promo : 0.03 * promo;
      const discount = roundK(gross * Math.max(0, BASE_DISCOUNT[channel] + promoDisc + 0.02 * rng.normal()));
      const net = gross - discount;
      const statusRoll = rng.u();
      const refundRate = channel === "E-Commerce" ? 0.055 : 0.025;
      const cancelRate = channel === "E-Commerce" ? 0.05 : 0.02;
      const status = statusRoll < refundRate ? "refunded" : statusRoll < refundRate + cancelRate ? "cancelled" : "completed";
      const id = `DH${date.replace(/-/g, "").slice(2)}${pad(++seq, 6)}`;
      orders.push({
        order_id: id,
        order_date: date,
        region: c.region,
        channel,
        customer_id: c.id,
        customer_email: c.email,
        gross_amount_vnd: gross,
        discount_vnd: discount,
        net_revenue_vnd: net,
        cogs_vnd: roundK(gross * (COGS_RATE[channel] + 0.04 * rng.normal())),
        order_status: status,
      });
      if (status === "completed") {
        const [lo, hi] = WAREHOUSE_RATE[channel];
        ledger.push({
          ledger_id: `GV${pad(seq, 7)}`,
          order_id: id,
          warehouse_cost_vnd: roundK(net * rng.between(lo, hi)),
          supplier_tax_id: `0399${pad(rng.int(0, 999999), 6)}`,
        });
      }
    }
  }

  // Ticket hỗ trợ: tải theo lượng đơn vài ngày trước (giao vận dồn sau đợt bán lớn)
  const tickets: Row[] = [];
  let tseq = 0;
  for (let i = 0; i < calendar.length; i++) {
    const date = calendar[i];
    const recent = [0, 1, 2, 3].reduce((s, b) => s + (dailyOrders.get(calendar[Math.max(0, i - b)]) ?? 0), 0) / 4;
    const load = recent / (30 * scale); // 1 = bình thường
    const n = rng.poisson((6 + 15 * load) * scale);
    for (let k = 0; k < n; k++) {
      const channel = rng.pick(TICKET_CHANNELS);
      const category = rng.pick(
        load > 1.5 ? TICKET_CATEGORIES.map(([c, w]) => [c, c === "Giao vận" ? w * 2 : w] as [string, number]) : TICKET_CATEGORIES,
      );
      const resp = Number(rng.lognormal(RESPONSE_MEDIAN[channel] * (0.8 + 0.3 * load), 0.45).toFixed(1));
      const slaMet = resp <= SLA_MIN[channel];
      const csatBase = 4.85 - 0.035 * resp - (category === "Thanh toán" ? 0.25 : 0) - (slaMet ? 0 : 0.45);
      tickets.push({
        ticket_id: `TK${pad(++tseq, 6)}`,
        created_date: date,
        channel,
        category,
        first_response_min: resp,
        sla_met: slaMet,
        csat_score: Math.min(5, Math.max(1, Math.round((csatBase + 0.45 * rng.normal()) * 2) / 2)),
        resolution_summary: rng.pick(RESOLUTIONS[category].map((r) => [r, 1] as [string, number])),
      });
    }
  }

  // Tương tác nội dung: một dòng mỗi ngày × chủ đề × nguồn
  const cms: Row[] = [];
  for (const date of calendar) {
    const t = dayDiff(date, DEMO_RANGE.start) / 365;
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekday = dow === 0 || dow === 6 ? 0.55 : 1.1;
    for (const [topic, tw, conv] of TOPICS) {
      // chủ đề AI tăng nhanh hơn trong năm
      const trend = topic === "AI Agent Doanh nghiệp" ? 1 + 0.9 * t : 1 + 0.35 * t;
      for (const [source, sw, cw] of SOURCES) {
        const views = Math.max(0, Math.round(rng.lognormal(48 * tw * sw * weekday * trend * scale, 0.3)));
        const leads = rng.poisson(views * conv * cw);
        cms.push({
          event_date: date,
          topic,
          source_channel: source,
          page_views: views,
          qualified_leads: Math.min(leads, views),
          article_excerpt: `${topic} — bài viết nổi bật`,
        });
      }
    }
  }

  const tables: Dataset = {
    "commerce.orders_published": orders,
    "commerce.customers_curated": customers,
    "finance.cogs_ledger_curated": ledger,
    "support.tickets_published": tickets,
    "content.cms_engagement_published": cms,
  };
  return { tables, customers: custMeta, dailyOrders };
}
