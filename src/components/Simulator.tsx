"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { assetPrices, catalogue, matches, parseDataset, parseSeries, toDay, toIso, type Asset, type Currency, type Dataset } from "@/engine/data";
import { RULES, ruleInfo, type RuleKind } from "@/engine/rules";
import { alignMarket, simulate, type Plan, type Result } from "@/engine/simulate";
import { longDate, money, multiple, percent, plainPercent, shortMoney } from "@/lib/format";
import { moodFor, Piggy } from "./Piggy";
import { SettingsMap, type Measure } from "./SettingsMap";
import { TimeChart, type Line, type Mark, type View } from "./TimeChart";

type Pick = { id: string; weight: number };

const MEASURES: Measure[] = [
  { key: "result", name: "Final value per 1 paid in", of: (r) => (r.totalPaid > 0 ? r.final / r.totalPaid : 0), show: multiple },
  { key: "yearly", name: "Return per year", of: (r) => r.yearlyReturn, show: (v) => percent(v, 1) },
  { key: "fall", name: "Worst fall", of: (r) => -r.worstFall, show: (v) => percent(v) },
  { key: "versus", name: "Worst point versus paid in", of: (r) => r.worstVersusPaid, show: (v) => percent(v) },
];

const REPLAY_MS = 10000;

const EVENTS = [
  ["1987-10-19", "1987 crash"],
  ["2000-03-10", "Dot-com bubble"],
  ["2008-09-15", "Lehman collapse"],
  ["2017-12-17", "Bitcoin peak"],
  ["2020-03-11", "Covid"],
  ["2022-01-03", "Rate hikes"],
].map(([iso, label]) => ({ day: toDay(iso), label }));

/** Eases a displayed number towards its new value, so figures roll instead of jumping. */
function useRolling(target: number, enabled: boolean) {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (!enabled) {
      current.current = target;
      return;
    }
    const start = current.current;
    const began = performance.now();
    let id = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 350);
      current.current = start + (target - start) * (1 - Math.pow(1 - t, 3));
      setShown(current.current);
      if (t < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [target, enabled]);
  return enabled ? shown : target;
}

export function Simulator() {
  const [data, setData] = useState<Dataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [currency, setCurrency] = useState<Currency>("EUR");
  const [basket, setBasket] = useState<Pick[]>([
    { id: "NDX2", weight: 25 },
    { id: "NDX", weight: 25 },
    { id: "WORLD2", weight: 25 },
    { id: "WORLD", weight: 25 },
  ]);
  const [plan, setPlan] = useState<Plan>({ initial: 0, monthly: 500, tradeFee: 0.002 });
  const [fromYear, setFromYear] = useState<number | null>(null);
  const [active, setActive] = useState<RuleKind[]>(["regular", "average"]);
  const [values, setValues] = useState<Record<string, Record<string, number>>>(
    Object.fromEntries(RULES.map((r) => [r.kind, r.defaults])),
  );
  const [log, setLog] = useState(false);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [mapRule, setMapRule] = useState<RuleKind>("average");
  const [measure, setMeasure] = useState(MEASURES[0]);
  const [split, setSplit] = useState(false);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [focus, setFocus] = useState<RuleKind | null>(null);
  const [zoom, setZoom] = useState<View | null>(null);
  const [watched, setWatched] = useState(0);
  const frame = useRef(0);

  useEffect(() => {
    fetch("/data/series.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((raw) => setData(parseDataset(raw)))
      .catch(() => setFailed(true));
  }, []);

  const assets = useMemo(() => (data ? catalogue(data) : []), [data]);
  const chosen = useMemo(
    () => basket.map((p) => assets.find((a) => a.id === p.id)).filter((a): a is Asset => Boolean(a)),
    [basket, assets],
  );
  const market = useMemo(
    () => (data && chosen.length ? alignMarket(
            chosen.map((a) => assetPrices(data, a, currency)),
            chosen.map((a) => (a.group === "Crypto" ? 7 : 5)),
            data.series[currency === "EUR" ? "EUR_RATE" : "USD_RATE"],
          ) : null),
    [data, chosen, currency],
  );
  const weights = useMemo(() => basket.map((p) => p.weight), [basket]);

  /** Adds an asset to the basket, first loading its prices when they are not in the main file. */
  const add = (a: Asset) => {
    const put = () => setBasket((b) => [...b, { id: a.id, weight: 25 }]);
    setLoadFailed(null);
    if (!data || a.base in data.series) return put();
    setLoading(a.id);
    fetch(`/data/more/${a.base}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((raw) => {
        setData((d) => d && { ...d, series: { ...d.series, [a.base]: parseSeries(raw) } });
        put();
      })
      .catch(() => setLoadFailed(a.name))
      .finally(() => setLoading(null));
  };

  const firstYear = market ? new Date(market.start * 86_400_000).getUTCFullYear() : 2000;
  const lastYear = market ? new Date((market.start + market.length) * 86_400_000).getUTCFullYear() - 1 : 2025;
  const year = Math.min(Math.max(fromYear ?? firstYear, firstYear), lastYear);
  const from = market ? Math.max(market.start, toDay(`${year}-01-01`)) : 0;
  const to = market ? market.start + market.length : 0;

  const results = useMemo(() => {
    const out = new Map<RuleKind, Result>();
    if (!market || weights.every((w) => w === 0)) return out;
    for (const kind of active) out.set(kind, simulate(market, weights, plan, ruleInfo(kind).build(values[kind]), from, to));
    return out;
  }, [market, weights, plan, active, values, from, to]);

  const first = results.values().next().value as Result | undefined;
  const length = first?.value.length ?? 0;
  const shown = playhead === null ? length : Math.max(1, Math.floor(playhead * length));
  const leadKind = focus && results.has(focus) ? focus : active.find((k) => results.has(k));
  const lead = leadKind ? results.get(leadKind) : undefined;
  const heroIndex = Math.max(0, Math.min(shown, lead?.value.length ?? 1) - 1);
  const hero = useRolling(lead ? lead.value[heroIndex] : 0, playhead === null);

  const play = () => {
    cancelAnimationFrame(frame.current);
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / REPLAY_MS);
      setPlayhead(t < 1 ? t : null);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const valueLines: Line[] = useMemo(() => {
    const lines: Line[] = [];
    for (const kind of active) {
      const r = results.get(kind);
      if (r) lines.push({ key: kind, label: ruleInfo(kind).name, colour: ruleInfo(kind).colour, values: r.value });
    }
    const paid = results.get(active[0]);
    if (paid) lines.push({ key: "paid", label: "Total paid in", colour: "var(--muted)", values: paid.paid, dashed: true });
    return lines;
  }, [active, results]);

  const fallLines: Line[] = useMemo(
    () =>
      active.flatMap((kind) => {
        const r = results.get(kind);
        if (!r) return [];
        const fall = new Float64Array(r.growth.length);
        let high = 0;
        for (let i = 0; i < fall.length; i++) {
          high = Math.max(high, r.growth[i]);
          fall[i] = high > 0 ? r.growth[i] / high - 1 : 0;
        }
        return [{ key: kind, label: ruleInfo(kind).name, colour: ruleInfo(kind).colour, values: fall }];
      }),
    [active, results],
  );

  // What "Follow the average" looks at: one asset's price and the average it is compared with.
  const watchedAsset = Math.min(watched, chosen.length - 1);
  const averageDays = values.average.days;
  const watchLines: Line[] = useMemo(() => {
    if (!market || !active.includes("average") || watchedAsset < 0) return [];
    const a = from - market.start;
    const n = to - from;
    const prices = market.prices[watchedAsset];
    const sums = market.sums[watchedAsset];
    const span = Math.round(averageDays * market.stretch[watchedAsset]);
    const price = prices.slice(a, a + n);
    const average = new Float64Array(n).fill(NaN);
    for (let t = 0; t < n; t++) {
      const i = a + t + 1; // the average of the `span` days ending today
      if (i >= span) average[t] = (sums[i] - sums[i - span]) / span;
    }
    const colour = ruleInfo("average").colour;
    return [
      { key: "price", label: "Price", colour, values: price },
      { key: "average", label: `Average over ${averageDays} d`, colour, values: average, dashed: true },
    ];
  }, [market, active, watchedAsset, averageDays, from, to]);

  const toggle = (kind: RuleKind) =>
    setActive((now) => (now.includes(kind) ? (now.length > 1 ? now.filter((k) => k !== kind) : now) : RULES.map((r) => r.kind).filter((k) => k === kind || now.includes(k))));
  const setValue = (kind: RuleKind, key: string, v: number) => setValues((now) => ({ ...now, [kind]: { ...now[kind], [key]: v } }));

  if (failed) return <p className="p-8 text-ink2">Prices could not be loaded. Reload the page.</p>;
  if (!data || !market) return <p className="p-8 text-muted">Loading prices…</p>;

  const limiting = chosen.reduce((latest, a) => (data.series[a.base].start > data.series[latest.base].start ? a : latest), chosen[0]);
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  // The map offers only the rules that are switched on and have settings.
  const mapChoices = RULES.filter((r) => r.settings.length > 0 && active.includes(r.kind));
  const mapKind = mapChoices.some((r) => r.kind === mapRule) ? mapRule : mapChoices[0]?.kind;
  const mapInfo = mapKind ? ruleInfo(mapKind) : null;
  const middle = Math.floor((from + to) / 2);
  const at = Math.max(0, shown - 1);
  const leadFall = fallLines.find((l) => l.key === leadKind)?.values[at] ?? 0;
  // A zoom kept from a longer period would point past the end.
  const view = zoom && zoom[1] <= length - 1 ? zoom : null;
  // What a mark says on hover; `times` is empty for one order, " in 12 orders" for a group.
  const says: Record<string, (sell: boolean, amount: string, times: string) => string> = {
    average: (sell, amount, times) => (sell ? `Sold ${amount}${times}: price under its average` : `Bought back ${amount}${times}: price above its average`),
    value: (_, amount, times) => `Sold ${amount}${times} above the target`,
    rebalance: (_, amount, times) => `Rebalanced${times}: ${amount} moved`,
    dip: (_, amount, times) => `Reserve invested${times}: ${amount}`,
  };
  const marks = active.flatMap((kind) => {
    const r = results.get(kind);
    if (!r || !says[kind]) return [];
    const points: Mark[] = r.trades.map((x) => ({ i: x.t, sell: x.sell, amount: x.amount }));
    const describe = (sell: boolean, amount: number, count: number) => says[kind](sell, money(amount, currency), count > 1 ? ` in ${count} orders` : "");
    return [{ line: kind, points, describe }];
  });
  const mood = moodFor(-leadFall, lead && lead.paid[at] > 0 ? lead.value[at] / lead.paid[at] : 1);
  const since = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(from * 86_400_000));

  return (
    <div className="mx-auto max-w-[1480px] px-4 py-6 sm:px-6 lg:px-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="flex items-center gap-3 text-3xl font-extrabold leading-none tracking-tight">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/favicon.svg" alt="" width={44} height={44} />
          Piggy
        </h1>
        <div className="flex flex-wrap items-center gap-4">
          <nav className="flex items-center gap-4" aria-label="Links">
            <a
              href="https://bebou.app"
              className="text-[13px] font-medium text-muted transition-colors hover:text-pink"
            >
              bebou.app
            </a>
            <a
              href="https://x.com/pierre_paci"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[13px] font-medium text-muted transition-colors hover:text-pink"
            >
              @pierre_paci
            </a>
          </nav>
          <Segmented
            label="Currency"
            options={[["EUR", "€"], ["USD", "$"]]}
            value={currency}
            onChange={(v) => setCurrency(v as Currency)}
          />
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="order-2 space-y-8 lg:order-1">
          <section>
            <h2 className="mb-3 text-[13px] font-medium text-muted">Basket</h2>
            <ul className="space-y-3">
              {basket.map((p, i) => {
                const asset = assets.find((a) => a.id === p.id)!;
                return (
                  <li key={p.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <label htmlFor={`w-${p.id}`} className="truncate text-[15px]">
                        {asset.name}
                        {asset.like && <span className="ml-1.5 text-[12px] text-muted">like {asset.like}</span>}
                        {(asset.leverage !== 1 || asset.note) && <Help text={assetHelp(asset)} />}
                      </label>
                      <span className="flex items-center gap-2">
                        <span className="tabular text-[13px] text-ink2">{plainPercent(p.weight / totalWeight)}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${asset.name}`}
                          disabled={basket.length === 1}
                          onClick={() => setBasket((b) => b.filter((_, j) => j !== i))}
                          className="h-6 w-6 rounded text-muted hover:bg-hover hover:text-ink disabled:opacity-30"
                        >
                          ×
                        </button>
                      </span>
                    </div>
                    <input
                      id={`w-${p.id}`}
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={p.weight}
                      onChange={(e) => setBasket((b) => b.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) } : x)))}
                    />
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              aria-expanded={picking}
              onClick={() => setPicking((v) => !v)}
              className="mt-3 rounded-full bg-soft px-4 py-1.5 text-[14px] font-medium hover:brightness-95"
            >
              {picking ? "Close the list" : "Add an asset"}
            </button>
            {picking && (
              <div className="mt-3 space-y-3">
                <input
                  type="search"
                  autoFocus
                  aria-label="Search assets"
                  placeholder="Search, e.g. Japan or CSPX"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-xl bg-soft px-3 py-1.5 text-[15px] text-ink placeholder:text-muted"
                />
                {query.trim() ? (
                  <AssetChips
                    assets={assets.filter((a) => matches(a, query) && !basket.some((p) => p.id === a.id))}
                    loading={loading}
                    onPick={add}
                    empty="Nothing found."
                  />
                ) : (
                  (["Stocks", "Crypto"] as const).map((group) => (
                    <div key={group}>
                      <div className="mb-1.5 text-[12px] text-muted">{group}</div>
                      <AssetChips
                        assets={assets.filter((a) => a.group === group && !a.searchOnly && !basket.some((p) => p.id === a.id))}
                        loading={loading}
                        onPick={add}
                      />
                    </div>
                  ))
                )}
                {loadFailed && <p className="text-[13px] text-pink">Could not load {loadFailed}. Try again.</p>}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-[13px] font-medium text-muted">Payments</h2>
            <div className="grid grid-cols-2 gap-3">
              <Amount label="Every month" value={plan.monthly} currency={currency} onChange={(v) => setPlan((p) => ({ ...p, monthly: v }))} />
              <Amount label="At the start" value={plan.initial} currency={currency} onChange={(v) => setPlan((p) => ({ ...p, initial: v }))} />
            </div>
            <Slider
              label="Fee per purchase or sale"
              help="What the broker or platform takes on each order, as a share of the amount. It is paid on every purchase and every sale a rule makes."
              shown={plainPercent(plan.tradeFee, 2)}
              min={0}
              max={0.01}
              step={0.0005}
              value={plan.tradeFee}
              onChange={(v) => setPlan((p) => ({ ...p, tradeFee: v }))}
            />
            <div className="mt-3 text-[13px] text-ink2">
              Money waiting to be invested
              <Help text="Some rules keep money out of the market for a while: after a sale, or as a reserve. A money-market fund lends that money for very short periods and earns about the central bank's rate." />
            </div>
            <div className="mt-1">
              <Segmented
                label="Money waiting to be invested"
                options={[["idle", "Idle"], ["fund", "Money-market fund"]]}
                value={plan.cashFund ? "fund" : "idle"}
                onChange={(v) => setPlan((p) => ({ ...p, cashFund: v === "fund" }))}
              />
            </div>
            <p className="mt-1 text-[12px] leading-snug text-muted">
              {plan.cashFund
                ? `It earns the short-term rate in ${currency === "EUR" ? "euros" : "dollars"}, which has been negative at times. The fee is paid going in and coming out.`
                : "It earns nothing while it waits."}
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-[13px] font-medium text-muted">Period</h2>
            <Slider label="Since" shown={since} min={firstYear} max={lastYear} step={1} value={year} onChange={setFromYear} />
            <p className="mt-1 text-[12px] leading-snug text-muted">
              The basket shares its history from {longDate(toIso(market.start))}
              {chosen.length > 1 && <>, limited by {limiting.name}</>}.
            </p>
          </section>
        </aside>

        <main className="order-1 min-w-0 space-y-10 lg:order-2">
          <section>
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
              {lead && (
                <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                  <Piggy mood={mood} className="h-14 w-14 sm:h-[72px] sm:w-[72px]" />
                  <div className="min-w-0">
                  <p className="text-[13px] text-ink2">
                    <span className="tabular">{money(lead.paid[at], currency)}</span> paid in since {since},{" "}
                    {playhead === null ? "today" : `on ${longDate(toIso(lead.from + at))}`}
                  </p>
                  <p className="hero tabular" style={{ color: focus ? ruleInfo(focus).colour : undefined }}>{money(hero, currency)}</p>
                  <p className="mt-1 text-[13px] text-ink2 tabular">
                    {ruleInfo(leadKind!).name}: {multiple(lead.paid[at] > 0 ? lead.value[at] / lead.paid[at] : 0)} the money paid in
                    {playhead === null && <>, {percent(lead.yearlyReturn, 1)} per year, worst fall {percent(-lead.worstFall)}</>}
                  </p>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2 pb-2">
                <button type="button" onClick={play} className="rounded-full bg-sun px-5 py-2 text-[15px] font-bold text-[#2B1A10] hover:brightness-95">
                  {playhead === null ? "Replay" : "Restart"}
                </button>
                {view && (
                  <button type="button" onClick={() => setZoom(null)} className="rounded-full bg-soft px-4 py-2 text-[13px] font-medium hover:brightness-95">
                    Show all
                  </button>
                )}
                <Segmented
                  label="Scale"
                  options={[["linear", "Linear"], ["log", "Multiples"]]}
                  value={log ? "log" : "linear"}
                  onChange={(v) => setLog(v === "log")}
                />
              </div>
            </div>

            <div className="mt-4">
              <TimeChart
                from={from}
                lines={valueLines}
                upto={shown}
                log={log}
                size="h-[380px] sm:h-[480px] xl:h-[560px]"
                marks={marks}
                view={view}
                onView={setZoom}
                format={(v) => money(v, currency)}
                tick={(v) => shortMoney(v, currency)}
                label="Portfolio value over time for each chosen rule, and total paid in"
                emphasis={focus}
                area
                markers={EVENTS}
              />
              <label className="mt-1 block pr-[68px]">
                <span className="sr-only">Move through time</span>
                <input
                  type="range"
                  min={1}
                  max={length}
                  step={1}
                  value={shown}
                  onChange={(e) => {
                    cancelAnimationFrame(frame.current);
                    const v = Number(e.target.value);
                    setPlayhead(v >= length ? null : v / length);
                  }}
                />
              </label>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-[13px] font-medium text-muted">Rules</h2>
            <div className="grid gap-x-6 gap-y-1 xl:grid-cols-2">
              {RULES.map((rule) => {
                const on = active.includes(rule.kind);
                const r = results.get(rule.kind);
                return (
                  <div
                    key={rule.kind}
                    className="border-t border-line py-3"
                    style={{ ["--accent" as string]: rule.colour }}
                    onPointerEnter={() => on && setFocus(rule.kind)}
                    onPointerLeave={() => setFocus(null)}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={rule.name}
                        onClick={() => toggle(rule.kind)}
                        className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-[3px]"
                        style={{ borderColor: rule.colour, background: on ? rule.colour : "transparent" }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <button type="button" onClick={() => toggle(rule.kind)} className="text-left text-[15px] font-medium">
                            {rule.name}
                          </button>
                          {r && <span className="tabular text-[15px]">{money(r.value[Math.min(at, r.value.length - 1)], currency)}</span>}
                        </div>
                        <p className="text-[13px] leading-snug text-ink2">
                          {rule.what}
                          {on && rule.kind === "dip" && r && (
                            <>
                              {" "}
                              <svg width="12" height="10" viewBox="-6 0 12 10" className="inline align-baseline" aria-hidden="true">
                                <path d="M0,0l6,10h-12Z" fill={rule.colour} />
                              </svg>{" "}
                              marks each of the {r.trades.length} days the reserve was invested.{" "}
                              {money(r.cash[Math.min(at, r.cash.length - 1)], currency)} is waiting in reserve {playhead === null ? "today" : "at that date"}.
                            </>
                          )}
                        </p>
                        {on &&
                          rule.settings.map((s) => (
                            <Slider
                              key={s.key}
                              label={s.label}
                              help={s.help}
                              shown={s.show(values[rule.kind][s.key])}
                              min={s.min}
                              max={s.max}
                              step={s.step}
                              value={values[rule.kind][s.key]}
                              onChange={(v) => setValue(rule.kind, s.key, v)}
                            />
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-[13px] font-medium text-muted">Results over the whole period</h2>
            <div className="max-lg:overflow-x-auto max-lg:pb-24">
              <table className="w-full min-w-[640px] text-[14px]">
                <thead>
                  <tr className="text-left text-[12px] text-muted">
                    <th className="pb-2 font-normal">Rule</th>
                    <th className="pb-2 text-right font-normal">Final value</th>
                    <th className="pb-2 text-right font-normal">Per 1 paid in<Help side="right" text="The final value divided by all the money paid in. ×2 means the money doubled." /></th>
                    <th className="pb-2 text-right font-normal">Per year<Help side="right" text="The yearly rate that turns every payment, each from its own date, into the final value. It allows a comparison with a savings account." /></th>
                    <th className="pb-2 text-right font-normal">Worst fall<Help side="right" text="The largest drop from an earlier high, leaving payments aside. It tells how much pain the rule went through." /></th>
                    <th className="pb-2 text-right font-normal">Worst point versus paid in<Help side="right" text="The lowest the portfolio went compared with the money paid in so far. -30% means it was worth 30% less than what you had put in." /></th>
                    <th className="pb-2 text-right font-normal">Sales<Help side="right" text="The number of sell orders the rule placed. Each one pays the fee, and in real life a sale can be taxed." /></th>
                    <th className="pb-2 text-right font-normal">Time invested<Help side="right" text="The average share of the portfolio that was in the market rather than waiting in cash." /></th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {active.map((kind) => {
                    const r = results.get(kind);
                    if (!r) return null;
                    return (
                      <tr key={kind} className="border-t border-line">
                        <td className="py-2">
                          <span className="mr-2 inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: ruleInfo(kind).colour }} />
                          {ruleInfo(kind).name}
                        </td>
                        <td className="py-2 text-right font-medium">{money(r.final, currency)}</td>
                        <td className="py-2 text-right">{multiple(r.totalPaid > 0 ? r.final / r.totalPaid : 0)}</td>
                        <td className="py-2 text-right">{percent(r.yearlyReturn, 1)}</td>
                        <td className="py-2 text-right">{percent(-r.worstFall)}</td>
                        <td className="py-2 text-right">{percent(r.worstVersusPaid)}</td>
                        <td className="py-2 text-right">{r.sales}</td>
                        <td className="py-2 text-right">{plainPercent(r.invested)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-1 text-[13px] font-medium text-muted">Falls from the peak</h2>
            <TimeChart
              from={from}
              lines={fallLines}
              upto={shown}
              size="h-[180px]"
              emphasis={focus}
              view={view}
              onView={setZoom}
              format={(v) => percent(v)}
              tick={(v) => percent(v)}
              label="Fall of each rule from its earlier peak"
            />
          </section>

          {watchLines.length > 0 && (
            <section>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[13px] font-medium text-muted">Follow the average: the price and the average it watches</h2>
                {chosen.length > 1 && (
                  <Segmented
                    label="Asset"
                    options={chosen.map((asset, j) => [String(j), asset.name])}
                    value={String(watchedAsset)}
                    onChange={(v) => setWatched(Number(v))}
                  />
                )}
              </div>
              <TimeChart
                from={from}
                lines={watchLines}
                upto={shown}
                log={log}
                size="h-[240px]"
                format={(v) => money(v, currency)}
                tick={(v) => shortMoney(v, currency)}
                label={`Price of ${chosen[watchedAsset].name} and its average over ${averageDays} trading days`}
                view={view}
                onView={setZoom}
              />
              <p className="mt-1 text-[12px] text-muted">
                The rule holds {chosen[watchedAsset].name} while the solid line is above the dashed one, and sells when it goes under. Each asset of the basket is
                followed this way, on its own price.
              </p>
            </section>
          )}

          {mapInfo && mapKind && (
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[13px] font-medium text-muted">Map of settings</h2>
              <div className="flex flex-wrap items-center gap-3">
                <Segmented
                  label="Rule"
                  options={mapChoices.map((r) => [r.kind, r.name])}
                  value={mapKind}
                  onChange={(v) => setMapRule(v as RuleKind)}
                />
                <label className="flex items-center gap-2 text-[13px] text-ink2">
                  Measure
                  <select
                    value={measure.key}
                    onChange={(e) => setMeasure(MEASURES.find((m) => m.key === e.target.value)!)}
                    className="rounded-full bg-soft px-3 py-1 text-[13px] text-ink"
                  >
                    {MEASURES.map((m) => (
                      <option key={m.key} value={m.key}>{m.name}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-[13px] text-ink2">
                  <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
                  Split the period in two
                </label>
              </div>
            </div>
            <div className={`grid gap-8 ${split ? "xl:grid-cols-2" : ""}`}>
              {(split
                ? [
                    { title: `${toIso(from).slice(0, 4)} to ${toIso(middle).slice(0, 4)}`, a: from, b: middle },
                    { title: `${toIso(middle).slice(0, 4)} to ${toIso(to - 1).slice(0, 4)}`, a: middle, b: to },
                  ]
                : [{ title: `${toIso(from).slice(0, 4)} to ${toIso(to - 1).slice(0, 4)}`, a: from, b: to }]
              ).map((part) => (
                <SettingsMap
                  key={part.title}
                  title={part.title}
                  rule={mapInfo}
                  market={market}
                  weights={weights}
                  plan={plan}
                  from={part.a}
                  to={part.b}
                  measure={measure}
                  current={values[mapKind]}
                  onPick={(v) => {
                    setValues((now) => ({ ...now, [mapKind]: { ...now[mapKind], ...v } }));
                  }}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-ink2">
              <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: "var(--better)" }} />Better than regular investing</span>
              <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: "var(--even)" }} />Same</span>
              <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: "var(--worse)" }} />Worse</span>
              <span className="text-muted">A lone good setting surrounded by red is luck. Click a cell to apply it.</span>
            </div>
          </section>
          )}

          <footer className="border-t border-line pt-4 text-[12px] leading-relaxed text-muted">
            Prices up to {longDate(data.updated)}. Index funds are rebuilt from the index, their yearly fee and, for leveraged ones, the cost of borrowing: they
            approach the real funds without matching them exactly. The Nasdaq-100 excludes dividends. Sources: US Federal Reserve, MSCI, Binance, Kraken. This
            simulator replays the past; it predicts nothing and is not investment advice.
          </footer>
        </main>
      </div>
    </div>
  );
}

function Segmented({ label, options, value, onChange }: { label: string; options: string[][]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap rounded-full bg-soft p-1">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`rounded-full px-3 py-1 text-[13px] ${value === key ? "bg-panel font-semibold text-ink shadow-sm" : "text-ink2"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function assetHelp(asset: Asset): string {
  const leverage =
    asset.leverage < 0
      ? "An inverse fund: each day it moves the opposite way to the index. Over months the result is not simply the opposite of the index."
      : asset.leverage > 1
        ? `A leveraged fund: each day it moves ${asset.leverage} times as much as the index, up and down. Over months the result is not simply ${asset.leverage} times the index: swings wear it down.`
        : "";
  return [leverage, asset.note].filter(Boolean).join(" ");
}

function AssetChips({ assets, loading, onPick, empty }: { assets: Asset[]; loading: string | null; onPick: (a: Asset) => void; empty?: string }) {
  if (!assets.length) return empty ? <p className="text-[13px] text-muted">{empty}</p> : null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {assets.map((a) => (
        <button
          key={a.id}
          type="button"
          disabled={loading !== null}
          onClick={() => onPick(a)}
          className="rounded-full bg-soft px-3 py-1 text-[13px] hover:brightness-95 disabled:opacity-60"
        >
          {loading === a.id ? `Loading ${a.name}…` : a.name}
        </button>
      ))}
    </div>
  );
}

/** A small "?" next to a term: its plain definition on hover, focus or tap. */
function Help({ text, side = "left" }: { text: string; side?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label="What does this mean?"
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
        className="ml-1 h-4 w-4 rounded-full bg-soft text-[10px] font-bold leading-4 text-muted hover:text-ink"
      >
        ?
      </button>
      {open && (
        <span
          role="tooltip"
          className={`absolute top-5 z-20 block w-60 rounded-2xl border border-line bg-panel px-3 py-2 text-left text-[12px] font-normal leading-snug text-ink2 shadow-sm ${side === "left" ? "left-0" : "right-0"}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}

function Slider({ label, help, shown, min, max, step, value, onChange }: { label: string; help?: string; shown: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="mt-2 block">
      <span className="flex items-baseline justify-between text-[13px]">
        <span className="text-ink2">
          {label}
          {help && <Help text={help} />}
        </span>
        <span className="tabular font-medium">{shown}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Amount({ label, value, currency, onChange }: { label: string; value: number; currency: Currency; onChange: (v: number) => void }) {
  return (
    <label className="block text-[13px] text-ink2">
      {label}
      <span className="mt-1 flex items-center rounded-xl bg-soft px-3">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          step={50}
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className="tabular w-full bg-transparent py-1.5 text-[15px] text-ink outline-none"
        />
        <span className="text-muted">{currency === "EUR" ? "€" : "$"}</span>
      </span>
    </label>
  );
}
