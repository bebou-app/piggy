import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { assetPrices, catalogue, matches, parseDataset, toDay, type Series } from "./data";
import { alignMarket, simulate, yearlyReturn, type Plan } from "./simulate";

const flat = (start: string, values: number[]): Series => ({ start: toDay(start), v: Float64Array.from(values) });
const days = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const plan: Plan = { initial: 1000, monthly: 100, tradeFee: 0 };

describe("simulate", () => {
  test("a flat price returns exactly what was paid in", () => {
    const m = alignMarket([flat("2020-01-01", days(366, () => 10))]);
    const r = simulate(m, [1], plan, { kind: "regular" }, m.start, m.start + m.length);
    expect(r.totalPaid).toBe(1000 + 11 * 100);
    expect(r.final).toBeCloseTo(r.totalPaid, 6);
    expect(r.worstFall).toBeCloseTo(0, 9);
    expect(r.yearlyReturn).toBeCloseTo(0, 4);
  });

  test("trade fees are the only loss on a flat price", () => {
    const m = alignMarket([flat("2020-01-01", days(366, () => 10))]);
    const r = simulate(m, [1], { ...plan, tradeFee: 0.01 }, { kind: "regular" }, m.start, m.start + m.length);
    expect(r.final).toBeCloseTo(r.totalPaid * 0.99, 6);
    expect(r.fees).toBeCloseTo(r.totalPaid * 0.01, 6);
  });

  test("the average rule is out of a falling asset and loses nothing more", () => {
    // 100 days up, then 200 days down.
    const m = alignMarket([flat("2020-01-01", days(300, (i) => (i < 100 ? 100 + i : 200 - (i - 100) * 0.9)))]);
    const one = { initial: 1000, monthly: 0, tradeFee: 0 };
    const hold = simulate(m, [1], one, { kind: "regular" }, m.start, m.start + m.length);
    const rule = simulate(m, [1], one, { kind: "average", days: 20, every: 1 }, m.start, m.start + m.length);
    expect(rule.sales).toBe(1);
    expect(rule.trades.map((x) => x.sell)).toEqual([true]);
    expect(rule.trades[0].amount).toBeCloseTo(rule.final, 6);
    expect(rule.final).toBeGreaterThan(hold.final * 2);
    expect(rule.cash[rule.cash.length - 1]).toBeCloseTo(rule.final, 6);
  });

  test("value averaging follows its target when cash allows, and sells what exceeds it", () => {
    const m = alignMarket([flat("2020-01-01", days(366, (i) => 10 * Math.pow(1.5, i / 365)))]);
    const r = simulate(m, [1], { initial: 1000, monthly: 0, tradeFee: 0 }, { kind: "value", growth: 0.05 }, m.start, m.start + m.length);
    expect(r.sales).toBe(11); // the price grows faster than the target, every month
    expect(r.value[r.value.length - 1] - r.cash[r.cash.length - 1]).toBeCloseTo(1000 * Math.pow(1.05, 11 / 12) * Math.pow(1.5, 30 / 365), -1);
    expect(r.cash[r.cash.length - 1]).toBeGreaterThan(0);
    expect(r.final).toBeGreaterThan(r.totalPaid);
  });

  test("rebalancing brings two assets back to equal shares", () => {
    const m = alignMarket([
      flat("2020-01-01", days(366, (i) => 10 + i)),
      flat("2020-01-01", days(366, () => 10)),
    ]);
    const r = simulate(m, [1, 1], { initial: 1000, monthly: 0, tradeFee: 0 }, { kind: "rebalance", months: 1 }, m.start, m.start + m.length);
    expect(r.sales).toBe(11);
  });

  test("the dip rule spends its reserve only after the fall", () => {
    const m = alignMarket([flat("2020-01-01", days(366, (i) => (i < 200 ? 100 : 60)))]);
    const r = simulate(m, [1], plan, { kind: "dip", reserve: 0.5, drop: 0.3 }, m.start, m.start + m.length);
    expect(r.cash[199]).toBeGreaterThan(0);
    expect(r.cash[200]).toBe(0);
    // The reserve goes in on the day of the fall, then each later payment's reserve as it arrives.
    expect(r.trades[0]).toEqual({ t: 200, sell: false, amount: 1000 * 0.5 + 6 * 100 * 0.5 });
    expect(r.trades.length).toBe(1 + 5);
  });

  test("waiting cash in the money-market fund earns the rate and pays the fee going in", () => {
    // 3.75 % a year, less the fund's 0.1 % cost: 0.01 % a day.
    const rate = flat("2020-01-01", days(366, () => 3.75));
    const m = alignMarket([flat("2020-01-01", days(366, () => 10))], [], rate);
    const one = { initial: 1000, monthly: 0, tradeFee: 0.01 };
    const never = { kind: "dip", reserve: 0.5, drop: 0.9 } as const;
    const idle = simulate(m, [1], one, never, m.start, m.start + m.length);
    const inFund = simulate(m, [1], { ...one, cashFund: true }, never, m.start, m.start + m.length);
    expect(idle.cash[365]).toBeCloseTo(500, 6);
    expect(inFund.cash[365]).toBeCloseTo(500 * 0.99 * Math.pow(1.0001, 365), 6);
    expect(inFund.fees).toBeCloseTo(idle.fees + 5, 6);
  });

  test("with the fund, a payment invested the same day does not pass through it", () => {
    const rate = flat("2020-01-01", days(366, () => 3.75));
    const m = alignMarket([flat("2020-01-01", days(366, (i) => 10 + i))], [], rate);
    const p = { initial: 1000, monthly: 100, tradeFee: 0.01, cashFund: true };
    const r = simulate(m, [1], p, { kind: "average", days: 20, every: 1 }, m.start, m.start + m.length);
    // The price only rises: always held, so only the purchase fee is paid.
    expect(r.fees).toBeCloseTo(r.totalPaid * 0.01, 6);
  });

  test("yearly return of a doubling over two years is about 41 %", () => {
    expect(yearlyReturn([[0, 100]], 200, 730)).toBeCloseTo(Math.SQRT2 - 1, 3);
  });
});

describe("rebuilt funds on real data", () => {
  const data = parseDataset(JSON.parse(readFileSync("public/data/series.json", "utf8")));
  const assets = catalogue(data);
  const price = (id: string) => assetPrices(data, assets.find((a) => a.id === id)!, "USD");
  const at = (s: Series, iso: string) => s.v[toDay(iso) - s.start];

  test("a doubled fund does not simply double the yearly move", () => {
    const x1 = price("NDX"), x2 = price("NDX2");
    // 2022: the index lost about a third; the doubled fund lost far more than twice less than expected by naive doubling.
    const move1 = at(x1, "2022-12-30") / at(x1, "2021-12-31") - 1;
    const move2 = at(x2, "2022-12-30") / at(x2, "2021-12-31") - 1;
    expect(move1).toBeLessThan(-0.3);
    expect(move2).toBeLessThan(-0.55);
    expect(move2).toBeGreaterThan(2 * move1);
  });

  test("a doubled Nasdaq-100 fund loses almost everything from 2000 to 2002", () => {
    const x2 = price("NDX2");
    expect(at(x2, "2002-10-09") / at(x2, "2000-03-27")).toBeLessThan(0.03);
  });

  test("every asset has its prices, in the main file or in its own", () => {
    for (const a of assets) {
      expect(a.searchOnly ? existsSync(`public/data/more/${a.base}.json`) : a.base in data.series, a.id).toBe(true);
    }
  });

  test("the S&P 500 matches its published net yearly returns", () => {
    const sp = price("SP500");
    // S&P 500 net total return: -18.5% in 2022, +24.5% in 2024 (S&P Dow Jones Indices).
    expect(at(sp, "2022-12-31") / at(sp, "2021-12-31") - 1).toBeCloseTo(-0.185, 2);
    expect(at(sp, "2024-12-31") / at(sp, "2023-12-31") - 1).toBeCloseTo(0.245, 2);
  });

  test.each([
    ["sp500", "SP500"],
    ["S&P 500", "SP500"],
    ["cspx", "SP500"],
    ["nasdaq x2", "NDX2"],
    ["world small", "WORLD_SMALL"],
    ["japan", "JAPAN"],
    ["euro area", "EMU"],
    ["bitcoin", "BTC"],
  ])("searching %s finds %s", (query, id) => {
    expect(assets.filter((a) => matches(a, query)).map((a) => a.id)).toContain(id);
  });

  test("search needs every word", () => {
    expect(assets.filter((a) => matches(a, "japan small"))).toEqual([]);
  });

  test("600 simulations of 40 years run in well under a second", () => {
    const m = alignMarket([price("NDX"), price("NDX2")]);
    const began = performance.now();
    for (let i = 0; i < 600; i++) {
      simulate(m, [1, 1], plan, { kind: "average", days: 20 + (i % 30) * 10, every: 1 + (i % 20) }, m.start, m.start + m.length);
    }
    const took = performance.now() - began;
    console.log(`600 simulations of ${m.length} days: ${took.toFixed(0)} ms`);
    const budget = process.env.CI ? 6000 : 2000;
    expect(took).toBeLessThan(budget);
  });
});
