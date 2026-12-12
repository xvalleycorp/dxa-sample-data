// Catalog của bộ dữ liệu mẫu — đầu vào cho DXA Governance (nơi quản lý catalog), Lakehouse (đăng ký nguồn,
// hợp đồng cột, che dữ liệu), Analytics (semantic model) và KnowledgeBase/FeatureStore (AI ports).
// Kiểu và nhãn theo dxa-lakehouse/services/control-plane/src/types.ts:
//   classification: PUBLIC | INTERNAL | CONFIDENTIAL | PII
//   masking: none | hash | redact | partial_email | partial_phone
//   importance_class (Đ13.2 Luật Dữ liệu 60/2024): core | important | other
// Địa chỉ email chủ sở hữu dùng TLD dành riêng `.example` (RFC 2606).

import { ORG } from "./types.ts";

type Cls = "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "PII";
type Mask = "none" | "hash" | "redact" | "partial_email" | "partial_phone";

export interface ColumnContract {
  name: string;
  type: string;
  description: string;
  classification: Cls;
  masking: Mask;
}

export interface ProductSpec {
  key: string; // domain.product
  fqn: string;
  domain: string;
  name: string;
  description: string;
  readiness_tier: "raw" | "curated" | "published";
  visibility: "private" | "org" | "shared";
  importance_class: "core" | "important" | "other";
  owner: string;
  freshness_sla_sec: number;
  primary_key: string[];
  upstream: string[];
  ai_ports: { rag?: string[]; feature_entity?: string };
  columns: ColumnContract[];
}

export interface DomainSpec {
  slug: string;
  name: string;
  owner: string;
  steward: string;
  governance_tier: "standard" | "regulated" | "sovereign";
  description: string;
}

const mail = (local: string) => `${local}@acme-vn.example`;

export const DOMAINS: DomainSpec[] = [
  { slug: "commerce", name: "Commerce & Revenue", owner: mail("commerce-data"), steward: mail("minh.nguyen"), governance_tier: "regulated", description: "Đơn hàng, dòng đơn, sản phẩm, thanh toán, trả hàng, tồn kho và hồ sơ khách hàng." },
  { slug: "finance", name: "Finance & Risk", owner: mail("cfo-office"), steward: mail("huong.pham"), governance_tier: "sovereign", description: "Giá vốn, chi phí kho và đối soát." },
  { slug: "support", name: "Customer Support", owner: mail("cx-ops"), steward: mail("lan.tran"), governance_tier: "standard", description: "Ticket, liên kết ticket với khách/đơn/SKU và hội thoại CSKH." },
  { slug: "content", name: "Content & Growth", owner: mail("growth"), steward: mail("duc.le"), governance_tier: "standard", description: "Tương tác nội dung theo chủ đề và nguồn." },
  { slug: "marketing", name: "Marketing", owner: mail("growth"), steward: mail("duc.le"), governance_tier: "standard", description: "Chiến dịch và phiên truy cập web." },
  { slug: "privacy", name: "Privacy Office", owner: mail("dpo"), steward: mail("thu.vo"), governance_tier: "regulated", description: "Đồng ý theo mục đích và yêu cầu của chủ thể dữ liệu." },
  { slug: "ml", name: "ML Platform", owner: mail("ml-platform"), steward: mail("khoa.dang"), governance_tier: "standard", description: "Feature, nhãn và dữ liệu huấn luyện cho FeatureStore/MLOps." },
];

const c = (name: string, type: string, classification: Cls, description: string, masking: Mask = "none"): ColumnContract => ({ name, type, description, classification, masking });
const VND = "decimal(18,2)";

type Draft = Omit<ProductSpec, "fqn" | "domain" | "owner"> & { owner?: string };

const DRAFTS: Draft[] = [
  // ── 5 bảng gốc (khớp catalog-seed của dxa-analytics) ──
  {
    key: "commerce.orders_published", name: "Orders Published (Doanh thu chuẩn hoá)", readiness_tier: "published", visibility: "org", importance_class: "important", freshness_sla_sec: 900,
    description: "Đơn hàng đã kiểm chuẩn, trừ hoàn huỷ — nguồn chuẩn cho báo cáo doanh thu.", primary_key: ["order_id"], upstream: ["commerce.orders_raw"], ai_ports: { feature_entity: "customer_id" },
    columns: [
      c("order_id", "string", "INTERNAL", "Mã đơn hàng"), c("order_date", "date", "PUBLIC", "Ngày ghi nhận doanh thu (UTC+7)"), c("region", "string", "PUBLIC", "Miền Bắc | Miền Trung | Miền Nam"),
      c("channel", "string", "PUBLIC", "B2B Direct | Partner | E-Commerce | Retail POS"), c("customer_id", "string", "INTERNAL", "Mã khách hàng"),
      c("customer_email", "string", "PII", "Email liên hệ của khách", "partial_email"), c("gross_amount_vnd", VND, "CONFIDENTIAL", "Giá trị trước chiết khấu"),
      c("discount_vnd", VND, "CONFIDENTIAL", "Chiết khấu & khuyến mãi"), c("net_revenue_vnd", VND, "CONFIDENTIAL", "Doanh thu thuần"), c("cogs_vnd", VND, "CONFIDENTIAL", "Giá vốn phân bổ"),
      c("order_status", "string", "PUBLIC", "completed | refunded | cancelled"),
    ],
  },
  {
    key: "commerce.customers_curated", name: "Customers Curated", readiness_tier: "curated", visibility: "org", importance_class: "important", freshness_sla_sec: 1800,
    description: "Hồ sơ khách hàng doanh nghiệp đã chuẩn hoá (tối thiểu PII).", primary_key: ["customer_id"], upstream: ["commerce.customer_contacts_raw"], ai_ports: { feature_entity: "customer_id" },
    columns: [
      c("customer_id", "string", "INTERNAL", "Khoá chính khách hàng"), c("segment", "string", "PUBLIC", "Enterprise | Mid-Market | SME"), c("industry", "string", "PUBLIC", "Ngành"),
      c("phone_number", "string", "PII", "Số điện thoại liên hệ", "partial_phone"), c("churn_risk_score", "double", "INTERNAL", "Điểm rủi ro rời bỏ 0..1"),
    ],
  },
  {
    key: "finance.cogs_ledger_curated", name: "COGS Ledger Curated", readiness_tier: "curated", visibility: "private", importance_class: "important", freshness_sla_sec: 900,
    description: "Bút toán chi phí kho & giao vận theo đơn hoàn tất (1–1 với đơn).", primary_key: ["ledger_id"], upstream: ["commerce.orders_published"], ai_ports: {},
    columns: [
      c("ledger_id", "string", "CONFIDENTIAL", "Mã bút toán"), c("order_id", "string", "INTERNAL", "Mã đơn liên kết"), c("warehouse_cost_vnd", VND, "CONFIDENTIAL", "Chi phí kho & giao vận"),
      c("supplier_tax_id", "string", "CONFIDENTIAL", "Mã số thuế nhà cung cấp", "redact"),
    ],
  },
  {
    key: "support.tickets_published", name: "Support Tickets Published", readiness_tier: "published", visibility: "org", importance_class: "other", freshness_sla_sec: 600,
    description: "Ticket CSKH: kênh, nhóm, thời gian phản hồi, SLA, CSAT.", primary_key: ["ticket_id"], upstream: [], ai_ports: { rag: ["resolution_summary"] },
    columns: [
      c("ticket_id", "string", "INTERNAL", "Mã ticket"), c("created_date", "date", "PUBLIC", "Ngày tạo"), c("channel", "string", "PUBLIC", "Web Chat | Zalo OA | Hotline | Email"),
      c("category", "string", "PUBLIC", "Thanh toán | Kỹ thuật | Giao vận | Tài khoản"), c("first_response_min", "double", "PUBLIC", "Phản hồi đầu tiên (phút)"),
      c("sla_met", "boolean", "PUBLIC", "Đạt SLA"), c("csat_score", "double", "PUBLIC", "CSAT 1..5"), c("resolution_summary", "string", "INTERNAL", "Tóm tắt xử lý (đã bỏ PII)"),
    ],
  },
  {
    key: "content.cms_engagement_published", name: "CMS Engagement Published", readiness_tier: "published", visibility: "shared", importance_class: "other", freshness_sla_sec: 900,
    description: "Lượt xem và lead theo ngày × chủ đề × nguồn.", primary_key: ["event_date", "topic", "source_channel"], upstream: [], ai_ports: { rag: ["article_excerpt"] },
    columns: [
      c("event_date", "date", "PUBLIC", "Ngày"), c("topic", "string", "PUBLIC", "Chủ đề"), c("source_channel", "string", "PUBLIC", "Nguồn truy cập"),
      c("page_views", "bigint", "PUBLIC", "Lượt xem"), c("qualified_leads", "bigint", "INTERNAL", "Lead đạt chuẩn"), c("article_excerpt", "string", "PUBLIC", "Trích đoạn bài viết"),
    ],
  },
  // ── commerce mở rộng ──
  {
    key: "commerce.orders_raw", name: "Orders Raw (nguồn ERP/POS/Web)", readiness_tier: "raw", visibility: "private", importance_class: "important", freshness_sla_sec: 300,
    description: "Bản ghi đơn từ hệ thống nguồn — có lỗi chất lượng cài sẵn (xem quality-defects.json).", primary_key: [], upstream: [], ai_ports: {},
    columns: [
      c("order_id", "string", "INTERNAL", "Mã đơn (có thể trùng)"), c("order_date", "date", "PUBLIC", "Ngày đơn"), c("region", "string", "PUBLIC", "Miền"),
      c("channel", "string", "PUBLIC", "Kênh (đến 2026-08-31)"), c("sales_channel", "string", "PUBLIC", "Kênh (từ 2026-09-01, nguồn đổi tên cột)"),
      c("customer_id", "string", "INTERNAL", "Mã khách (có thể thiếu/mồ côi)"), c("customer_email", "string", "PII", "Email liên hệ", "partial_email"),
      c("gross_amount_vnd", VND, "CONFIDENTIAL", "Giá trị gộp"), c("discount_vnd", VND, "CONFIDENTIAL", "Chiết khấu"), c("net_revenue_vnd", VND, "CONFIDENTIAL", "Doanh thu thuần"),
      c("cogs_vnd", VND, "CONFIDENTIAL", "Giá vốn"), c("order_status", "string", "PUBLIC", "Trạng thái (chưa chuẩn hoá)"),
      c("source_system", "string", "INTERNAL", "erp | pos-sync | web-shop"), c("ingested_at", "timestamp", "INTERNAL", "Thời điểm nạp vào Lakehouse"),
    ],
  },
  {
    key: "commerce.order_lines_published", name: "Order Lines Published", readiness_tier: "published", visibility: "org", importance_class: "important", freshness_sla_sec: 900,
    description: "Dòng đơn (một đơn – nhiều dòng). Tổng dòng = giá trị đơn.", primary_key: ["order_line_id"], upstream: ["commerce.orders_published", "commerce.products_curated"], ai_ports: {},
    columns: [
      c("order_line_id", "string", "INTERNAL", "Mã dòng đơn"), c("order_id", "string", "INTERNAL", "Mã đơn"), c("line_no", "bigint", "PUBLIC", "Số thứ tự dòng"),
      c("order_date", "date", "PUBLIC", "Ngày đơn"), c("sku", "string", "PUBLIC", "Mã sản phẩm"), c("quantity", "bigint", "PUBLIC", "Số lượng"),
      c("unit_price_vnd", VND, "CONFIDENTIAL", "Đơn giá thực bán"), c("line_gross_vnd", VND, "CONFIDENTIAL", "Giá trị dòng trước chiết khấu"),
      c("line_discount_vnd", VND, "CONFIDENTIAL", "Chiết khấu phân bổ"), c("line_net_vnd", VND, "CONFIDENTIAL", "Giá trị thuần của dòng"),
    ],
  },
  {
    key: "commerce.products_curated", name: "Products Curated", readiness_tier: "curated", visibility: "shared", importance_class: "other", freshness_sla_sec: 86400,
    description: "Danh mục sản phẩm/dịch vụ (SKU) của acme-vn.", primary_key: ["sku"], upstream: [], ai_ports: { rag: ["product_name", "category"] },
    columns: [
      c("sku", "string", "PUBLIC", "Mã sản phẩm"), c("product_name", "string", "PUBLIC", "Tên sản phẩm"), c("category", "string", "PUBLIC", "Nhóm hàng"), c("brand", "string", "PUBLIC", "Thương hiệu"),
      c("list_price_vnd", VND, "PUBLIC", "Giá niêm yết"), c("unit_cost_vnd", VND, "CONFIDENTIAL", "Giá vốn đơn vị"), c("uom", "string", "PUBLIC", "Đơn vị tính"),
      c("is_stocked", "boolean", "PUBLIC", "Có quản lý tồn kho"), c("launched_date", "date", "PUBLIC", "Ngày ra mắt"), c("status", "string", "PUBLIC", "active | discontinued"),
    ],
  },
  {
    key: "commerce.payments_curated", name: "Payments Curated", readiness_tier: "curated", visibility: "private", importance_class: "important", freshness_sla_sec: 900,
    description: "Giao dịch thanh toán và hoàn tiền (một đơn – một hoặc hai giao dịch).", primary_key: ["payment_id"], upstream: ["commerce.orders_published"], ai_ports: { feature_entity: "payment_id" },
    columns: [
      c("payment_id", "string", "INTERNAL", "Mã giao dịch"), c("order_id", "string", "INTERNAL", "Mã đơn"), c("payment_date", "date", "PUBLIC", "Ngày giao dịch"),
      c("paid_at", "timestamp", "INTERNAL", "Thời điểm giao dịch"), c("method", "string", "PUBLIC", "Phương thức"), c("amount_vnd", VND, "CONFIDENTIAL", "Số tiền (âm = hoàn tiền)"),
      c("status", "string", "PUBLIC", "succeeded | failed | voided | refunded"), c("attempt_count", "bigint", "INTERNAL", "Số lần thử"),
      c("is_first_order", "boolean", "INTERNAL", "Đơn đầu tiên của khách"), c("ip_country", "string", "INTERNAL", "Quốc gia theo IP (thanh toán online)"),
      c("card_bin_country", "string", "CONFIDENTIAL", "Quốc gia phát hành thẻ"),
    ],
  },
  {
    key: "commerce.returns_curated", name: "Returns Curated", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 3600,
    description: "Phiếu trả hàng của đơn hoàn tiền.", primary_key: ["return_id"], upstream: ["commerce.orders_published", "commerce.order_lines_published"], ai_ports: {},
    columns: [
      c("return_id", "string", "INTERNAL", "Mã phiếu trả"), c("order_id", "string", "INTERNAL", "Mã đơn"), c("order_line_id", "string", "INTERNAL", "Dòng đơn bị trả"),
      c("requested_date", "date", "PUBLIC", "Ngày yêu cầu"), c("resolved_date", "date", "PUBLIC", "Ngày xử lý xong"), c("reason", "string", "PUBLIC", "Lý do"),
      c("refund_amount_vnd", VND, "CONFIDENTIAL", "Số tiền hoàn"),
    ],
  },
  {
    key: "commerce.inventory_weekly_curated", name: "Inventory Weekly Curated", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 86400,
    description: "Ảnh chụp tồn kho đầu tuần theo kho × SKU.", primary_key: ["snapshot_date", "warehouse_id", "sku"], upstream: ["commerce.order_lines_published"], ai_ports: {},
    columns: [
      c("snapshot_date", "date", "PUBLIC", "Thứ Hai đầu tuần"), c("warehouse_id", "string", "PUBLIC", "WH-HCM | WH-HN | WH-DN"), c("sku", "string", "PUBLIC", "Mã sản phẩm"),
      c("on_hand_units", "bigint", "INTERNAL", "Tồn cuối tuần"), c("units_sold_week", "bigint", "INTERNAL", "Bán trong tuần"), c("units_received_week", "bigint", "INTERNAL", "Nhập trong tuần"),
      c("backorder_units", "bigint", "INTERNAL", "Thiếu hàng"), c("reorder_point", "bigint", "INTERNAL", "Ngưỡng đặt hàng lại"),
    ],
  },
  {
    key: "commerce.customer_contacts_raw", name: "Customer Contacts Raw (PII)", readiness_tier: "raw", visibility: "private", importance_class: "important", freshness_sla_sec: 3600,
    description: "Hồ sơ doanh nghiệp và người liên hệ — PII đầy đủ (giả lập) để demo che dữ liệu, quyền chủ thể và xoá theo yêu cầu.", primary_key: ["customer_id"], upstream: [], ai_ports: {},
    columns: [
      c("customer_id", "string", "INTERNAL", "Mã khách"), c("company_name", "string", "CONFIDENTIAL", "Tên doanh nghiệp"), c("tax_id", "string", "CONFIDENTIAL", "Mã số thuế", "redact"),
      c("contact_full_name", "string", "PII", "Họ tên người liên hệ", "redact"), c("contact_gender", "string", "PII", "Giới tính", "redact"), c("contact_dob", "date", "PII", "Ngày sinh", "redact"),
      c("contact_national_id", "string", "PII", "Số CCCD (giả, mã tỉnh 000)", "hash"), c("contact_phone", "string", "PII", "Điện thoại", "partial_phone"),
      c("contact_email", "string", "PII", "Email công việc", "partial_email"), c("contact_personal_email", "string", "PII", "Email cá nhân", "partial_email"),
      c("billing_address", "string", "PII", "Địa chỉ xuất hoá đơn", "redact"), c("province", "string", "PUBLIC", "Tỉnh/thành"), c("region", "string", "PUBLIC", "Miền"),
      c("signup_date", "date", "INTERNAL", "Ngày đăng ký"), c("erased_at", "date", "INTERNAL", "Ngày xoá PII theo yêu cầu"),
    ],
  },
  {
    key: "commerce.order_events_raw", name: "Order Events Raw (CDC)", readiness_tier: "raw", visibility: "private", importance_class: "other", freshness_sla_sec: 60,
    description: "Luồng sự kiện vòng đời đơn theo envelope chuẩn DXA — nguồn cho Basin Pipelines, time travel và khử trùng.", primary_key: ["event_id"], upstream: [], ai_ports: {},
    columns: [
      c("tenant_id", "string", "INTERNAL", "Org"), c("event_id", "string", "INTERNAL", "Mã sự kiện (có thể lặp)"), c("event_type", "string", "PUBLIC", "order.created | paid | shipped | delivered | cancelled | refunded"),
      c("occurred_at", "timestamp", "PUBLIC", "Thời điểm phát sinh"), c("ingested_at", "timestamp", "INTERNAL", "Thời điểm nạp"), c("client_ip", "string", "PII", "IP khách (dải tài liệu RFC 5737)", "hash"),
      c("user_agent", "string", "INTERNAL", "User agent"), c("country", "string", "PUBLIC", "Quốc gia"), c("order_id", "string", "INTERNAL", "Mã đơn"), c("payload", "json", "CONFIDENTIAL", "Nội dung sự kiện"),
    ],
  },
  // ── support ──
  {
    key: "support.ticket_links_curated", name: "Ticket Links Curated", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 600,
    description: "Liên kết ticket ↔ khách hàng / đơn / SKU.", primary_key: ["ticket_id"], upstream: ["support.tickets_published", "commerce.orders_published"], ai_ports: {},
    columns: [c("ticket_id", "string", "INTERNAL", "Mã ticket"), c("customer_id", "string", "INTERNAL", "Mã khách"), c("order_id", "string", "INTERNAL", "Mã đơn liên quan"), c("sku", "string", "PUBLIC", "SKU liên quan")],
  },
  {
    key: "support.ticket_messages_raw", name: "Ticket Messages Raw", readiness_tier: "raw", visibility: "private", importance_class: "other", freshness_sla_sec: 600,
    description: "Hội thoại CSKH (văn bản tự do, có thể lẫn PII) — nguồn cho KnowledgeBase/RAG sau khi lọc PII.", primary_key: ["message_id"], upstream: ["support.tickets_published"], ai_ports: { rag: ["body"] },
    columns: [
      c("message_id", "string", "INTERNAL", "Mã tin nhắn"), c("ticket_id", "string", "INTERNAL", "Mã ticket"), c("seq", "bigint", "PUBLIC", "Thứ tự"),
      c("sender", "string", "PUBLIC", "customer | agent | bot"), c("sent_at", "timestamp", "INTERNAL", "Thời điểm gửi"), c("body", "string", "CONFIDENTIAL", "Nội dung"),
    ],
  },
  // ── marketing ──
  {
    key: "marketing.campaigns_curated", name: "Campaigns Curated", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 86400,
    description: "Chiến dịch marketing và ngân sách.", primary_key: ["campaign_id"], upstream: [], ai_ports: {},
    columns: [
      c("campaign_id", "string", "PUBLIC", "Mã chiến dịch"), c("campaign_name", "string", "PUBLIC", "Tên"), c("kind", "string", "PUBLIC", "mega_sale | seasonal | b2b_nurture | always_on"),
      c("start_date", "date", "PUBLIC", "Bắt đầu"), c("end_date", "date", "PUBLIC", "Kết thúc"), c("channels", "string", "PUBLIC", "Kênh"), c("budget_vnd", VND, "CONFIDENTIAL", "Ngân sách"), c("owner", "string", "INTERNAL", "Nhóm phụ trách"),
    ],
  },
  {
    key: "marketing.web_sessions_raw", name: "Web Sessions Raw", readiness_tier: "raw", visibility: "private", importance_class: "other", freshness_sla_sec: 300,
    description: "Phiên truy cập web; phiên chuyển đổi gắn đơn E-Commerce.", primary_key: ["session_id"], upstream: [], ai_ports: {},
    columns: [
      c("session_id", "string", "INTERNAL", "Mã phiên"), c("session_start", "timestamp", "PUBLIC", "Bắt đầu"), c("anonymous_id", "string", "INTERNAL", "Định danh ẩn danh", "hash"),
      c("customer_id", "string", "INTERNAL", "Mã khách nếu đăng nhập"), c("source", "string", "PUBLIC", "Nguồn"), c("utm_campaign", "string", "PUBLIC", "Chiến dịch"),
      c("device", "string", "PUBLIC", "mobile | desktop | tablet"), c("landing_page", "string", "PUBLIC", "Trang đích"), c("pages_viewed", "bigint", "PUBLIC", "Số trang"),
      c("duration_sec", "bigint", "PUBLIC", "Thời lượng (giây)"), c("client_ip", "string", "PII", "IP (dải tài liệu RFC 5737)", "hash"), c("converted_order_id", "string", "INTERNAL", "Đơn phát sinh"),
    ],
  },
  // ── privacy ──
  {
    key: "privacy.consent_events_curated", name: "Consent Events Curated", readiness_tier: "curated", visibility: "private", importance_class: "important", freshness_sla_sec: 600,
    description: "Lịch sử đồng ý/từ chối/rút đồng ý theo mục đích; chính sách v2 từ 2026-07-01.", primary_key: ["consent_event_id"], upstream: [], ai_ports: {},
    columns: [
      c("consent_event_id", "string", "INTERNAL", "Mã sự kiện"), c("customer_id", "string", "INTERNAL", "Mã khách"), c("purpose", "string", "PUBLIC", "marketing_email | marketing_zalo | analytics_profiling | partner_sharing"),
      c("action", "string", "PUBLIC", "grant | deny | withdraw"), c("captured_at", "timestamp", "INTERNAL", "Thời điểm ghi nhận"), c("channel", "string", "PUBLIC", "Kênh thu thập"), c("policy_version", "string", "PUBLIC", "v1 | v2"),
    ],
  },
  {
    key: "privacy.dsar_requests_curated", name: "Data Subject Requests Curated", readiness_tier: "curated", visibility: "private", importance_class: "important", freshness_sla_sec: 3600,
    description: "Yêu cầu của chủ thể dữ liệu; due_date là SLA nội bộ giả lập, không phải thời hạn pháp định.", primary_key: ["request_id"], upstream: [], ai_ports: {},
    columns: [
      c("request_id", "string", "INTERNAL", "Mã yêu cầu"), c("customer_id", "string", "INTERNAL", "Mã khách"), c("request_type", "string", "PUBLIC", "access | rectification | erasure | withdraw_consent | restriction"),
      c("received_date", "date", "PUBLIC", "Ngày nhận"), c("due_date", "date", "PUBLIC", "Hạn xử lý (SLA nội bộ)"), c("completed_date", "date", "PUBLIC", "Ngày hoàn tất"),
      c("status", "string", "PUBLIC", "completed | rejected | in_progress | overdue"), c("channel", "string", "PUBLIC", "Kênh tiếp nhận"), c("identity_verified", "boolean", "INTERNAL", "Đã xác minh danh tính"),
    ],
  },
  // ── ml ──
  {
    key: "ml.customer_features_weekly", name: "Customer Features Weekly", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 604800,
    description: "Feature khách hàng tính đúng thời điểm (point-in-time) mỗi thứ Hai.", primary_key: ["customer_id", "as_of_date"], upstream: ["commerce.orders_published", "support.tickets_published", "support.ticket_links_curated"], ai_ports: { feature_entity: "customer_id" },
    columns: [
      c("customer_id", "string", "INTERNAL", "Mã khách"), c("as_of_date", "date", "PUBLIC", "Ngày chụp feature"), c("segment", "string", "PUBLIC", "Phân khúc"), c("region", "string", "PUBLIC", "Miền"),
      c("tenure_days", "bigint", "INTERNAL", "Số ngày từ khi đăng ký"), c("orders_90d", "bigint", "INTERNAL", "Số đơn hoàn tất 90 ngày"), c("net_revenue_90d_vnd", VND, "CONFIDENTIAL", "Doanh thu 90 ngày"),
      c("refunds_90d", "bigint", "INTERNAL", "Số đơn hoàn 90 ngày"), c("days_since_last_order", "bigint", "INTERNAL", "Số ngày từ đơn gần nhất"), c("tickets_90d", "bigint", "INTERNAL", "Số ticket 90 ngày"),
      c("avg_csat_90d", "double", "INTERNAL", "CSAT trung bình 90 ngày"), c("sla_missed_90d", "bigint", "INTERNAL", "Số ticket trễ SLA 90 ngày"),
    ],
  },
  {
    key: "ml.churn_labels", name: "Churn Labels", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 2592000,
    description: "Nhãn rời bỏ: không có đơn hoàn tất trong 90 ngày sau as_of_date.", primary_key: ["customer_id", "as_of_date"], upstream: ["commerce.orders_published"], ai_ports: { feature_entity: "customer_id" },
    columns: [c("customer_id", "string", "INTERNAL", "Mã khách"), c("as_of_date", "date", "PUBLIC", "Mốc dự báo"), c("label_horizon_days", "bigint", "PUBLIC", "Cửa sổ nhãn"), c("churned", "boolean", "INTERNAL", "Nhãn"), c("label_available_date", "date", "PUBLIC", "Ngày nhãn có sẵn")],
  },
  {
    key: "ml.fraud_labels", name: "Fraud Labels", readiness_tier: "curated", visibility: "private", importance_class: "other", freshness_sla_sec: 86400,
    description: "Nhãn gian lận thanh toán online, đến trễ 7–45 ngày (chargeback).", primary_key: ["payment_id"], upstream: ["commerce.payments_curated"], ai_ports: { feature_entity: "payment_id" },
    columns: [c("payment_id", "string", "INTERNAL", "Mã giao dịch"), c("is_fraud", "boolean", "CONFIDENTIAL", "Nhãn"), c("label_source", "string", "INTERNAL", "chargeback | manual_review | auto_clear"), c("labeled_date", "date", "INTERNAL", "Ngày có nhãn")],
  },
  {
    key: "ml.demand_daily", name: "Demand Daily", readiness_tier: "curated", visibility: "org", importance_class: "other", freshness_sla_sec: 86400,
    description: "Số lượng bán theo SKU × ngày (kể cả ngày 0) cho dự báo nhu cầu.", primary_key: ["date", "sku"], upstream: ["commerce.order_lines_published"], ai_ports: { feature_entity: "sku" },
    columns: [
      c("date", "date", "PUBLIC", "Ngày"), c("sku", "string", "PUBLIC", "Mã sản phẩm"), c("category", "string", "PUBLIC", "Nhóm hàng"), c("units", "bigint", "INTERNAL", "Số lượng bán"),
      c("net_revenue_vnd", VND, "CONFIDENTIAL", "Doanh thu thuần"), c("promo_intensity", "double", "PUBLIC", "Cường độ khuyến mãi 0..1"), c("tet_window", "boolean", "PUBLIC", "Trong giai đoạn Tết"),
    ],
  },
];

export const PRODUCTS: ProductSpec[] = DRAFTS.map((d) => {
  const domain = d.key.split(".")[0];
  return { ...d, fqn: `${ORG}.${d.key}`, domain, owner: d.owner ?? DOMAINS.find((x) => x.slug === domain)!.owner };
});

export const GLOSSARY = [
  { id: "gt_net_revenue", term: "Doanh thu thuần", definition: "Giá trị đơn hoàn tất sau chiết khấu.", formula: "SUM(net_revenue_vnd) WHERE order_status = 'completed'", product: "commerce.orders_published" },
  { id: "gt_aov", term: "Giá trị đơn trung bình (AOV)", definition: "Doanh thu thuần / số đơn hoàn tất.", formula: "net_revenue / COUNT(DISTINCT order_id)", product: "commerce.orders_published" },
  { id: "gt_gross_margin", term: "Biên lợi nhuận gộp", definition: "(Doanh thu thuần − giá vốn − chi phí kho) / doanh thu thuần.", formula: "100 * gross_profit / net_revenue", product: "commerce.orders_published" },
  { id: "gt_sla_rate", term: "Tỉ lệ đạt SLA", definition: "Phần trăm ticket có phản hồi đầu tiên trong cam kết.", formula: "AVG(CASE WHEN sla_met THEN 100 ELSE 0 END)", product: "support.tickets_published" },
  { id: "gt_return_rate", term: "Tỉ lệ trả hàng", definition: "Số đơn có phiếu trả / số đơn đã giao.", formula: "COUNT(DISTINCT returns.order_id) / COUNT(DISTINCT delivered orders)", product: "commerce.returns_curated" },
  { id: "gt_stockout", term: "Thiếu hàng", definition: "Tuần có backorder_units > 0 tại một kho × SKU.", formula: "COUNT(*) WHERE backorder_units > 0", product: "commerce.inventory_weekly_curated" },
  { id: "gt_churn", term: "Rời bỏ (90 ngày)", definition: "Khách từng mua trong 180 ngày trước mốc nhưng không mua trong 90 ngày sau mốc.", formula: "ml.churn_labels.churned", product: "ml.churn_labels" },
];
