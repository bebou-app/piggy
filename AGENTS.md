# Piggy: notes for agents

Interactive investing simulator (`piggy.bebou.app`). See README.md for commands, rules and data sources. English only; minimal Bebou style, light and dark mode, header links to `bebou.app` and `@pierre_paci`.

- Everything is computed in the browser, in plain TypeScript (`src/engine/`). One 40-year simulation takes under a millisecond: no WebAssembly needed.
- The screen never recommends anything. It replays the past and says so in the footer. Keep it that way.
- "N days" in the average rule means trading days: index funds trade five days a week, cryptocurrencies seven (`Market.stretch`).
- Leveraged funds are rebuilt from their index day by day (`assetPrices`). They are not checked against real fund prices yet.
- The map of settings shows every setting against regular investing, never a single "best" one: a lone good cell is luck.
- Prices are a static file, `public/data/series.json`, rebuilt by `npm run fetch-data`. Yahoo Finance, Stooq and the WSJ refuse scripts: do not work around that.
- Funds offered only through search (`searchOnly` in `src/engine/data.ts`) keep their prices in `public/data/more/<series>.json`, loaded when picked, to keep the first load near 300 KB compressed. A new fund needs its series in `scripts/fetch-data.mjs` (`indices` for the default list, `moreIndices` for search only) and its entry in `catalogue`; a test checks every entry has its file. Take MSCI codes only from MSCI's `searchIndexes` list, which names them: other codes return data with no name.
- No free source gives daily S&P 500 prices older than ten years (FRED keeps ten). The S&P 500 is rebuilt from FRED plus MSCI USA dividends, and MSCI USA before; see README. Owner asked for it on 2026-11-19 after a user complaint.
- Keep the Next.js `<!-- BEGIN:nextjs-agent-rules -->` block below intact (`next dev` re-adds it if removed).

- The wheel over a chart zooms it instead of scrolling the page; that is the owner's choice (2026-11-14). Touch pinch is written with pointer events and has not been tried on a real phone.

- Every technical term on screen gets a `Help` bubble with a plain definition (owner's request, 2026-11-14). A new setting needs its `help` text in `src/engine/rules.ts`.
- Waiting cash: idle or money-market fund (`Plan.cashFund`). The fund can lose money: euro rates were negative from 2014 to 2022, and the fee is paid in and out. Do not "fix" that.

## Look

- The owner asked for this app to be "cute, meme-ish, but wow" (2026-11-14). It is the one app allowed a playful touch: the piggy bank (`src/components/Piggy.tsx`) changes face with the fall from the peak and bounces once when its mood changes. The big figure, the replay and the live charts carry the "wow"; copy stays plain.
- Bebou palette and rounded system font, light and dark. The chart series keep their own palette, checked for colour-blind readers on both backgrounds (dataviz validator); do not replace them with brand colours.
- On phones the piggy sits above the big figure: side by side, the figure overflows.

## Open points

- Reuse terms of the data sources (MSCI above all) are not checked for a public site.

## Pitfalls

- `next dev` can keep serving an old `globals.css` after the file is rewritten. If a style change does not show, stop the server, delete `.next` and start again.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
