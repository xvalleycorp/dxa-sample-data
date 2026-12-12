// Lịch & mùa vụ của acme-vn (giữ nguyên dxa-analytics để 5 bảng gốc khớp).

export const RANGE = { start: "2025-12-01", end: "2026-11-30" };
export const TET = "2026-02-17";

export function days(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  for (; d <= e; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

export const dayDiff = (a: string, b: string) =>
  (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Giờ địa phương (UTC+7) → ISO UTC. `minutes` tính từ 00:00 ngày `date` giờ Việt Nam. */
export function vnTimestamp(date: string, minutes: number): string {
  const ms = Date.parse(`${date}T00:00:00+07:00`) + Math.round(minutes * 60_000);
  return new Date(ms).toISOString().replace(".000Z", "Z");
}

export const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Thứ Hai đầu tuần chứa `date`. */
export function weekStart(date: string): string {
  const d = dow(date);
  return addDays(date, d === 0 ? -6 : 1 - d);
}

/** Hệ số nhu cầu theo ngày: tăng trưởng + Tết + đợt khuyến mãi + cuối tuần. */
export function demand(date: string): { factor: number; promo: number } {
  const t = dayDiff(date, RANGE.start) / 365;
  let factor = 1 + 0.4 * t; // tăng trưởng ~40%/năm
  const toTet = dayDiff(TET, date);
  if (toTet > 0 && toTet <= 25) factor *= 1.8; // mua sắm trước Tết
  else if (toTet <= 0 && toTet > -7) factor *= 0.3; // nghỉ Tết
  else if (toTet <= -7 && toTet > -14) factor *= 0.8;
  const md = date.slice(5);
  let promo = 0;
  if (["11-11", "12-12", "09-09", "10-10"].includes(md)) promo = 1;
  if (date === "2026-11-27" || date === "2026-11-28") promo = 1; // Black Friday
  if (md >= "06-01" && md <= "06-07") promo = 0.5; // giữa năm
  factor *= 1 + 1.6 * promo;
  const w = dow(date);
  factor *= w === 0 ? 0.78 : w === 6 ? 0.9 : 1.05;
  return { factor, promo };
}

/** Các đợt chiến dịch marketing (khớp đỉnh nhu cầu ở `demand`). */
export const CAMPAIGN_WINDOWS: { code: string; name: string; start: string; end: string; kind: string }[] = [
  { code: "CP-1212-25", name: "Sale 12.12", start: "2025-12-08", end: "2025-12-12", kind: "mega_sale" },
  { code: "CP-TET-26", name: "Sắm Tết Bính Ngọ", start: "2026-01-23", end: "2026-02-16", kind: "seasonal" },
  { code: "CP-B2B-Q1", name: "Chuyển đổi số SME Q1", start: "2026-03-02", end: "2026-03-31", kind: "b2b_nurture" },
  { code: "CP-MID-26", name: "Sale giữa năm", start: "2026-06-01", end: "2026-06-07", kind: "mega_sale" },
  { code: "CP-B2B-Q3", name: "Hội thảo AI Agent Doanh nghiệp", start: "2026-08-03", end: "2026-08-28", kind: "b2b_nurture" },
  { code: "CP-0909-26", name: "Sale 9.9", start: "2026-09-05", end: "2026-09-09", kind: "mega_sale" },
  { code: "CP-1010-26", name: "Sale 10.10", start: "2026-10-06", end: "2026-10-10", kind: "mega_sale" },
  { code: "CP-1111-26", name: "Sale 11.11", start: "2026-11-06", end: "2026-11-11", kind: "mega_sale" },
  { code: "CP-BF-26", name: "Black Friday", start: "2026-11-23", end: "2026-11-28", kind: "mega_sale" },
];
