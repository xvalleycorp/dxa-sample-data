// Miền marketing: chiến dịch và phiên truy cập web (clickstream ở mức phiên) — mỗi đơn E-Commerce có một phiên
// chuyển đổi để demo phân bổ nguồn (attribution), còn lại là phiên không mua.

import { CAMPAIGN_WINDOWS, RANGE, days, demand, vnTimestamp } from "../calendar.ts";
import { docIp } from "../dicts.ts";
import { Rng, subSeed } from "../rng.ts";
import type { Dataset, Row } from "../types.ts";
import type { CommerceContext } from "./commerce.ts";

const pad = (n: number, w: number) => String(n).padStart(w, "0");

const SOURCES: [string, number][] = [
  ["Organic Search", 34], ["Paid Social", 18], ["Zalo Ads", 14], ["Newsletter", 8], ["Direct", 18], ["Affiliate", 8],
];
const DEVICES: [string, number][] = [["mobile", 68], ["desktop", 28], ["tablet", 4]];
const LANDING = ["/", "/san-pham/pos", "/san-pham/saas", "/khuyen-mai", "/blog/ai-agent-doanh-nghiep", "/blog/lakehouse-data-mesh", "/bang-gia"];
const BUDGET: Record<string, number> = { mega_sale: 350_000_000, seasonal: 600_000_000, b2b_nurture: 180_000_000 };

export function generateMarketing(seed: number, scale: number, commerce: CommerceContext): Dataset {
  const rng = new Rng(subSeed(seed, "marketing"));
  const campaigns: Row[] = [
    ...CAMPAIGN_WINDOWS.map((c) => ({
      campaign_id: c.code,
      campaign_name: c.name,
      kind: c.kind,
      start_date: c.start,
      end_date: c.end,
      channels: c.kind === "b2b_nurture" ? "LinkedIn,Newsletter,Webinar" : "Paid Social,Zalo Ads,Affiliate",
      budget_vnd: Math.round((BUDGET[c.kind] * scale * rng.between(0.8, 1.25)) / 1_000_000) * 1_000_000,
      owner: "growth-team",
    })),
    { campaign_id: "AO-SEO", campaign_name: "SEO nội dung (thường xuyên)", kind: "always_on", start_date: RANGE.start, end_date: RANGE.end, channels: "Organic Search", budget_vnd: 240_000_000 * scale, owner: "content-team" },
  ];
  const activeOn = (date: string) => CAMPAIGN_WINDOWS.find((c) => date >= c.start && date <= c.end)?.code ?? null;

  const ecomByDate = new Map<string, Row[]>();
  for (const o of commerce.orders) {
    if (o.channel !== "E-Commerce") continue;
    const d = String(o.order_date);
    if (!ecomByDate.has(d)) ecomByDate.set(d, []);
    ecomByDate.get(d)!.push(o);
  }

  const sessions: Row[] = [];
  let sseq = 0;
  for (const date of days(RANGE.start, RANGE.end)) {
    const { factor, promo } = demand(date);
    const camp = activeOn(date);
    const conv = ecomByDate.get(date) ?? [];
    const browse = rng.poisson(110 * factor * scale);
    const total = conv.length + browse;
    for (let i = 0; i < total; i++) {
      const order = i < conv.length ? conv[i] : null;
      const source = camp && rng.chance(0.25 + 0.3 * promo) ? rng.pick<string>([["Paid Social", 5], ["Zalo Ads", 4], ["Affiliate", 2]]) : rng.pick(SOURCES);
      const paid = source === "Paid Social" || source === "Zalo Ads" || source === "Affiliate";
      const loggedIn = order !== null || rng.chance(0.22);
      const pages = order ? 3 + rng.poisson(5) : 1 + rng.poisson(1.6);
      sessions.push({
        session_id: `SS${pad(++sseq, 8)}`,
        session_start: vnTimestamp(date, rng.int(6 * 60, 23 * 60 + 50)),
        anonymous_id: `anon-${(sseq * 2654435761 >>> 0).toString(36)}`,
        customer_id: order ? order.customer_id : loggedIn ? `KH${pad(rng.int(1, Math.round(1200 * scale)), 5)}` : null,
        source,
        utm_campaign: paid ? camp ?? null : source === "Organic Search" ? "AO-SEO" : null,
        device: rng.pick(DEVICES),
        landing_page: rng.one(LANDING),
        pages_viewed: pages,
        duration_sec: Math.round(rng.lognormal(order ? 420 : 75, 0.7)),
        client_ip: docIp(rng),
        converted_order_id: order ? order.order_id : null,
      });
    }
  }
  return { "marketing.campaigns_curated": campaigns, "marketing.web_sessions_raw": sessions };
}
