import { Prisma } from "@prisma/client";

/** Round to piastres. Every store-cycle amount goes through this before it is stored or compared. */
export function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

/** Number from a Prisma Decimal, a number, a numeric string or null. */
export function toNumber(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return value;
  const n = Number(typeof value === "string" ? value : value.toString());
  return Number.isFinite(n) ? n : 0;
}

/** Amounts that differ by less than one piastre are equal. */
export function sameAmount(a: number, b: number): boolean {
  return Math.abs(round2(a) - round2(b)) < 0.005;
}

/** Short human number like ST-24-000123: prefix, 2-digit year, then a padded running number. */
export function documentNumber(prefix: string, running: number, at: Date = new Date()): string {
  const year = String(at.getFullYear()).slice(-2);
  return `${prefix}-${year}-${String(running).padStart(6, "0")}`;
}
