export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;

/** Khoá bảng: `<domain>.<data product>` (bỏ tiền tố org). FQN đầy đủ = `<org>.<domain>.<product>`. */
export type Dataset = Record<string, Row[]>;

export interface GenerateOptions {
  seed: number;
  /** Hệ số cỡ: 1 = cỡ S (khớp dxa-analytics). */
  scale: number;
}

export const ORG = "acme-vn";
export const DEFAULT_SEED = 20261211;
export const SCALES: Record<string, number> = { s: 1, m: 20 };
