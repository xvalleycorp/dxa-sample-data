# DXA Sample Data — bộ dữ liệu mẫu acme-vn

Bộ dữ liệu mẫu dùng chung cho nhóm Data của DXA: **Lakehouse, Analytics, Governance, KnowledgeBase, FeatureStore, MLOps**.
Một công ty giả lập — **acme-vn**, bán thiết bị bán lẻ, phần mềm SaaS và dịch vụ triển khai cho doanh nghiệp Việt Nam —
với dữ liệu 12 tháng (01/12/2025 → 30/11/2026) đủ để demo trọn năng lực nền tảng trên dữ liệu thật, không chỉ metadata.

- **Tất định:** cùng seed luôn ra cùng dữ liệu (kiểm bằng sha256 trong `manifest.json`).
- **Khớp Analytics:** ở cỡ S, 5 bảng gốc trùng từng dòng với bộ demo trong `dxa-analytics` (có test ghim hash).
- **Hoàn toàn giả lập:** email `example.com`, CCCD mã tỉnh `000` (không cấp cho tỉnh nào), IP thuộc dải tài liệu RFC 5737,
  thương hiệu "Acme" là tên giữ chỗ. Chính sách trong tài liệu KB là chính sách giả lập, không phải quy định pháp luật.
- **Không phụ thuộc runtime:** TypeScript chạy thẳng trên Node ≥ 22.18; chỉ dùng TypeScript và Vitest khi phát triển.

## Chạy

```bash
npm install
npm run generate:s     # cỡ S  ≈ 0,3 triệu dòng, ~2 giây
npm run generate:m     # cỡ M  ≈ 5,6 triệu dòng, ~20 giây (cho demo rollup/cube)
node src/cli.ts --scale 5 --seed 42 --format ndjson   # tuỳ biến
npm test
```

Kết quả ở `out/<cỡ>/`:

| Đường dẫn | Nội dung |
|---|---|
| `data/<domain>/<product>.csv`, `.ndjson` | Một file mỗi data product (CSV UTF-8, NDJSON) |
| `catalog.json` | Domain, data product, hợp đồng cột (phân loại, cách che), khoá chính, lineage, glossary — đầu vào cho Governance |
| `quality-defects.json` | Đáp án các lỗi chất lượng và quyền riêng tư cài sẵn, kèm câu SQL gợi ý để phát hiện |
| `kb/*.md` | 14 tài liệu KnowledgeBase có frontmatter gắn SKU và nhóm ticket |
| `manifest.json` | Số dòng, cột, sha256 từng file |

## Quy ước

- FQN: `acme-vn.<domain>.<product>` — trùng quy ước của Lakehouse (`org.namespace.table`) và Analytics.
- Hậu tố tầng dữ liệu: `_raw` → `_curated` → `_published`.
- Bucket Lakehouse dự kiến: `dxa-lh-acme-vn`; namespace = domain.
- Phân loại cột và cách che theo `dxa-lakehouse/services/control-plane/src/types.ts`.

## Bảng

| Domain | Data product | Cỡ S | Dùng để demo |
|---|---|---:|---|
| commerce | orders_published | 12.089 | Doanh thu, semantic model, KPI chứng nhận |
| commerce | orders_raw | 12.147 | Data quality: trùng, thiếu, mồ côi, sai đơn vị, đổi schema, đến trễ |
| commerce | order_lines_published | ~24.000 | Join một–nhiều (chống cộng lặp), phân tích SKU |
| commerce | products_curated | 38 | Danh mục sản phẩm, RAG |
| commerce | payments_curated | ~12.500 | Thanh toán, hoàn tiền, feature gian lận |
| commerce | returns_curated | ~400 | Tỉ lệ trả hàng |
| commerce | inventory_weekly_curated | 3.975 | Tồn kho, thiếu hàng |
| commerce | customer_contacts_raw | 1.200 | PII đầy đủ: che dữ liệu, quyền chủ thể, xoá theo yêu cầu |
| commerce | order_events_raw | ~48.000 | CDC/streaming (envelope DXA), khử trùng, dữ liệu đến trễ, time travel |
| commerce | customers_curated | 1.200 | Hồ sơ khách tối thiểu PII |
| finance | cogs_ledger_curated | 11.352 | Giá vốn, biên lợi nhuận (domain sovereign) |
| support | tickets_published | 8.181 | SLA, CSAT |
| support | ticket_links_curated | 8.181 | Liên kết ticket ↔ khách/đơn/SKU |
| support | ticket_messages_raw | ~6.000 | Văn bản tự do, PII lẫn trong văn bản, RAG |
| content | cms_engagement_published | 5.840 | Nội dung, lead |
| marketing | campaigns_curated | 10 | Chiến dịch, ngân sách |
| marketing | web_sessions_raw | ~55.000 | Clickstream, phân bổ nguồn chuyển đổi |
| privacy | consent_events_curated | ~6.300 | Đồng ý theo mục đích, rút đồng ý |
| privacy | dsar_requests_curated | 48 | Yêu cầu chủ thể dữ liệu, theo dõi hạn |
| ml | customer_features_weekly | ~62.000 | Feature đúng thời điểm (point-in-time) |
| ml | churn_labels | ~7.600 | Nhãn rời bỏ 90 ngày |
| ml | fraud_labels | ~2.800 | Nhãn gian lận đến trễ |
| ml | demand_daily | 13.195 | Dự báo nhu cầu theo SKU |

## Nạp vào DXA Lakehouse

```bash
python3 -m venv .venv && .venv/bin/pip install -r loaders/lakehouse/requirements.txt
npm run generate:s
# chạy thử: Catalog SQLite cục bộ, không gọi mạng
.venv/bin/python loaders/lakehouse/load.py --size s --local /tmp/acme-ice
# nạp thật: cần CF_R2_CATALOG_TOKEN (R2 Admin Read & Write) và LAKEHOUSE_ADMIN_TOKEN trong môi trường
.venv/bin/python loaders/lakehouse/load.py --size s \
  --catalog-uri https://catalog.cloudflarestorage.com/<account>/dxa-lh-acme-vn \
  --warehouse <account>_dxa-lh-acme-vn
```

Mỗi bảng được đăng ký với control-plane trước; bị chính sách nơi đặt dữ liệu từ chối thì không ghi. Chạy lại an toàn: bảng đã có dữ liệu được bỏ qua (dùng `--replace` để ghi lại).

Chi tiết thiết kế và ma trận năng lực theo từng sản phẩm DXA: [docs/design.md](docs/design.md).

## Giấy phép

Apache-2.0 — xem [LICENSE](LICENSE) và [NOTICE](NOTICE).
