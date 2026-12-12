// Từ điển cho các bảng mới. Toàn bộ là giả lập:
// - Thương hiệu "Acme" là tên giữ chỗ, không gắn với doanh nghiệp thật.
// - Số CCCD bắt đầu bằng mã tỉnh "000" — mã không cấp cho tỉnh nào, nên không thể trùng số thật.
// - Email dùng tên miền dành riêng example.com (RFC 2606); địa chỉ IP thuộc dải dành cho tài liệu (RFC 5737).
// - Đơn vị hành chính theo mô hình 2 cấp (tỉnh/thành → phường/xã) sau sắp xếp năm 2025.

import type { Rng } from "./rng.ts";

export interface Product {
  sku: string;
  name: string;
  category: string;
  brand: string;
  list_price_vnd: number;
  unit_cost_vnd: number;
  uom: string;
  stocked: boolean;
  launched_date: string;
  status: string;
  /** Độ phổ biến tương đối (trọng số khi chọn SKU). */
  popularity: number;
}

interface CategorySpec {
  code: string;
  name: string;
  uom: string;
  stocked: boolean;
  margin: number;
  /** Ưu tiên theo kênh bán. */
  channel: Record<string, number>;
  /** Số lượng điển hình mỗi dòng (trung vị). */
  qty: number;
  items: [string, number][]; // tên, giá niêm yết
}

export const CATEGORIES: CategorySpec[] = [
  {
    code: "SAAS",
    name: "Phần mềm SaaS",
    uom: "giấy phép/năm",
    stocked: false,
    margin: 0.78,
    channel: { "B2B Direct": 3, Partner: 2.5, "E-Commerce": 1, "Retail POS": 0.2 },
    qty: 3,
    items: [
      ["Acme POS Cloud — gói Cơ bản", 1_800_000],
      ["Acme POS Cloud — gói Chuỗi", 6_500_000],
      ["Acme Kho — quản lý tồn kho", 4_200_000],
      ["Acme CRM — bán hàng B2B", 5_400_000],
      ["Acme HR — chấm công & lương", 3_600_000],
      ["Acme Hoá đơn điện tử — 1.000 số", 950_000],
      ["Acme Analytics Add-on", 7_800_000],
      ["Acme Agent — trợ lý CSKH", 9_600_000],
    ],
  },
  {
    code: "POS",
    name: "Máy POS & phần cứng bán lẻ",
    uom: "chiếc",
    stocked: true,
    margin: 0.24,
    channel: { "B2B Direct": 1, Partner: 1.5, "E-Commerce": 2, "Retail POS": 3 },
    qty: 1.5,
    items: [
      ["Máy POS cảm ứng 15.6 inch", 12_900_000],
      ["Máy POS cầm tay Android", 5_490_000],
      ["Máy in hoá đơn nhiệt 80mm", 1_850_000],
      ["Máy quét mã vạch không dây", 1_290_000],
      ["Ngăn kéo đựng tiền", 990_000],
      ["Màn hình hiển thị khách hàng", 2_450_000],
      ["Cân điện tử in tem", 7_900_000],
    ],
  },
  {
    code: "NET",
    name: "Thiết bị mạng",
    uom: "chiếc",
    stocked: true,
    margin: 0.2,
    channel: { "B2B Direct": 2, Partner: 2.5, "E-Commerce": 1.2, "Retail POS": 0.6 },
    qty: 2,
    items: [
      ["Router doanh nghiệp dual-WAN", 4_800_000],
      ["Switch 24 cổng PoE", 9_200_000],
      ["Switch 8 cổng", 1_150_000],
      ["Access point Wi-Fi 7 trần", 3_900_000],
      ["Tường lửa UTM SME", 16_500_000],
      ["Bộ lưu điện UPS 1500VA", 3_200_000],
    ],
  },
  {
    code: "OFF",
    name: "Thiết bị văn phòng",
    uom: "chiếc",
    stocked: true,
    margin: 0.22,
    channel: { "B2B Direct": 1.5, Partner: 1, "E-Commerce": 3, "Retail POS": 1.5 },
    qty: 2.5,
    items: [
      ["Màn hình 27 inch QHD", 5_600_000],
      ["Webcam họp trực tuyến 4K", 2_350_000],
      ["Tai nghe chống ồn có mic", 1_650_000],
      ["Bàn phím + chuột không dây", 690_000],
      ["Loa hội nghị đa hướng", 3_450_000],
      ["Máy chiếu văn phòng", 11_900_000],
      ["Ổ cứng SSD di động 1TB", 1_990_000],
    ],
  },
  {
    code: "SUP",
    name: "Vật tư tiêu hao",
    uom: "hộp",
    stocked: true,
    margin: 0.35,
    channel: { "B2B Direct": 0.8, Partner: 1, "E-Commerce": 2.5, "Retail POS": 3.5 },
    qty: 12,
    items: [
      ["Giấy in nhiệt K80 (hộp 50 cuộn)", 420_000],
      ["Giấy in nhiệt K57 (hộp 100 cuộn)", 380_000],
      ["Tem nhãn mã vạch 40x30 (hộp 10 cuộn)", 260_000],
      ["Mực in ruy-băng wax", 145_000],
      ["Pin sạc máy POS cầm tay", 320_000],
    ],
  },
  {
    code: "SVC",
    name: "Dịch vụ triển khai",
    uom: "gói",
    stocked: false,
    margin: 0.55,
    channel: { "B2B Direct": 3.5, Partner: 2, "E-Commerce": 0.1, "Retail POS": 0.1 },
    qty: 1,
    items: [
      ["Gói triển khai POS chuỗi (≤10 điểm)", 18_000_000],
      ["Gói tích hợp ERP/kế toán", 32_000_000],
      ["Đào tạo người dùng tại chỗ (1 ngày)", 6_500_000],
      ["Hỗ trợ kỹ thuật ưu tiên 12 tháng", 14_400_000],
      ["Khảo sát & thiết kế mạng văn phòng", 9_000_000],
    ],
  },
];

export const CATEGORY_BY_NAME = new Map(CATEGORIES.map((c) => [c.name, c]));

export function buildProducts(rng: Rng): Product[] {
  const out: Product[] = [];
  for (const c of CATEGORIES) {
    c.items.forEach(([name, price], i) => {
      const launched = i === c.items.length - 1 && c.code !== "SVC" ? "2026-04-15" : `2024-${String(1 + ((i * 3) % 12)).padStart(2, "0")}-01`;
      out.push({
        sku: `${c.code}-${String(i + 1).padStart(3, "0")}`,
        name,
        category: c.name,
        brand: c.code === "SAAS" || c.code === "SVC" ? "Acme" : rng.pick([["Acme", 3], ["Acme Pro", 2], ["Acme Lite", 1]]),
        list_price_vnd: price,
        unit_cost_vnd: Math.round((price * (1 - c.margin) * rng.between(0.92, 1.08)) / 1000) * 1000,
        uom: c.uom,
        stocked: c.stocked,
        launched_date: launched,
        status: c.code === "OFF" && i === 3 ? "discontinued" : "active",
        popularity: rng.lognormal(1, 0.6),
      });
    });
  }
  return out;
}

// ── Người & doanh nghiệp ─────────────────────────────────────────────────────

export const SURNAMES: [string, number][] = [
  ["Nguyễn", 38], ["Trần", 11], ["Lê", 9.5], ["Phạm", 7], ["Hoàng", 3], ["Huỳnh", 2.5], ["Phan", 4.5], ["Vũ", 2.5],
  ["Võ", 2.5], ["Đặng", 2.1], ["Bùi", 2], ["Đỗ", 1.4], ["Hồ", 1.3], ["Ngô", 1.3], ["Dương", 1], ["Lý", 0.5],
];
const MIDDLE_M = ["Văn", "Đức", "Minh", "Quang", "Hữu", "Thành", "Công", "Tuấn", "Gia"];
const MIDDLE_F = ["Thị", "Ngọc", "Thu", "Thanh", "Hồng", "Mai", "Phương", "Bảo", "Khánh"];
const GIVEN_M = ["Anh", "Bình", "Cường", "Dũng", "Hải", "Hiếu", "Hoàng", "Huy", "Khang", "Khoa", "Long", "Nam", "Phúc", "Quân", "Sơn", "Thắng", "Trung", "Tùng", "Việt", "Vinh"];
const GIVEN_F = ["An", "Chi", "Dung", "Giang", "Hà", "Hạnh", "Hoa", "Hương", "Lan", "Linh", "Ly", "My", "Ngân", "Nhung", "Oanh", "Quyên", "Thảo", "Trang", "Uyên", "Vy"];

export function personName(rng: Rng): { name: string; gender: "M" | "F" } {
  const gender = rng.chance(0.52) ? "M" : "F";
  const sur = rng.pick(SURNAMES);
  const mid = rng.one(gender === "M" ? MIDDLE_M : MIDDLE_F);
  const given = rng.one(gender === "M" ? GIVEN_M : GIVEN_F);
  return { name: `${sur} ${mid} ${given}`, gender };
}

/** Bỏ dấu tiếng Việt (để tạo email/ID). */
export const ascii = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");

const COMPANY_WORDS = ["Phát Đạt", "Minh Long", "Hưng Thịnh", "An Khang", "Tân Tiến", "Đại Việt", "Sao Việt", "Hoà Bình", "Thiên Phú", "Nam Phong", "Bắc Hà", "Trường Sơn", "Kim Ngân", "Phú Gia", "Thành Công", "Việt Tín", "Hải Âu", "Lạc Hồng", "Mekong", "Đông Á"];
const COMPANY_FORM: Record<string, [string, number][]> = {
  Enterprise: [["Công ty Cổ phần", 7], ["Tập đoàn", 2], ["Công ty TNHH", 1]],
  "Mid-Market": [["Công ty Cổ phần", 4], ["Công ty TNHH", 6]],
  SME: [["Công ty TNHH", 7], ["Hộ kinh doanh", 3]],
};
const INDUSTRY_WORD: Record<string, string> = {
  "Bán lẻ": "Thương mại", "Sản xuất": "Sản xuất", "Tài chính": "Đầu tư", Logistics: "Vận tải",
  "F&B": "Thực phẩm", "Giáo dục": "Giáo dục", "Y tế": "Dược phẩm", "Công nghệ": "Công nghệ",
};

export function companyName(rng: Rng, segment: string, industry: string): string {
  return `${rng.pick(COMPANY_FORM[segment] ?? COMPANY_FORM.SME)} ${INDUSTRY_WORD[industry] ?? "Thương mại"} ${rng.one(COMPANY_WORDS)}`;
}

export const PROVINCES_BY_REGION: Record<string, [string, number][]> = {
  "Miền Nam": [["TP. Hồ Chí Minh", 60], ["Đồng Nai", 12], ["Cần Thơ", 10], ["Lâm Đồng", 6], ["Tây Ninh", 6], ["Vĩnh Long", 6]],
  "Miền Bắc": [["Hà Nội", 62], ["Hải Phòng", 12], ["Bắc Ninh", 10], ["Quảng Ninh", 8], ["Thái Nguyên", 8]],
  "Miền Trung": [["Đà Nẵng", 45], ["Huế", 15], ["Khánh Hòa", 15], ["Nghệ An", 15], ["Quảng Ngãi", 10]],
};
const STREETS = ["Lê Lợi", "Trần Hưng Đạo", "Nguyễn Huệ", "Hai Bà Trưng", "Lý Thường Kiệt", "Phan Chu Trinh", "Điện Biên Phủ", "Nguyễn Trãi", "Lê Duẩn", "Quang Trung", "Hoàng Văn Thụ", "Cách Mạng Tháng Tám"];

export function streetAddress(rng: Rng): string {
  return `Số ${rng.int(1, 420)} ${rng.one(STREETS)}`;
}

export const WAREHOUSE_BY_REGION: Record<string, string> = { "Miền Nam": "WH-HCM", "Miền Bắc": "WH-HN", "Miền Trung": "WH-DN" };

/** IP thuộc dải dành cho tài liệu (RFC 5737) — không trỏ tới máy thật. */
export function docIp(rng: Rng): string {
  return `${rng.one(["192.0.2", "198.51.100", "203.0.113"])}.${rng.int(1, 254)}`;
}
