// Miền support mở rộng: liên kết ticket ↔ khách/đơn/SKU và hội thoại (văn bản tự do, có lẫn PII như thật —
// để demo phát hiện PII trong văn bản, nạp KnowledgeBase/RAG và tóm tắt bằng AI).

import { dayDiff, vnTimestamp } from "../calendar.ts";
import { Rng, cumulative, subSeed } from "../rng.ts";
import type { Dataset, Row } from "../types.ts";
import type { CommerceContext } from "./commerce.ts";
import type { LegacyResult } from "./legacy.ts";

const pad = (n: number, w: number) => String(n).padStart(w, "0");

const OPENERS: Record<string, string[]> = {
  "Thanh toán": [
    "Em chuyển khoản cho đơn {order} rồi mà hệ thống vẫn báo chưa thanh toán ạ.",
    "Đơn {order} bị trừ tiền hai lần, nhờ bên mình kiểm tra giúp.",
    "Bên em cần xuất lại hoá đơn điện tử cho đơn {order}, sai mã số thuế.",
  ],
  "Kỹ thuật": [
    "Sau khi cập nhật, {product} không đồng bộ đơn hàng về được nữa.",
    "{product} báo lỗi kết nối API từ sáng nay, bên em không bán được.",
    "Nhờ hướng dẫn kết nối {product} với phần mềm kế toán.",
  ],
  "Giao vận": [
    "Đơn {order} quá hẹn giao 3 ngày mà chưa nhận được hàng.",
    "Bên em nhận thiếu {product} trong đơn {order}.",
    "Cho em đổi địa chỉ nhận hàng của đơn {order}.",
  ],
  "Tài khoản": [
    "Tài khoản quản trị bị khoá sau khi nhập sai mật khẩu.",
    "Công ty đổi người quản trị, cần chuyển quyền sang người mới.",
    "Nhờ xác minh lại thông tin doanh nghiệp để mở tính năng xuất hoá đơn.",
  ],
};
const AGENT_REPLIES = [
  "Dạ em chào anh/chị, em đã ghi nhận và đang kiểm tra ạ.",
  "Anh/chị vui lòng chờ em trong ít phút để đối soát với bộ phận liên quan.",
  "Em đã xử lý xong, anh/chị kiểm tra lại giúp em nhé.",
  "Em gửi kèm hướng dẫn chi tiết trong Trung tâm trợ giúp, mục {kb}.",
];
const KB_BY_CATEGORY: Record<string, string> = {
  "Thanh toán": "kb-payment-faq",
  "Kỹ thuật": "kb-playbook-ky-thuat",
  "Giao vận": "kb-shipping-policy",
  "Tài khoản": "kb-playbook-tai-khoan",
};

export function generateSupport(seed: number, legacy: LegacyResult, commerce: CommerceContext): Dataset {
  const rng = new Rng(subSeed(seed, "support"));
  const tickets = legacy.tables["support.tickets_published"];
  const custs = legacy.customers;
  const cum = cumulative(custs.map((c) => c.weight));
  const ordersByCustomer = new Map<string, Row[]>();
  for (const o of commerce.orders) {
    const id = String(o.customer_id);
    if (!ordersByCustomer.has(id)) ordersByCustomer.set(id, []);
    ordersByCustomer.get(id)!.push(o);
  }
  const linesByOrder = new Map<string, Row[]>();
  for (const l of commerce.lines) {
    const id = String(l.order_id);
    if (!linesByOrder.has(id)) linesByOrder.set(id, []);
    linesByOrder.get(id)!.push(l);
  }
  const productName = new Map(commerce.products.map((p) => [p.sku, p.name]));
  const phoneOf = new Map(legacy.tables["commerce.customers_curated"].map((c) => [String(c.customer_id), String(c.phone_number)]));

  const links: Row[] = [];
  const messages: Row[] = [];
  let mseq = 0;
  for (const t of tickets) {
    const date = String(t.created_date);
    const category = String(t.category);
    // Ưu tiên khách có đơn gần đây (≤ 21 ngày) cho ticket giao vận/thanh toán.
    let cust = rng.pickCum(custs, cum).id;
    let order: Row | null = null;
    if (category === "Giao vận" || category === "Thanh toán") {
      for (let tries = 0; tries < 8 && !order; tries++) {
        const recent = (ordersByCustomer.get(cust) ?? []).filter((o) => {
          const d = dayDiff(date, String(o.order_date));
          return d >= 0 && d <= 21;
        });
        if (recent.length) order = rng.one(recent);
        else cust = rng.pickCum(custs, cum).id;
      }
    }
    const orderLines = order ? linesByOrder.get(String(order.order_id)) ?? [] : [];
    let sku: string | null = orderLines.length ? String(rng.one(orderLines).sku) : null;
    if (!sku && category === "Kỹ thuật") sku = rng.one(commerce.products.filter((p) => p.category === "Phần mềm SaaS" || p.category === "Máy POS & phần cứng bán lẻ")).sku;
    links.push({ ticket_id: t.ticket_id, customer_id: cust, order_id: order?.order_id ?? null, sku });

    // Hội thoại cho ~18% ticket (đủ cho RAG/tóm tắt, không phình dữ liệu).
    if (!rng.chance(0.18)) continue;
    const fill = (s: string) =>
      s.replace("{order}", String(order?.order_id ?? "vừa đặt")).replace("{product}", sku ? productName.get(sku)! : "phần mềm").replace("{kb}", KB_BY_CATEGORY[category]);
    const start = rng.int(8 * 60, 21 * 60);
    const turns = rng.int(2, 6);
    let minute = start;
    for (let i = 0; i < turns; i++) {
      const fromCustomer = i % 2 === 0;
      let body = fromCustomer ? fill(i === 0 ? rng.one(OPENERS[category]) : "Dạ em cảm ơn, để em kiểm tra lại.") : fill(rng.one(AGENT_REPLIES));
      // PII lẫn trong văn bản tự do — như dữ liệu CSKH thật.
      if (fromCustomer && i === 0 && rng.chance(0.07)) body += ` Gọi lại giúp em số ${phoneOf.get(cust)}.`;
      messages.push({
        message_id: `MS${pad(++mseq, 7)}`,
        ticket_id: t.ticket_id,
        seq: i + 1,
        sender: fromCustomer ? "customer" : i === 1 && t.channel === "Web Chat" ? "bot" : "agent",
        sent_at: vnTimestamp(date, minute),
        body,
      });
      minute += fromCustomer ? Math.max(1, Math.round(Number(t.first_response_min))) : rng.int(2, 40);
    }
  }
  return { "support.ticket_links_curated": links, "support.ticket_messages_raw": messages };
}
