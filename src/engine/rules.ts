// The rules offered on screen: their names, colours, settings and ranges.

import type { Rule } from "./simulate";

export type RuleKind = Rule["kind"];

export type Setting = {
  key: string;
  label: string;
  /** Plain definition, shown on demand next to the label. */
  help: string;
  min: number;
  max: number;
  step: number;
  /** Values tried on the map of settings. */
  grid: number[];
  show: (v: number) => string;
};

export type RuleInfo = {
  kind: RuleKind;
  name: string;
  what: string;
  colour: string;
  settings: Setting[];
  defaults: Record<string, number>;
  build: (values: Record<string, number>) => Rule;
};

const range = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let x = from; x <= to + 1e-9; x += step) out.push(Math.round(x * 1000) / 1000);
  return out;
};
const days = (v: number) => `${v} d`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

export const RULES: RuleInfo[] = [
  {
    kind: "regular",
    name: "Regular investing",
    what: "Invest the money as soon as it arrives, never sell.",
    colour: "var(--s-regular)",
    settings: [],
    defaults: {},
    build: () => ({ kind: "regular" }),
  },
  {
    kind: "average",
    name: "Follow the average",
    what: "Hold an asset while its price is above its average of the last days; otherwise stay in cash.",
    colour: "var(--s-average)",
    settings: [
      { key: "days", label: "Average over", help: "How many trading days the average covers. Short: it follows the price closely and trades often. Long: it reacts late and trades rarely.", min: 20, max: 300, step: 5, grid: range(20, 300, 10), show: days },
      { key: "every", label: "Check every", help: "How often the rule compares the price with its average. Between two checks it does nothing, whatever the price does.", min: 1, max: 30, step: 1, grid: [1, 2, 3, 5, 7, 10, 14, 21, 30], show: days },
    ],
    defaults: { days: 200, every: 7 },
    build: (v) => ({ kind: "average", days: v.days, every: v.every }),
  },
  {
    kind: "value",
    name: "Target value",
    what: "Aim for a value that grows at a fixed pace: buy when below it, sell the excess when above it.",
    colour: "var(--s-value)",
    settings: [{ key: "growth", label: "Target growth per year", help: "The pace at which the target value rises, on top of your payments. Each month the rule buys what is missing to reach the target, or sells what exceeds it.", min: 0, max: 0.4, step: 0.01, grid: range(0, 0.4, 0.02), show: pct }],
    defaults: { growth: 0.08 },
    build: (v) => ({ kind: "value", growth: v.growth }),
  },
  {
    kind: "rebalance",
    name: "Rebalance",
    what: "Regular investing, and bring each asset back to its share of the basket at a fixed interval.",
    colour: "var(--s-rebalance)",
    settings: [{ key: "months", label: "Every", help: "How often each asset is brought back to its share of the basket, by selling what grew too much and buying what lagged.", min: 1, max: 24, step: 1, grid: range(1, 24, 1), show: (v) => `${v} mo` }],
    defaults: { months: 12 },
    build: (v) => ({ kind: "rebalance", months: v.months }),
  },
  {
    kind: "dip",
    name: "Buy the dips",
    what: "Keep part of each payment in reserve and invest it when the basket has fallen from its peak.",
    colour: "var(--s-dip)",
    settings: [
      { key: "drop", label: "Fall that triggers", help: "How far the basket must be under its highest value so far before the reserve is invested. 30% means: invest the reserve once the basket is 30% under its peak.", min: 0.05, max: 0.7, step: 0.05, grid: range(0.05, 0.7, 0.05), show: pct },
      { key: "reserve", label: "Share kept in reserve", help: "The part of each payment that is not invested right away. At 50% with 500 a month, 250 is invested at once and 250 waits. The whole reserve is invested in one go when the fall is reached.", min: 0.1, max: 0.9, step: 0.1, grid: range(0.1, 0.9, 0.1), show: pct },
    ],
    defaults: { drop: 0.3, reserve: 0.5 },
    build: (v) => ({ kind: "dip", drop: v.drop, reserve: v.reserve }),
  },
];

export const ruleInfo = (kind: RuleKind) => RULES.find((r) => r.kind === kind)!;
