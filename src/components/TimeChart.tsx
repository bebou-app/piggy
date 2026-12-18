"use client";

import { scaleLinear, scaleLog } from "d3-scale";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toIso } from "@/engine/data";
import { longDate } from "@/lib/format";

export type Line = {
  key: string;
  label: string;
  colour: string;
  values: Float64Array;
  dashed?: boolean;
};

/** The stretch of time on screen, as positions in the series (may be fractional). */
export type View = [number, number];

/** A purchase or a sale to show on a line. */
export type Mark = { i: number; sell: boolean; amount: number };

type Props = {
  /** Day number of the first point. */
  from: number;
  lines: Line[];
  /** Number of points revealed, for the replay. */
  upto: number;
  log?: boolean;
  /** Tailwind classes that set the height, so it can change with the screen. */
  size: string;
  format: (v: number) => string;
  tick: (v: number) => string;
  label: string;
  /** Key of the line to bring forward; the others fade. */
  emphasis?: string | null;
  /** Light fill under the first line. */
  area?: boolean;
  /** Dated events shown as labelled vertical marks. */
  markers?: { day: number; label: string }[];
  /** Purchases (triangle pointing up, under the curve) and sales (pointing down, above it). */
  marks?: { line: string; points: Mark[]; describe: (sell: boolean, amount: number, count: number) => string }[];
  /** Zoom: null shows everything. Wheel, pinch and drag call onView. */
  view?: View | null;
  onView?: (view: View | null) => void;
};

const MARGIN = { top: 12, right: 68, bottom: 26, left: 4 };
const DAY_MS = 86_400_000;
/** Closest zoom: about one month on screen. */
const MIN_SPAN = 30;
/** Marks closer than this on screen are drawn as one, with their count. Zooming in separates them. */
const GROUP_PX = 18;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Target = { x: number; y: number; title: string; day: number; lastDay?: number; colour: string };

export function TimeChart({
  from, lines, upto, log = false, size, format, tick, label,
  emphasis = null, area = false, markers = [], marks = [], view = null, onView,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const clip = useId();
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [pointed, setPointed] = useState<Target | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.floor(entry.contentRect.width));
      setHeight(Math.floor(entry.contentRect.height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const length = lines[0]?.values.length ?? 0;
  const full = Math.max(1, length - 1);
  const va = view ? Math.max(0, view[0]) : 0;
  const vb = view ? Math.min(full, view[1]) : full;
  const inner = { w: Math.max(0, width - MARGIN.left - MARGIN.right), h: Math.max(0, height - MARGIN.top - MARGIN.bottom) };
  const last = Math.max(0, Math.min(upto, length) - 1);
  const visible = (i: number) => i >= va && i <= vb;

  const { x, y, yTicks, xTicks } = useMemo(() => {
    // The vertical scale fits what is on screen, so a zoom shows detail.
    const first = Math.max(0, Math.floor(va));
    const end = Math.min(length - 1, Math.ceil(vb));
    let lo = Infinity, hi = -Infinity;
    for (const line of lines) {
      for (let i = first; i <= end; i++) {
        const v = line.values[i];
        if (!Number.isFinite(v) || (log && v <= 0)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
    if (lo === hi) hi = lo + 1;
    const x = scaleLinear().domain([va, vb]).range([0, inner.w]);
    const zoomed = va > 0 || vb < full;
    const y = log
      ? scaleLog().domain([lo, hi]).range([inner.h, 0]).nice()
      : scaleLinear().domain([zoomed ? lo : Math.min(lo, 0), hi]).range([inner.h, 0]).nice();
    const yTicks = log ? y.ticks(4).filter((t) => Math.log10(t) % 1 === 0) : y.ticks(5);

    // Years when the span is long, months when zoomed in.
    const room = Math.max(1, Math.floor(inner.w / 72));
    const xTicks: { text: string; at: number }[] = [];
    const startDate = new Date((from + va) * DAY_MS);
    const endDate = new Date((from + vb) * DAY_MS);
    const months = (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + endDate.getUTCMonth() - startDate.getUTCMonth();
    if (months > 30) {
      const firstYear = startDate.getUTCFullYear() + 1;
      const lastYear = endDate.getUTCFullYear();
      const step = Math.max(1, Math.ceil((lastYear - firstYear + 1) / room));
      for (let year = firstYear; year <= lastYear; year += step) {
        xTicks.push({ text: String(year), at: Math.round(Date.UTC(year, 0, 1) / DAY_MS) - from });
      }
    } else {
      const step = Math.max(1, Math.ceil((months + 1) / room));
      for (let m = 1; m <= months; m += step) {
        const d = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + m, 1));
        xTicks.push({ text: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`, at: Math.round(d.getTime() / DAY_MS) - from });
      }
    }
    return { x, y, yTicks, xTicks: xTicks.filter((t) => x(t.at) > 24 && x(t.at) < inner.w - 8) };
  }, [lines, length, full, log, inner.w, inner.h, from, va, vb]);

  const paths = useMemo(() => {
    const begin = Math.max(0, Math.floor(va));
    const stop = Math.min(Math.min(upto, length), Math.ceil(vb) + 1);
    const buckets = Math.max(1, Math.floor(inner.w));
    const per = Math.max(1, (vb - va) / buckets);
    return lines.map((line) => {
      // One low and one high per pixel column keeps every peak and trough.
      let d = "";
      for (let b = 0; begin + b * per < stop; b++) {
        const start = Math.floor(begin + b * per);
        const end = Math.min(stop, Math.max(start + 1, Math.floor(begin + (b + 1) * per)));
        // A line may have no value yet on its first days (an average needs history).
        if (!Number.isFinite(line.values[start])) continue;
        let lo = start, hi = start;
        for (let i = start; i < end; i++) {
          if (line.values[i] < line.values[lo]) lo = i;
          if (line.values[i] > line.values[hi]) hi = i;
        }
        for (const i of lo < hi ? [lo, hi] : lo > hi ? [hi, lo] : [lo]) {
          const v = log ? Math.max(line.values[i], y.domain()[0]) : line.values[i];
          d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        }
      }
      return d;
    });
  }, [lines, upto, length, inner.w, x, y, log, va, vb]);

  const level = (line: Line, i: number) => y(Math.max(line.values[i], y.domain()[0]));

  // What is drawn on top of the curves, and what a pointer can land on.
  const shownMarkers = markers.filter((m) => m.day - from > 0 && m.day - from <= last && visible(m.day - from));
  const shownMarks = marks.flatMap((mark) => {
    const line = lines.find((l) => l.key === mark.line);
    if (!line) return [];
    // Purchases and sales are grouped separately: neighbours on screen become one mark.
    const groups: { sell: boolean; first: number; last: number; count: number; amount: number; text: string }[] = [];
    for (const sell of [false, true]) {
      let open: (typeof groups)[number] | null = null;
      for (const p of mark.points) {
        if (p.sell !== sell || p.i > last || !visible(p.i)) continue;
        if (open && x(p.i) - x(open.first) < GROUP_PX) {
          open.last = p.i;
          open.count++;
          open.amount += p.amount;
        } else {
          open = { sell, first: p.i, last: p.i, count: 1, amount: p.amount, text: "" };
          groups.push(open);
        }
      }
    }
    for (const g of groups) g.text = mark.describe(g.sell, g.amount, g.count);
    return [{ line, groups }];
  });
  // Where a mark goes: purchases under the curve, sales above it, unless that would leave the chart.
  const place = (line: Line, g: { first: number; last: number; count: number; sell: boolean }) => {
    const middle = Math.round((g.first + g.last) / 2);
    const px = x(middle);
    const py = level(line, middle);
    const half = g.count > 1 ? 8 : 6;
    const tall = g.count > 1 ? 13 : 10;
    const need = 9 + tall + (g.count > 1 ? 14 : 0);
    const above = g.sell ? py - need >= 0 : py + need > inner.h;
    return { px, py, half, tall, above };
  };
  const targets: Target[] = [
    ...shownMarkers.map((m) => ({
      x: x(m.day - from),
      y: lines[0] ? level(lines[0], m.day - from) : 0,
      title: m.label,
      day: m.day,
      colour: "var(--pink)",
    })),
    ...shownMarks.flatMap(({ line, groups }) =>
      groups.map((g) => {
        const at = place(line, g);
        return {
          x: at.px,
          y: at.py + (at.above ? -1 : 1) * (9 + at.tall / 2),
          title: g.text,
          day: from + g.first,
          lastDay: g.count > 1 ? from + g.last : undefined,
          colour: line.colour,
        };
      }),
    ),
  ];
  const targetsRef = useRef(targets);

  // Zoom and pan. Kept in a ref so the listeners always see the current view.
  const state = useRef({ va, vb, full, w: inner.w, onView });
  useEffect(() => {
    state.current = { va, vb, full, w: inner.w, onView };
    targetsRef.current = targets;
  });
  const show = (start: number, span: number) => {
    const s = state.current;
    const width = Math.min(s.full, Math.max(Math.min(MIN_SPAN, s.full), span));
    const begin = Math.max(0, Math.min(s.full - width, start));
    s.onView?.(width >= s.full - 0.5 ? null : [begin, begin + width]);
  };
  const zoomAt = (ratio: number, px: number) => {
    const s = state.current;
    const share = px / Math.max(1, s.w);
    const span = Math.min(s.full, Math.max(Math.min(MIN_SPAN, s.full), (s.vb - s.va) * ratio));
    show(s.va + share * (s.vb - s.va) - share * span, span);
  };
  const panBy = (dx: number) => {
    const s = state.current;
    show(s.va - (dx / Math.max(1, s.w)) * (s.vb - s.va), s.vb - s.va);
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // The wheel zooms around the pointer (a trackpad pinch arrives as a wheel with ctrl); a sideways wheel pans.
    const onWheel = (event: WheelEvent) => {
      if (!state.current.onView) return;
      event.preventDefault();
      const px = event.clientX - el.getBoundingClientRect().left - MARGIN.left;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) panBy(-event.deltaX);
      else zoomAt(Math.exp(event.deltaY * (event.ctrlKey ? 0.012 : 0.0018)), px);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pointers on the chart: a mouse button drags, two fingers pinch.
  const pointers = useRef(new Map<number, number>());
  const pinch = useRef<{ gap: number; mid: number } | null>(null);
  const dragging = useRef(false);
  const zoomed = view !== null;

  const onDown = (event: React.PointerEvent) => {
    pointers.current.set(event.pointerId, event.clientX);
    if (event.pointerType === "mouse" && zoomed) {
      dragging.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { gap: Math.abs(a - b), mid: (a + b) / 2 };
    }
  };
  const onUp = (event: React.PointerEvent) => {
    pointers.current.delete(event.pointerId);
    pinch.current = null;
    dragging.current = false;
  };
  const leave = () => {
    setHover(null);
    setPointed(null);
  };
  const onMove = (event: React.PointerEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (pointers.current.has(event.pointerId)) {
      const before = pointers.current.get(event.pointerId)!;
      pointers.current.set(event.pointerId, event.clientX);
      if (pointers.current.size === 2 && pinch.current) {
        const [a, b] = [...pointers.current.values()];
        const gap = Math.max(1, Math.abs(a - b));
        const mid = (a + b) / 2;
        panBy(mid - pinch.current.mid);
        zoomAt(pinch.current.gap / gap, mid - rect.left - MARGIN.left);
        pinch.current = { gap, mid };
        leave();
        return;
      }
      if (dragging.current) {
        panBy(event.clientX - before);
        leave();
        return;
      }
    }
    const px = event.clientX - rect.left - MARGIN.left;
    const py = event.clientY - rect.top - MARGIN.top;
    // A mark or an event under the pointer takes over from the day's values.
    let best: Target | null = null;
    let near = 14;
    for (const t of targetsRef.current) {
      const d = Math.hypot(t.x - px, t.y - py);
      if (d < near) [best, near] = [t, d];
    }
    setPointed(best);
    setHover(Math.max(0, Math.min(length - 1, Math.round(x.invert(px)))));
  };

  const at = hover === null ? null : Math.min(hover, last);

  return (
    <div ref={box} className={`relative w-full select-none ${size}`}>
      {width > 0 && height > 0 && length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerMove={onMove}
          onPointerLeave={leave}
          onDoubleClick={() => onView?.(null)}
          className={`touch-pan-y ${zoomed ? "cursor-grab active:cursor-grabbing" : ""}`}
        >
          <defs>
            <clipPath id={clip}>
              <rect x={0} y={-MARGIN.top} width={inner.w} height={inner.h + MARGIN.top} />
            </clipPath>
          </defs>
          <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
            {yTicks.map((t) => (
              <g key={t} transform={`translate(0,${y(t)})`}>
                <line x2={inner.w} stroke="var(--grid)" />
                <text x={inner.w + 8} dy="0.32em" fontSize={12} fill="var(--muted)" className="tabular">
                  {tick(t)}
                </text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={t.at} x={x(t.at)} y={inner.h + 18} fontSize={12} fill="var(--muted)" textAnchor="middle" className="tabular">
                {t.text}
              </text>
            ))}
            <line y1={inner.h} y2={inner.h} x2={inner.w} stroke="var(--axis)" />

            <g clipPath={`url(#${clip})`}>
              {(() => {
                // Dated events: a pink line, a dot where it meets the first curve, and a labelled pill when there is room.
                let lastEnd = -Infinity;
                return shownMarkers.map((m) => {
                  const index = m.day - from;
                  const mx = x(index);
                  const wide = m.label.length * 6.6 + 20;
                  const left = Math.min(Math.max(mx - wide / 2, 0), inner.w - wide);
                  const room = left > lastEnd + 6;
                  if (room) lastEnd = left + wide;
                  return (
                    <g key={m.label}>
                      <line x1={mx} x2={mx} y1={room ? 22 : 0} y2={inner.h} stroke="var(--pink)" strokeWidth={1.5} opacity={0.45} />
                      {lines[0] && <circle cx={mx} cy={level(lines[0], index)} r={5} fill="var(--pink)" stroke="var(--panel)" strokeWidth={2} />}
                      {room && (
                        <g transform={`translate(${left},0)`}>
                          <rect width={wide} height={22} rx={11} fill="var(--pink)" />
                          <text x={wide / 2} y={15} fontSize={12} fontWeight={600} fill="var(--panel)" textAnchor="middle">
                            {m.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                });
              })()}
              {area && paths[0] && (
                <path
                  d={`${paths[0]}L${x(Math.min(last, Math.ceil(vb))).toFixed(1)},${inner.h}L${x(Math.max(0, Math.floor(va))).toFixed(1)},${inner.h}Z`}
                  fill={lines[0].colour}
                  opacity={emphasis && emphasis !== lines[0].key ? 0.03 : 0.1}
                />
              )}
              {lines.map((line, i) => (
                <path
                  key={line.key}
                  className="chart-line"
                  opacity={emphasis && emphasis !== line.key && !line.dashed ? 0.2 : 1}
                  d={paths[i]}
                  fill="none"
                  stroke={line.colour}
                  strokeWidth={emphasis === line.key ? 3.5 : 2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={line.dashed ? "5 5" : undefined}
                />
              ))}
              {shownMarks.map(({ line, groups }) => (
                <g key={line.key} opacity={emphasis && emphasis !== line.key ? 0.2 : 1} className="chart-line">
                  {groups.map((g) => {
                    // A group is drawn larger, with the number of orders it stands for.
                    const { px, py, half, tall, above } = place(line, g);
                    // The tip: up for a purchase, down for a sale, whichever side of the curve the mark sits on.
                    const tip = above ? (g.sell ? py - 9 : py - 9 - tall) : g.sell ? py + 9 + tall : py + 9;
                    return (
                      <g key={`${g.first}${g.sell}`}>
                        <path
                          d={`M${px},${tip}l${half},${g.sell ? -tall : tall}h${-2 * half}Z`}
                          fill={g.sell ? "var(--panel)" : line.colour}
                          stroke={g.sell ? line.colour : "var(--panel)"}
                          strokeWidth={g.sell ? 2 : 1.5}
                          strokeLinejoin="round"
                        />
                        {g.count > 1 && (
                          <text x={px} y={above ? py - 13 - tall : py + 20 + tall} fontSize={10} fontWeight={700} fill={line.colour} textAnchor="middle" className="tabular">
                            {g.count}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              ))}
              {at === null &&
                visible(last) &&
                lines
                  .filter((line) => Number.isFinite(line.values[last]))
                  .map((line) => <circle key={line.key} cx={x(last)} cy={level(line, last)} r={4.5} fill={line.colour} stroke="var(--panel)" strokeWidth={2} />)}
              {at !== null && !pointed && visible(at) && (
                <>
                  <line x1={x(at)} x2={x(at)} y2={inner.h} stroke="var(--axis)" />
                  {lines
                    .filter((line) => Number.isFinite(line.values[at]))
                    .map((line) => (
                      <circle key={line.key} cx={x(at)} cy={level(line, at)} r={4.5} fill={line.colour} stroke="var(--panel)" strokeWidth={2} />
                    ))}
                </>
              )}
              {pointed && <circle cx={pointed.x} cy={pointed.y} r={11} fill="none" stroke={pointed.colour} strokeWidth={2} />}
            </g>
          </g>
        </svg>
      )}
      {pointed && (
        <div
          className="pointer-events-none absolute z-10 max-w-60 rounded-2xl border border-line bg-panel px-3 py-2 text-[13px] shadow-sm"
          style={{
            top: Math.max(0, Math.min(height - 64, MARGIN.top + pointed.y - 24)),
            ...(pointed.x > inner.w / 2 ? { right: width - MARGIN.left - pointed.x + 18 } : { left: MARGIN.left + pointed.x + 18 }),
          }}
        >
          <div className="font-semibold">{pointed.title}</div>
          <div className="text-muted">
            {longDate(toIso(pointed.day))}
            {pointed.lastDay && <> to {longDate(toIso(pointed.lastDay))}</>}
          </div>
        </div>
      )}
      {at !== null && !pointed && visible(at) && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-2xl border border-line bg-panel px-3 py-2 text-[13px] shadow-sm"
          style={x(at) > inner.w / 2 ? { right: width - MARGIN.left - x(at) + 12 } : { left: MARGIN.left + x(at) + 12 }}
        >
          <div className="mb-1 text-muted">{longDate(toIso(from + at))}</div>
          {lines
            .filter((line) => Number.isFinite(line.values[at]))
            .sort((a, b) => b.values[at] - a.values[at])
            .map((line) => (
              <div key={line.key} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 text-ink2">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-[2px]"
                    style={line.dashed ? { border: `2px dashed ${line.colour}` } : { background: line.colour }}
                  />
                  {line.label}
                </span>
                <span className="tabular font-medium">{format(line.values[at])}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
