"use client";

import { useEffect, useMemo, useState } from "react";
import type { RuleInfo } from "@/engine/rules";
import { simulate, type Market, type Plan, type Result } from "@/engine/simulate";

export type Measure = {
  key: string;
  name: string;
  of: (r: Result) => number;
  show: (v: number) => string;
};

type Props = {
  rule: RuleInfo;
  market: Market;
  weights: number[];
  plan: Plan;
  from: number;
  to: number;
  measure: Measure;
  /** Settings currently applied to the rule, to mark its cell. */
  current: Record<string, number>;
  title: string;
  onPick: (values: Record<string, number>) => void;
};

/**
 * Every combination of a rule's settings, coloured against plain regular
 * investing over the same period. Cells fill in as they are computed.
 */
export function SettingsMap({ rule, market, weights, plan, from, to, measure, current, title, onPick }: Props) {
  const xs = rule.settings[0];
  const ys = rule.settings[1];
  const rows = useMemo(() => (ys ? [...ys.grid].reverse() : [0]), [ys]);
  const [cells, setCells] = useState<Float64Array>(new Float64Array(0));
  const [hover, setHover] = useState<number | null>(null);

  const baseline = useMemo(
    () => measure.of(simulate(market, weights, plan, { kind: "regular" }, from, to)),
    [market, weights, plan, from, to, measure],
  );

  useEffect(() => {
    const total = xs.grid.length * rows.length;
    const out = new Float64Array(total).fill(NaN);
    let next = 0;
    let timer: ReturnType<typeof setTimeout>;
    const work = () => {
      const until = performance.now() + 12;
      while (next < total && performance.now() < until) {
        const values: Record<string, number> = { [xs.key]: xs.grid[next % xs.grid.length] };
        if (ys) values[ys.key] = rows[Math.floor(next / xs.grid.length)];
        out[next] = measure.of(simulate(market, weights, plan, rule.build(values), from, to));
        next++;
      }
      setCells(out.slice());
      if (next < total) timer = setTimeout(work, 0);
    };
    timer = setTimeout(work, 0);
    return () => clearTimeout(timer);
  }, [rule, xs, ys, rows, market, weights, plan, from, to, measure]);

  // Colour scale: the 90th percentile of the gaps, so one extreme cell does not flatten the rest.
  const span = useMemo(() => {
    const gaps = Array.from(cells).filter((v) => !Number.isNaN(v)).map((v) => Math.abs(v - baseline)).sort((a, b) => a - b);
    return gaps.length ? gaps[Math.floor(gaps.length * 0.9)] || 1e-9 : 1;
  }, [cells, baseline]);

  const better = Array.from(cells).filter((v) => v > baseline).length;
  const done = Array.from(cells).filter((v) => !Number.isNaN(v)).length;
  const valuesAt = (index: number) => {
    const values: Record<string, number> = { [xs.key]: xs.grid[index % xs.grid.length] };
    if (ys) values[ys.key] = rows[Math.floor(index / xs.grid.length)];
    return values;
  };
  const isCurrent = (index: number) => {
    const v = valuesAt(index);
    return Object.entries(v).every(([k, x]) => Math.abs(current[k] - x) < 1e-9);
  };

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 text-[13px]">
        <span className="font-medium">{title}</span>
        <span className="text-muted">
          {done === cells.length && cells.length > 0
            ? `${better} of ${cells.length} settings beat regular investing (${measure.show(baseline)})`
            : "Computing…"}
        </span>
      </figcaption>
      <div className="flex gap-2">
        {ys && (
          <div className="flex flex-col justify-between py-0.5 text-right text-[11px] text-muted tabular">
            {rows.map((v) => (
              <span key={v} className="leading-none">{ys.show(v)}</span>
            ))}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div
            className="grid gap-[2px]"
            style={{ gridTemplateColumns: `repeat(${xs.grid.length}, minmax(0, 1fr))` }}
            onPointerLeave={() => setHover(null)}
          >
            {Array.from(cells).map((v, index) => {
              const gap = Number.isNaN(v) ? 0 : Math.max(-1, Math.min(1, (v - baseline) / span));
              const colour = `color-mix(in oklab, ${gap >= 0 ? "var(--better)" : "var(--worse)"} ${Math.round(Math.abs(gap) * 100)}%, var(--even))`;
              return (
                <button
                  key={index}
                  type="button"
                  aria-label={`${Object.entries(valuesAt(index)).map(([k, x]) => rule.settings.find((s) => s.key === k)!.show(x)).join(", ")} : ${Number.isNaN(v) ? "computing" : measure.show(v)}`}
                  onPointerEnter={() => setHover(index)}
                  onFocus={() => setHover(index)}
                  onClick={() => onPick(valuesAt(index))}
                  className="rounded-[3px] transition-colors duration-300"
                  style={{
                    background: Number.isNaN(v) ? "var(--hover)" : colour,
                    height: ys ? 22 : 44,
                    outline: isCurrent(index) ? "2px solid var(--ink)" : undefined,
                    outlineOffset: 1,
                  }}
                />
              );
            })}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted tabular">
            <span>{xs.show(xs.grid[0])}</span>
            <span>{xs.label.toLowerCase()}</span>
            <span>{xs.show(xs.grid[xs.grid.length - 1])}</span>
          </div>
        </div>
      </div>
      <p className="mt-2 h-5 text-[13px] text-ink2 tabular">
        {hover !== null && !Number.isNaN(cells[hover]) && (
          <>
            {Object.entries(valuesAt(hover))
              .map(([k, x]) => `${rule.settings.find((s) => s.key === k)!.label.toLowerCase()} ${rule.settings.find((s) => s.key === k)!.show(x)}`)
              .join(", ")}{" "}
            → <span className="font-medium text-ink">{measure.show(cells[hover])}</span>
          </>
        )}
      </p>
    </figure>
  );
}
