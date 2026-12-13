#!/usr/bin/env python3
"""Nạp bộ dữ liệu mẫu (out/<size>) vào DXA Lakehouse: bảng Iceberg trong Basin Catalog + đăng ký data product.

Thứ tự cho mỗi bảng (kiểm chính sách TRƯỚC khi đặt dữ liệu):
  1. Đăng ký với control-plane `POST /v1/orgs/:org/domains/:domain/tables`. Control-plane kiểm chính sách
     nơi đặt dữ liệu (domain sovereign, dữ liệu important cần cross_border_ref...). Bị từ chối → KHÔNG ghi dữ liệu.
  2. Ghi bảng Iceberg qua Iceberg REST (Basin Catalog) bằng PyIceberg: namespace = domain, tên bảng = product.

Bảng luồng (mặc định commerce.order_events_raw) được nạp qua Basin Pipelines, không qua script này.

Biến môi trường (không in ra):
  CF_R2_CATALOG_TOKEN    token R2 "Admin Read & Write" (Basin Catalog + R2 Storage)
  LAKEHOUSE_ADMIN_TOKEN  bearer quản trị control-plane

Ví dụ:
  python loaders/lakehouse/load.py --size s                      # nạp thật
  python loaders/lakehouse/load.py --size s --local /tmp/ice     # chạy thử: Catalog SQLite cục bộ, không gọi mạng
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

import pyarrow as pa
import pyarrow.csv as pacsv
from pyiceberg.catalog import Catalog
from pyiceberg.exceptions import NamespaceAlreadyExistsError, NoSuchTableError
from pyiceberg.schema import Schema
from pyiceberg.types import (
    BooleanType,
    DateType,
    DecimalType,
    DoubleType,
    LongType,
    NestedField,
    StringType,
    TimestamptzType,
)

ROOT = Path(__file__).resolve().parents[2]
STREAM_TABLES = {"commerce.order_events_raw"}
DEFAULT_LAKEHOUSE = "https://control.lakehouse.dxa.io.vn"
CHUNK_ROWS = 500_000
# Cloudflare chặn chữ ký mặc định "Python-urllib" (lỗi 1010) → luôn gửi user-agent riêng.
USER_AGENT = "dxa-sample-data-loader/0.1"


def iceberg_type(t: str):
    if t == "string" or t == "json":
        return StringType()
    if t == "date":
        return DateType()
    if t == "timestamp":
        return TimestamptzType()
    if t == "double":
        return DoubleType()
    if t == "bigint":
        return LongType()
    if t == "boolean":
        return BooleanType()
    if t.startswith("decimal(") and t.endswith(")"):
        p, s = (int(x) for x in t[8:-1].split(","))
        return DecimalType(p, s)
    raise ValueError(f"kiểu cột chưa hỗ trợ: {t}")


def arrow_type(t: str) -> pa.DataType:
    if t == "string" or t == "json":
        return pa.string()
    if t == "date":
        return pa.date32()
    if t == "timestamp":
        return pa.timestamp("us", tz="UTC")
    if t == "double":
        return pa.float64()
    if t == "bigint":
        return pa.int64()
    if t == "boolean":
        return pa.bool_()
    if t.startswith("decimal("):
        p, s = (int(x) for x in t[8:-1].split(","))
        return pa.decimal128(p, s)
    raise ValueError(f"kiểu cột chưa hỗ trợ: {t}")


def iceberg_schema(columns: list[dict]) -> Schema:
    return Schema(
        *(
            NestedField(field_id=i + 1, name=c["name"], field_type=iceberg_type(c["type"]), required=False, doc=c.get("description"))
            for i, c in enumerate(columns)
        )
    )


def arrow_schema(columns: list[dict]) -> pa.Schema:
    return pa.schema([pa.field(c["name"], arrow_type(c["type"]), nullable=True) for c in columns])


def read_batches(csv_path: Path, columns: list[dict]):
    """Đọc CSV theo lô, ép kiểu đúng hợp đồng cột; ô rỗng = NULL (kể cả cột chuỗi)."""
    header = csv_path.open(encoding="utf-8").readline().rstrip("\n").split(",")
    names = [c["name"] for c in columns]
    if header != names:
        raise ValueError(f"{csv_path.name}: header CSV {header} khác hợp đồng cột {names}")
    reader = pacsv.open_csv(
        csv_path,
        read_options=pacsv.ReadOptions(block_size=64 << 20),
        convert_options=pacsv.ConvertOptions(
            column_types={c["name"]: arrow_type(c["type"]) for c in columns},
            strings_can_be_null=True,
            true_values=["true"],
            false_values=["false"],
        ),
    )
    target = arrow_schema(columns)
    buf: list[pa.RecordBatch] = []
    n = 0
    for batch in reader:
        buf.append(batch)
        n += batch.num_rows
        if n >= CHUNK_ROWS:
            yield pa.Table.from_batches(buf).cast(target)
            buf, n = [], 0
    if buf:
        yield pa.Table.from_batches(buf).cast(target)


def register(base: str, admin_token: str, org: str, product: dict, *, source_ref: str, cross_border_ref: str | None) -> tuple[str, str]:
    """Trả về (trạng thái, chi tiết): registered | exists | denied | error."""
    domain, slug = product["key"].split(".", 1)
    body = {
        "slug": slug,
        "schema": [
            {k: c[k] for k in ("name", "type", "description", "classification", "masking") if c.get(k) is not None}
            for c in product["columns"]
        ],
        "owner": product.get("owner"),
        "description": product.get("description"),
        "visibility": product.get("visibility"),
        "readiness_tier": product.get("readiness_tier"),
        "importance_class": product.get("importance_class"),
        "freshness_sla_sec": product.get("freshness_sla_sec"),
        "tags": ["sample-data", "synthetic"],
        "source_ref": source_ref,
        "loaded_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    if product.get("importance_class") == "important" and cross_border_ref:
        body["cross_border_ref"] = cross_border_ref
    req = urllib.request.Request(
        f"{base}/v1/orgs/{org}/domains/{domain}/tables",
        data=json.dumps({k: v for k, v in body.items() if v is not None}).encode(),
        headers={"authorization": f"Bearer {admin_token}", "content-type": "application/json", "user-agent": USER_AGENT},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return "registered", json.load(r).get("fqn", "")
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            j = json.loads(raw)
        except ValueError:
            j = {"error": raw.strip()[:200]}
        msg = str(j.get("error", "")) + (f" — {j['message']}" if j.get("message") else "")
        if e.code == 409 and "đã tồn tại" in msg:
            return "exists", msg
        if e.code in (409, 422) and j.get("error") in {
            "sovereign_backend_unavailable", "core_data_offshore", "cross_border_ref_required", "importance_class_required",
        }:
            return "denied", msg
        return "error", f"HTTP {e.code} {msg}"


def open_catalog(args) -> Catalog:
    if args.local:
        from pyiceberg.catalog.sql import SqlCatalog

        wh = Path(args.local).resolve()
        wh.mkdir(parents=True, exist_ok=True)
        return SqlCatalog("local", uri=f"sqlite:///{wh}/catalog.db", warehouse=f"file://{wh}")
    from pyiceberg.catalog.rest import RestCatalog

    token = os.environ.get("CF_R2_CATALOG_TOKEN")
    if not token:
        sys.exit("Thiếu CF_R2_CATALOG_TOKEN")
    if not (args.catalog_uri and args.warehouse):
        sys.exit("Thiếu --catalog-uri / --warehouse (lấy từ GET /v1/orgs/:org của control-plane)")
    return RestCatalog("basin", uri=args.catalog_uri, warehouse=args.warehouse, token=token)


def write_table(catalog: Catalog, product: dict, csv_path: Path, replace: bool) -> int:
    domain, slug = product["key"].split(".", 1)
    try:
        catalog.create_namespace(domain)
    except NamespaceAlreadyExistsError:
        pass
    ident = (domain, slug)
    table = None
    try:
        table = catalog.load_table(ident)
    except NoSuchTableError:
        pass
    if table is not None and table.current_snapshot() is not None:
        if not replace:
            return -1  # đã có dữ liệu, bỏ qua (chạy lại an toàn)
        catalog.purge_table(ident)
        table = None
    if table is None:
        table = catalog.create_table(ident, schema=iceberg_schema(product["columns"]), properties={"comment": product.get("description", "")})
    rows = 0
    for chunk in read_batches(csv_path, product["columns"]):
        table.append(chunk)
        rows += chunk.num_rows
    return rows


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--size", default="s", help="thư mục out/<size> (mặc định s)")
    ap.add_argument("--out", help="thư mục bộ dữ liệu (mặc định out/<size>)")
    ap.add_argument("--org", default="acme-vn")
    ap.add_argument("--lakehouse", default=DEFAULT_LAKEHOUSE)
    ap.add_argument("--catalog-uri")
    ap.add_argument("--warehouse")
    ap.add_argument("--cross-border-ref", default="DEMO-SYNTHETIC-ACME-VN", help="mã ghi cho bảng important (dữ liệu giả lập)")
    ap.add_argument("--only", nargs="*", help="chỉ nạp các key domain.product này")
    ap.add_argument("--replace", action="store_true", help="xoá và ghi lại bảng đã có dữ liệu")
    ap.add_argument("--local", help="chạy thử với Catalog SQLite cục bộ tại thư mục này (mặc định không đăng ký, không gọi mạng)")
    ap.add_argument("--register", action="store_true", help="vẫn đăng ký với --lakehouse khi chạy --local (thử với control-plane cục bộ)")
    args = ap.parse_args()

    out = Path(args.out) if args.out else ROOT / "out" / args.size
    catalog_doc = json.loads((out / "catalog.json").read_text(encoding="utf-8"))
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    source_ref = f"dxa-sample-data@{version} seed {manifest['seed']} scale {manifest['scale']}"
    do_register = not args.local or args.register
    admin_token = os.environ.get("LAKEHOUSE_ADMIN_TOKEN")
    if do_register and not admin_token:
        sys.exit("Thiếu LAKEHOUSE_ADMIN_TOKEN")

    catalog = open_catalog(args)
    products = [p for p in catalog_doc["products"] if p["key"] not in STREAM_TABLES]
    if args.only:
        products = [p for p in products if p["key"] in set(args.only)]

    summary: list[tuple[str, str, str]] = []
    for p in products:
        domain, slug = p["key"].split(".", 1)
        csv_path = out / "data" / domain / f"{slug}.csv"
        if do_register:
            status, detail = register(args.lakehouse, admin_token, args.org, p, source_ref=source_ref, cross_border_ref=args.cross_border_ref)
            if status in ("denied", "error"):
                summary.append((p["key"], status, detail))
                print(f"  ✗ {p['key']}: {status} {detail}", flush=True)
                continue
        rows = write_table(catalog, p, csv_path, args.replace)
        state = "skipped (đã có dữ liệu)" if rows < 0 else f"{rows} dòng"
        summary.append((p["key"], "ok", state))
        print(f"  ✓ {p['key']}: {state}", flush=True)

    ok = sum(1 for _, s, _ in summary if s == "ok")
    denied = [k for k, s, _ in summary if s == "denied"]
    errors = [k for k, s, _ in summary if s == "error"]
    print(f"\n{ok} bảng nạp/đã có, {len(denied)} bị chính sách chặn {denied}, {len(errors)} lỗi {errors}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
