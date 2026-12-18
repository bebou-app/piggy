import type { Currency } from "@/engine/data";

export const money = (value: number, currency: Currency) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);

/** €1,234,567 → €1.2M : for axis ticks. */
export const shortMoney = (value: number, currency: Currency) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value);

export const percent = (fraction: number, digits = 0) =>
  new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: digits, signDisplay: "exceptZero" }).format(fraction);

export const plainPercent = (fraction: number, digits = 0) =>
  new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: digits }).format(fraction);

export const multiple = (x: number) => "×" + new Intl.NumberFormat("en-US", { maximumFractionDigits: x < 10 ? 2 : 1 }).format(x);

export const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
