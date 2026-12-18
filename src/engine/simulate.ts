// Replays a way of investing, day by day, on aligned price series.

import { DAY_MS, valueAt, type Series } from "./data";

export type Rule =
  /** Invest the monthly amount as it comes. */
  | { kind: "regular" }
  /** Hold an asset only while its price is above its average of the last `days` days. */
  | { kind: "average"; days: number; every: number }
  /** Steer the invested value along a target path growing by `growth` per year. */
  | { kind: "value"; growth: number }
  /** Regular investing, and every `months` months bring each asset back to its share. */
  | { kind: "rebalance"; months: number }
  /** Keep `reserve` of each payment aside and invest it all when the basket is `drop` below its peak. */
  | { kind: "dip"; reserve: number; drop: number };

export type Plan = {
  /** Paid in on the first day. */
  initial: number;
  /** Paid in on the first day of each following month. */
  monthly: number;
  /** Cost of each purchase or sale, as a fraction of the amount. */
  tradeFee: number;
  /**
   * Where money waits when a rule keeps it out of the market: left idle at
   * 0 %, or placed in a money-market fund. The fund earns the short-term
   * rate of the currency, and `tradeFee` is paid when money goes in and
   * again when it comes out.
   */
  cashFund?: boolean;
};

/** Yearly running cost of the money-market fund. */
const CASH_FUND_FEE = 0.001;

/** Prices of the basket on a common calendar: prices[asset][day - start]. */
export type Market = {
  start: number;
  length: number;
  prices: Float64Array[];
  /** Running sums of prices, for averages in constant time. */
  sums: Float64Array[];
  /** 1 on the first day of each month. */
  monthStart: Uint8Array;
  /**
   * Calendar days per trading day, per asset: 1 for an asset quoted every
   * day, 1.4 for one quoted five days a week. "200 days" means 200 trading
   * days, as in common usage.
   */
  stretch: number[];
  /** What one unit of money in the money-market fund earns each day (can be negative). */
  cashYield?: Float64Array;
};

/** `shortRate` is the short-term rate of the currency, in percent per year. */
export function alignMarket(series: Series[], sessionsPerWeek: number[] = [], shortRate?: Series): Market {
  const start = Math.max(...series.map((s) => s.start));
  const end = Math.min(...series.map((s) => s.start + s.v.length));
  const length = Math.max(0, end - start);
  const prices = series.map((s) => s.v.subarray(start - s.start, start - s.start + length));
  const sums = prices.map((p) => {
    const sum = new Float64Array(length + 1);
    for (let i = 0; i < length; i++) sum[i + 1] = sum[i] + p[i];
    return sum;
  });
  const monthStart = new Uint8Array(length);
  for (let i = 0; i < length; i++) monthStart[i] = new Date((start + i) * DAY_MS).getUTCDate() === 1 ? 1 : 0;
  const stretch = series.map((_, j) => 7 / (sessionsPerWeek[j] ?? 7));
  let cashYield: Float64Array | undefined;
  if (shortRate) {
    cashYield = new Float64Array(length);
    for (let i = 0; i < length; i++) cashYield[i] = (valueAt(shortRate, start + i) / 100 - CASH_FUND_FEE) / 365;
  }
  return { start, length, prices, sums, monthStart, stretch, cashYield };
}

export type Result = {
  /** First simulated day (days since 1970) and one entry per day after it. */
  from: number;
  value: Float64Array;
  paid: Float64Array;
  cash: Float64Array;
  /** Growth of one unit of money left in the portfolio: payments do not move it. */
  growth: Float64Array;
  purchases: number;
  sales: number;
  fees: number;
  /** Gains locked in by sales, minus losses (average cost method). */
  realised: number;
  final: number;
  totalPaid: number;
  /** Yearly return that turns the payments into the final value. */
  yearlyReturn: number;
  /** Largest fall of `growth` from an earlier peak, as a fraction. */
  worstFall: number;
  /** Lowest value compared with the money paid in at that time (-0.3 = 30 % under). */
  worstVersusPaid: number;
  /** Average share of the portfolio that was invested rather than in cash. */
  invested: number;
  /**
   * What the rule itself decided, beyond investing each payment: sales, and
   * purchases made from money it had kept aside. `t` indexes the arrays.
   */
  trades: Trade[];
};

export type Trade = { t: number; sell: boolean; amount: number };

export function simulate(market: Market, weights: number[], plan: Plan, rule: Rule, from: number, to: number): Result {
  const a = Math.max(from, market.start) - market.start;
  const b = Math.min(to, market.start + market.length) - market.start;
  const n = Math.max(0, b - a);
  const k = market.prices.length;
  const total = weights.reduce((s, w) => s + w, 0) || 1;
  const w = weights.map((x) => x / total);

  const value = new Float64Array(n);
  const paid = new Float64Array(n);
  const cashOut = new Float64Array(n);
  const growth = new Float64Array(n);
  const units = new Float64Array(k);
  const cost = new Float64Array(k); // money spent on the units still held
  // The "average" rule gives each asset its own pocket of cash.
  const pocket = new Float64Array(k);
  const holding = new Array<boolean>(k).fill(true);
  let cash = 0;
  let paidIn = 0;
  let purchases = 0, sales = 0, fees = 0, realised = 0;
  let target = 0; // value averaging
  let peak = 0; // dip rule: basket peak
  let months = 0;
  let investedSum = 0;
  const flows: [number, number][] = [];
  const trades: Trade[] = [];
  const note = (t: number, sell: boolean, amount: number) => {
    if (amount <= 0) return;
    const lastTrade = trades[trades.length - 1];
    if (lastTrade && lastTrade.t === t && lastTrade.sell === sell) lastTrade.amount += amount;
    else trades.push({ t, sell, amount });
  };
  // The "average" rule: assets sold and waiting to be bought back.
  const out = new Array<boolean>(k).fill(false);

  const buy = (j: number, amount: number, price: number) => {
    if (amount <= 0 || price <= 0) return;
    const fee = amount * plan.tradeFee;
    units[j] += (amount - fee) / price;
    cost[j] += amount;
    fees += fee;
    purchases++;
  };
  const sell = (j: number, amount: number, price: number): number => {
    const held = units[j] * price;
    if (amount <= 0 || held <= 0) return 0;
    const share = Math.min(1, amount / held);
    const fee = held * share * plan.tradeFee;
    realised += held * share - fee - cost[j] * share;
    cost[j] *= 1 - share;
    units[j] *= 1 - share;
    fees += fee;
    sales++;
    return held * share - fee;
  };
  // Money going into or out of the money-market fund pays the trade fee.
  const fund = plan.cashFund === true && market.cashYield !== undefined;
  const throughFund = (amount: number) => {
    if (!fund || amount <= 0) return amount;
    const fee = amount * plan.tradeFee;
    fees += fee;
    return amount - fee;
  };
  const investedValue = (i: number) => {
    let v = 0;
    for (let j = 0; j < k; j++) v += units[j] * market.prices[j][i];
    return v;
  };

  let previous = 0;
  let unit = 1;
  for (let i = a; i < b; i++) {
    const t = i - a;
    if (fund && t > 0) {
      const grow = 1 + market.cashYield![i];
      cash *= grow;
      for (let j = 0; j < k; j++) pocket[j] *= grow;
    }
    // Growth of the money already in, before today's payment.
    if (t > 0 && previous > 0) {
      let now = cash;
      for (let j = 0; j < k; j++) now += units[j] * market.prices[j][i] + pocket[j];
      unit *= now / previous;
    }

    const payDay = t === 0 || market.monthStart[i] === 1;
    let payment = 0;
    if (payDay) {
      payment = t === 0 ? plan.initial : plan.monthly;
      if (t > 0) months++;
      paidIn += payment;
      if (payment > 0) flows.push([t, payment]);
    }

    switch (rule.kind) {
      case "regular":
      case "rebalance": {
        if (payment > 0) for (let j = 0; j < k; j++) buy(j, payment * w[j], market.prices[j][i]);
        if (rule.kind === "rebalance" && payDay && t > 0 && months % rule.months === 0) {
          const all = investedValue(i);
          for (let j = 0; j < k; j++) {
            const excess = units[j] * market.prices[j][i] - all * w[j];
            if (excess > 0) {
              const got = sell(j, excess, market.prices[j][i]);
              cash += got;
              note(t, true, got);
            }
          }
          const spare = cash;
          cash = 0;
          const after = investedValue(i) + spare;
          let lacking = 0;
          const lack = new Array<number>(k);
          for (let j = 0; j < k; j++) {
            lack[j] = Math.max(0, after * w[j] - units[j] * market.prices[j][i]);
            lacking += lack[j];
          }
          for (let j = 0; j < k; j++) if (lacking > 0) buy(j, (spare * lack[j]) / lacking, market.prices[j][i]);
        }
        break;
      }
      case "average": {
        const check = t % rule.every === 0;
        for (let j = 0; j < k; j++) {
          const p = market.prices[j];
          const span = Math.round(rule.days * market.stretch[j]);
          if (check && i >= span + 1) {
            const average = (market.sums[j][i] - market.sums[j][i - span]) / span;
            holding[j] = p[i - 1] > average;
          }
          // Today's payment is invested directly when the asset is held; only waiting money goes through the fund.
          const incoming = payment * w[j];
          if (holding[j]) {
            const amount = incoming + throughFund(pocket[j]);
            pocket[j] = 0;
            if (amount > 0) {
              if (out[j]) note(t, false, amount);
              out[j] = false;
              buy(j, amount, p[i]);
            }
          } else {
            if (units[j] > 0) {
              const got = sell(j, Infinity, p[i]);
              pocket[j] += throughFund(got);
              out[j] = true;
              note(t, true, got);
            }
            pocket[j] += throughFund(incoming);
          }
        }
        break;
      }
      case "value": {
        if (payDay) {
          target = target * Math.pow(1 + rule.growth, 1 / 12) + payment;
          const gap = target - investedValue(i);
          if (gap > 0) {
            // Today's payment first, then the waiting money; what is left of the payment waits.
            const direct = Math.min(gap, payment);
            const keep = fund ? 1 - plan.tradeFee : 1;
            const take = Math.min(cash, (gap - direct) / keep);
            cash -= take;
            const spend = direct + throughFund(take);
            cash += throughFund(payment - direct);
            for (let j = 0; j < k; j++) buy(j, spend * w[j], market.prices[j][i]);
          } else {
            cash += throughFund(payment);
            const all = investedValue(i);
            for (let j = 0; j < k && gap < 0 && all > 0; j++) {
              const held = units[j] * market.prices[j][i];
              const got = sell(j, (-gap * held) / all, market.prices[j][i]);
              cash += throughFund(got);
              note(t, true, got);
            }
          }
        }
        break;
      }
      case "dip": {
        let basket = 0;
        for (let j = 0; j < k; j++) basket += (w[j] * market.prices[j][i]) / market.prices[j][a];
        peak = Math.max(peak, basket);
        if (basket <= peak * (1 - rule.drop)) {
          // In a fall: the whole payment and the whole reserve go in.
          const extra = payment * rule.reserve + throughFund(cash);
          cash = 0;
          const spend = payment * (1 - rule.reserve) + extra;
          if (spend > 0) for (let j = 0; j < k; j++) buy(j, spend * w[j], market.prices[j][i]);
          note(t, false, extra);
        } else if (payment > 0) {
          cash += throughFund(payment * rule.reserve);
          for (let j = 0; j < k; j++) buy(j, payment * (1 - rule.reserve) * w[j], market.prices[j][i]);
        }
        break;
      }
    }

    let idle = cash;
    for (let j = 0; j < k; j++) idle += pocket[j];
    const now = investedValue(i) + idle;
    value[t] = now;
    paid[t] = paidIn;
    cashOut[t] = idle;
    growth[t] = unit;
    previous = now;
    if (now > 0) investedSum += 1 - idle / now;
  }

  let worstFall = 0, high = 0, worstVersusPaid = 0;
  for (let t = 0; t < n; t++) {
    high = Math.max(high, growth[t]);
    worstFall = Math.max(worstFall, 1 - growth[t] / high);
    if (paid[t] > 0) worstVersusPaid = Math.min(worstVersusPaid, value[t] / paid[t] - 1);
  }
  const final = n > 0 ? value[n - 1] : 0;
  return {
    from: market.start + a,
    value, paid, cash: cashOut, growth,
    purchases, sales, fees, realised,
    final,
    totalPaid: paidIn,
    yearlyReturn: yearlyReturn(flows, final, n),
    worstFall,
    worstVersusPaid,
    invested: n > 0 ? investedSum / n : 0,
    trades,
  };
}

/** Yearly rate at which the payments, each from its own day, grow into `final`. */
export function yearlyReturn(flows: [number, number][], final: number, days: number): number {
  if (final <= 0 || flows.length === 0) return -1;
  const worth = (rate: number) => {
    let s = 0;
    for (const [t, amount] of flows) s += amount * Math.pow(1 + rate, (days - t) / 365);
    return s;
  };
  let lo = -0.99, hi = 10;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (worth(mid) > final) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}
