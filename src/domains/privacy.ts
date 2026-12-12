// Miền privacy: lịch sử đồng ý theo mục đích và yêu cầu của chủ thể dữ liệu (truy cập, chỉnh sửa, xoá, rút đồng ý).
//
// Lưu ý: thời hạn xử lý (`due_date`) là SLA nội bộ giả lập của acme-vn để demo theo dõi hạn — KHÔNG phải
// thời hạn pháp định. Bộ dữ liệu không khẳng định nghĩa vụ pháp lý nào.
//
// Cố ý cài sẵn vài "phát hiện" để Governance demo (ghi trong quality-defects.json):
// - Một số yêu cầu xoá đã "hoàn tất" nhưng hồ sơ trong commerce.customer_contacts_raw vẫn còn PII.
// - Khách đã rút đồng ý "analytics_profiling" vẫn có phiên web đăng nhập bị gắn customer_id sau thời điểm rút.

import { RANGE, addDays, days, vnTimestamp } from "../calendar.ts";
import { Rng, subSeed } from "../rng.ts";
import type { Dataset, Row } from "../types.ts";
import type { CommerceContext } from "./commerce.ts";

const pad = (n: number, w: number) => String(n).padStart(w, "0");

export const PURPOSES = ["marketing_email", "marketing_zalo", "analytics_profiling", "partner_sharing"] as const;
const GRANT_RATE: Record<string, number> = { marketing_email: 0.62, marketing_zalo: 0.48, analytics_profiling: 0.71, partner_sharing: 0.18 };
const DSAR_TYPES: [string, number][] = [["access", 40], ["rectification", 22], ["erasure", 20], ["withdraw_consent", 14], ["restriction", 4]];
export const DSAR_SLA_DAYS = 15;

export interface PrivacyResult {
  tables: Dataset;
  /** customer_id → thời điểm rút đồng ý analytics_profiling. */
  profilingWithdrawn: Map<string, string>;
  /** Yêu cầu xoá đã hoàn tất: customer_id → ngày hoàn tất. */
  erased: Map<string, string>;
}

export function generatePrivacy(seed: number, scale: number, commerce: CommerceContext): PrivacyResult {
  const rng = new Rng(subSeed(seed, "privacy"));
  const consent: Row[] = [];
  const profilingWithdrawn = new Map<string, string>();
  let cseq = 0;
  const v2 = "2026-07-01"; // phiên bản chính sách mới → thu thập lại đồng ý
  for (const [cust, signup] of commerce.signup) {
    for (const purpose of PURPOSES) {
      const start = signup < RANGE.start ? RANGE.start : signup;
      if (!rng.chance(GRANT_RATE[purpose])) {
        consent.push({ consent_event_id: `CS${pad(++cseq, 7)}`, customer_id: cust, purpose, action: "deny", captured_at: vnTimestamp(start, rng.int(480, 1200)), channel: rng.pick([["web_form", 5], ["contract", 3], ["zalo", 2]]), policy_version: start >= v2 ? "v2" : "v1" });
        continue;
      }
      consent.push({ consent_event_id: `CS${pad(++cseq, 7)}`, customer_id: cust, purpose, action: "grant", captured_at: vnTimestamp(start, rng.int(480, 1200)), channel: rng.pick([["web_form", 5], ["contract", 3], ["zalo", 2]]), policy_version: start >= v2 ? "v2" : "v1" });
      if (start < v2 && rng.chance(0.55)) {
        const re = addDays(v2, rng.int(0, 60));
        consent.push({ consent_event_id: `CS${pad(++cseq, 7)}`, customer_id: cust, purpose, action: "grant", captured_at: vnTimestamp(re, rng.int(480, 1200)), channel: "web_form", policy_version: "v2" });
      }
      if (rng.chance(0.06)) {
        const span = days(start, RANGE.end);
        const w = span[rng.int(Math.floor(span.length / 3), span.length - 1)];
        const at = vnTimestamp(w, rng.int(480, 1200));
        consent.push({ consent_event_id: `CS${pad(++cseq, 7)}`, customer_id: cust, purpose, action: "withdraw", captured_at: at, channel: rng.pick([["web_form", 4], ["hotline", 3], ["email", 3]]), policy_version: w >= v2 ? "v2" : "v1" });
        if (purpose === "analytics_profiling") profilingWithdrawn.set(cust, at);
      }
    }
  }
  consent.sort((a, b) => String(a.captured_at).localeCompare(String(b.captured_at)));

  // Yêu cầu của chủ thể dữ liệu
  const dsar: Row[] = [];
  const erased = new Map<string, string>();
  const customers = [...commerce.signup.keys()];
  const n = Math.round(48 * scale);
  for (let i = 1; i <= n; i++) {
    const cust = rng.one(customers);
    const type = rng.pick(DSAR_TYPES);
    const received = rng.one(days(RANGE.start, addDays(RANGE.end, -3)));
    const due = addDays(received, DSAR_SLA_DAYS);
    const late = rng.chance(0.12);
    const doneDay = addDays(received, late ? DSAR_SLA_DAYS + rng.int(1, 12) : rng.int(1, DSAR_SLA_DAYS));
    const open = doneDay > RANGE.end;
    const status = open ? (due < RANGE.end ? "overdue" : "in_progress") : rng.chance(0.08) ? "rejected" : "completed";
    if (type === "erasure" && status === "completed") erased.set(cust, doneDay);
    dsar.push({
      request_id: `YC${pad(i, 5)}`,
      customer_id: cust,
      request_type: type,
      received_date: received,
      due_date: due,
      completed_date: open ? null : doneDay,
      status,
      channel: rng.pick([["email", 5], ["web_form", 3], ["hotline", 2]]),
      identity_verified: status !== "rejected",
    });
  }
  return { tables: { "privacy.consent_events_curated": consent, "privacy.dsar_requests_curated": dsar }, profilingWithdrawn, erased };
}
