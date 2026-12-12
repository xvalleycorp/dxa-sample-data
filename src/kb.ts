// Tài liệu KnowledgeBase của acme-vn (Markdown + frontmatter) — gắn với SKU, nhóm ticket và chiến dịch
// để demo RAG có trích dẫn, liên kết tài liệu ↔ dữ liệu, và phân loại tài liệu PUBLIC/INTERNAL.
// Nội dung là chính sách GIẢ LẬP của công ty giả lập, không phải quy định pháp luật.

import { CAMPAIGN_WINDOWS } from "./calendar.ts";
import { CATEGORIES, type Product } from "./dicts.ts";
import { RESOLUTIONS } from "./domains/legacy.ts";
import { DSAR_SLA_DAYS } from "./domains/privacy.ts";

export interface KbDoc {
  id: string;
  path: string;
  title: string;
  classification: "PUBLIC" | "INTERNAL";
  related_skus: string[];
  related_ticket_categories: string[];
  markdown: string;
}

const vnd = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;

function doc(d: Omit<KbDoc, "markdown" | "path">, body: string): KbDoc {
  const fm = [
    "---",
    `id: ${d.id}`,
    `title: "${d.title}"`,
    `org: acme-vn`,
    `classification: ${d.classification}`,
    `related_skus: [${d.related_skus.join(", ")}]`,
    `related_ticket_categories: [${d.related_ticket_categories.map((c) => `"${c}"`).join(", ")}]`,
    `fictional: true`,
    "---",
    "",
  ].join("\n");
  return { ...d, path: `${d.id}.md`, markdown: `${fm}# ${d.title}\n\n> Tài liệu giả lập của công ty giả lập acme-vn (bộ dữ liệu mẫu DXA).\n\n${body.trim()}\n` };
}

export function buildKb(products: Product[]): KbDoc[] {
  const docs: KbDoc[] = [];
  for (const c of CATEGORIES) {
    const items = products.filter((p) => p.category === c.name);
    const rows = items.map((p) => `| ${p.sku} | ${p.name} | ${p.brand} | ${vnd(p.list_price_vnd)} | ${p.uom} | ${p.status === "active" ? "Đang bán" : "Ngừng kinh doanh"} |`).join("\n");
    docs.push(doc(
      { id: `kb-catalog-${c.code.toLowerCase()}`, title: `Danh mục ${c.name}`, classification: "PUBLIC", related_skus: items.map((p) => p.sku), related_ticket_categories: c.code === "SAAS" || c.code === "POS" ? ["Kỹ thuật"] : [] },
      `## Sản phẩm\n\n| SKU | Tên | Thương hiệu | Giá niêm yết | Đơn vị | Trạng thái |\n|---|---|---|---|---|---|\n${rows}\n\n## Ghi chú\n\n- Giá niêm yết chưa gồm chiết khấu theo kênh và chương trình khuyến mãi.\n- ${c.stocked ? "Hàng có sẵn tại ba kho WH-HCM, WH-HN, WH-DN; giao 1–3 ngày (Miền Trung đến 5 ngày)." : "Không quản lý tồn kho; kích hoạt hoặc triển khai theo lịch hẹn."}`,
    ));
  }
  docs.push(doc(
    { id: "kb-return-policy", title: "Chính sách đổi trả", classification: "PUBLIC", related_skus: products.filter((p) => p.stocked).map((p) => p.sku), related_ticket_categories: ["Giao vận"] },
    `## Điều kiện\n\n- Yêu cầu đổi trả trong 14 ngày kể từ ngày nhận hàng.\n- Lý do chấp nhận: hàng lỗi kỹ thuật, giao sai sản phẩm, không đúng mô tả, giao trễ; đổi ý áp dụng cho hàng còn nguyên hộp.\n- Phần mềm SaaS và dịch vụ triển khai không áp dụng đổi trả sau khi kích hoạt.\n\n## Hoàn tiền\n\n- Hoàn về phương thức thanh toán ban đầu trong 3–25 ngày.\n- Đơn công nợ: cấn trừ vào kỳ công nợ kế tiếp.`,
  ));
  docs.push(doc(
    { id: "kb-shipping-policy", title: "Chính sách giao hàng", classification: "PUBLIC", related_skus: [], related_ticket_categories: ["Giao vận"] },
    `## Thời gian giao\n\n| Khu vực | Kho xuất | Thời gian |\n|---|---|---|\n| Miền Nam | WH-HCM | 1–3 ngày |\n| Miền Bắc | WH-HN | 1–3 ngày |\n| Miền Trung | WH-DN | 1–5 ngày |\n\n## Mùa cao điểm\n\nTrong các đợt ${CAMPAIGN_WINDOWS.filter((c) => c.kind === "mega_sale").map((c) => c.name).join(", ")} và trước Tết, thời gian giao có thể kéo dài thêm 1–2 ngày.`,
  ));
  docs.push(doc(
    { id: "kb-payment-faq", title: "Câu hỏi thường gặp về thanh toán", classification: "PUBLIC", related_skus: [], related_ticket_categories: ["Thanh toán"] },
    `## Phương thức\n\n- Online: ví điện tử, thẻ, chuyển khoản, COD.\n- Cửa hàng: tiền mặt, thẻ, QR chuyển khoản.\n- Khách doanh nghiệp: chuyển khoản hoặc công nợ 30 ngày.\n\n## Hỏi đáp\n\n**Đã chuyển khoản nhưng đơn báo chưa thanh toán?** Hệ thống đối soát trong 15 phút; quá thời gian này, gửi mã đơn để CSKH kiểm tra.\n\n**Bị trừ tiền hai lần?** Giao dịch trùng được hoàn tự động; nếu chưa nhận, CSKH lập yêu cầu hoàn tiền.\n\n**Xuất lại hoá đơn điện tử?** Gửi mã đơn và thông tin doanh nghiệp đúng; hoá đơn thay thế được phát hành trong 1 ngày làm việc.`,
  ));
  for (const [cat, items] of Object.entries(RESOLUTIONS)) {
    const id = cat === "Kỹ thuật" ? "kb-playbook-ky-thuat" : cat === "Tài khoản" ? "kb-playbook-tai-khoan" : cat === "Giao vận" ? "kb-playbook-giao-van" : "kb-playbook-thanh-toan";
    docs.push(doc(
      { id, title: `Quy trình xử lý ticket nhóm ${cat}`, classification: "INTERNAL", related_skus: cat === "Kỹ thuật" ? products.filter((p) => p.category === "Phần mềm SaaS" || p.category === "Máy POS & phần cứng bán lẻ").map((p) => p.sku) : [], related_ticket_categories: [cat] },
      `## Các tình huống xử lý\n\n${items.map((r, i) => `${i + 1}. **${r}** — xác minh khách, kiểm tra lịch sử đơn/ticket liên quan, xử lý, ghi tóm tắt (không ghi PII) vào trường resolution_summary.`).join("\n")}\n\n## Cam kết phản hồi đầu tiên\n\n| Kênh | Mục tiêu |\n|---|---|\n| Web Chat | 7 phút |\n| Zalo OA | 8 phút |\n| Hotline | 12 phút |\n| Email | 24 phút |`,
    ));
  }
  docs.push(doc(
    { id: "kb-privacy-handling", title: "Quy trình nội bộ xử lý yêu cầu về dữ liệu cá nhân", classification: "INTERNAL", related_skus: [], related_ticket_categories: ["Tài khoản"] },
    `## Phạm vi\n\nYêu cầu truy cập, chỉnh sửa, xoá, rút đồng ý, hạn chế xử lý từ người liên hệ của khách hàng.\n\n## Quy trình\n\n1. Xác minh danh tính người yêu cầu.\n2. Ghi nhận vào sổ yêu cầu (privacy.dsar_requests_curated), SLA nội bộ ${DSAR_SLA_DAYS} ngày.\n3. Với yêu cầu xoá: xoá PII ở hồ sơ liên hệ và các bản sao phái sinh, ghi ngày xoá.\n4. Với rút đồng ý: dừng xử lý cho mục đích tương ứng kể từ thời điểm rút.\n\n> SLA nội bộ là mốc giả lập để demo, không phải thời hạn pháp định.`,
  ));
  return docs;
}
