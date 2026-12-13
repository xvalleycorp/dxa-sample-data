# Thiết kế bộ dữ liệu mẫu acme-vn

## Mục tiêu

Một bộ dữ liệu dùng chung để demo **trọn năng lực nhóm Data của DXA trên dữ liệu thật**, thay cho dữ liệu rời rạc ở mỗi repo
(trước đây: Analytics sinh trong bộ nhớ, Lakehouse không có dữ liệu mẫu, Governance dùng org khác, KB không liên kết dữ liệu).

## Câu chuyện

acme-vn bán thiết bị bán lẻ (máy POS, máy in, mạng, thiết bị văn phòng, vật tư) và phần mềm SaaS, dịch vụ triển khai
cho khách doanh nghiệp Enterprise / Mid-Market / SME qua 4 kênh: B2B Direct, Partner, E-Commerce, Retail POS; ba kho
WH-HCM, WH-HN, WH-DN. Mùa vụ: tăng trưởng ~40%/năm, Tết Bính Ngọ (17/02/2026), các đợt 12.12, 9.9, 10.10, 11.11,
Black Friday; tải CSKH tăng sau đợt bán lớn.

## Nguyên tắc

1. **Tất định và tách luồng ngẫu nhiên.** Mỗi miền dùng seed con (`subSeed(seed, "<miền>")`) — thêm bảng mới không làm lệch bảng cũ.
2. **5 bảng gốc khớp Analytics.** `src/domains/legacy.ts` giữ nguyên thuật toán; test ghim hash.
3. **Bảng sạch ở tầng curated/published, lỗi ở tầng raw** — như hệ thống thật; lỗi có đáp án trong `quality-defects.json`.
4. **Bất biến có test:** tổng dòng đơn = đơn; khoá ngoại hợp lệ; feature đúng thời điểm; khoá chính duy nhất; cột dữ liệu = hợp đồng catalog.
5. **Không có dữ liệu thật:** xem README.

## Ma trận năng lực

| Sản phẩm | Năng lực demo | Bảng / tệp |
|---|---|---|
| **Lakehouse** | Nạp batch vào Iceberg (Basin Catalog), truy vấn Basin SQL/DuckDB | mọi `data/**` |
| | Streaming + khử trùng + dữ liệu đến trễ + time travel | `commerce.order_events_raw` (envelope chuẩn DXA) |
| | Hợp đồng cột, che PII theo grant, domain sovereign | `catalog.json`, `customer_contacts_raw`, `finance.*` |
| | Lineage raw → curated → published | `catalog.json` (`upstream`) |
| **Analytics** | Semantic model, KPI chứng nhận, cảnh báo ngưỡng | `orders_published`, `tickets_published`, `cms_engagement_published` |
| | Join một–nhiều an toàn (chống cộng lặp) | `orders_published` ↔ `order_lines_published` |
| | Rollup/cube (phương án A) ở quy mô triệu dòng | cỡ M |
| | Phân bổ nguồn chuyển đổi, phễu | `web_sessions_raw`, `campaigns_curated` |
| **Governance** | Catalog, glossary, owner/steward, phân loại dữ liệu | `catalog.json` |
| | Data quality có đáp án | `orders_raw`, `order_events_raw`, `quality-defects.json` |
| | Quyền chủ thể dữ liệu, đồng ý theo mục đích, phát hiện vi phạm | `privacy.*`, `PRIV-*` trong `quality-defects.json` |
| | PII trong văn bản tự do | `ticket_messages_raw` (`PII-FREE-TEXT`) |
| **KnowledgeBase** | RAG có trích dẫn, liên kết tài liệu ↔ SKU/nhóm ticket | `kb/*.md`, `products_curated`, `ticket_messages_raw` |
| **FeatureStore** | Feature theo entity, point-in-time join, TTL | `ml.customer_features_weekly`, AI port `feature_entity` trong catalog |
| **MLOps** | Huấn luyện/đánh giá churn, fraud (nhãn trễ), dự báo nhu cầu | `ml.churn_labels`, `ml.fraud_labels`, `ml.demand_daily` |

## Lỗi cài sẵn (cỡ S)

| Mã | Bảng | Loại |
|---|---|---|
| DQ-ORD-DUP | orders_raw | trùng bản ghi |
| DQ-ORD-NULL-CUST | orders_raw | thiếu giá trị |
| DQ-ORD-ORPHAN | orders_raw | khoá ngoại mồ côi |
| DQ-ORD-NET-GT-GROSS | orders_raw | vi phạm ràng buộc giá trị |
| DQ-ORD-UNIT | orders_raw | sai đơn vị (×1.000) |
| DQ-ORD-STATUS | orders_raw | giá trị ngoài danh mục |
| DQ-ORD-LATE | orders_raw | đến trễ |
| DQ-ORD-SCHEMA-DRIFT | orders_raw | đổi tên cột từ 01/09/2026 |
| DQ-EVT-DUP, DQ-EVT-LATE | order_events_raw | gửi lặp, out-of-order |
| PRIV-ERASURE-MISSED | customer_contacts_raw | yêu cầu xoá "hoàn tất" nhưng còn PII |
| PRIV-PROFILING-AFTER-WITHDRAW | web_sessions_raw | theo dõi sau khi rút đồng ý |
| PII-FREE-TEXT | ticket_messages_raw | số điện thoại trong nội dung |

Số lượng chính xác và khoá mẫu nằm trong `quality-defects.json` của mỗi lần sinh.

## Nạp vào Lakehouse

1. Org demo `acme-vn` tạo qua control-plane (2026-12-13): bucket `dxa-lh-acme-vn` + Basin Catalog, 7 domain theo `catalog.json`.
2. Streaming: `order_events_raw.ndjson` phát lại vào stream Basin Pipelines → bảng `commerce.order_events_raw` (đã nạp cỡ S). Stream dùng envelope chuẩn DXA nên `event_id`, `order_id` nằm trong `payload`.
3. Batch: `loaders/lakehouse/load.py` — với mỗi bảng, **đăng ký trước** qua `POST /v1/orgs/:org/domains/:domain/tables` (control-plane kiểm chính sách nơi đặt dữ liệu), được chấp nhận mới ghi bảng Iceberg `<domain>.<product>` bằng PyIceberg qua Iceberg REST. Bảng `important` ghi `cross_border_ref = DEMO-SYNTHETIC-ACME-VN` (mã demo, không phải hồ sơ thật); `finance.cogs_ledger_curated` (domain `sovereign`) bị chặn có chủ đích — cảnh demo chủ quyền dữ liệu.
4. Governance nhập domain, product, glossary từ `catalog.json`.
5. KB: nạp `kb/*.md` vào org acme-vn của dxa-knowledgebase.
