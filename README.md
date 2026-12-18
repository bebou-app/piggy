# Piggy

Replay market history with your own investing rules. Pick a basket (index funds, plain or leveraged, and twenty large cryptocurrencies; a search box finds about thirty more index funds by name or ticker), a monthly payment and one or more rules, and see what it would have given.

It replays the past. It predicts nothing and is not investment advice.

Deployed at https://piggy.bebou.app.

The piggy bank next to the big figure reacts to the portfolio: thrilled at a new high, worried after a 15% fall from the peak, crying after 40%.

## Run

```bash
npm install
npm run dev
```

| Command | Effect |
|---|---|
| `npm run dev` | runs the simulator locally |
| `npm run fetch-data` | downloads every price again into `public/data/series.json` |
| `npm test` | tests the engine |
| `npm run ci` | tests, type check, lint and static build into `out/` |
| `npm run deploy` | builds and deploys to Cloudflare Workers |

## Rules

| Rule | Principle |
|---|---|
| Regular investing | invest the money as soon as it arrives, never sell |
| Follow the average | hold an asset while its price is above its average of the last N trading days; otherwise cash |
| Target value | aim for a value that grows at a fixed pace; buy below it, sell the excess above it (value averaging) |
| Rebalance | bring each asset back to its share of the basket at a fixed interval |
| Buy the dips | keep a reserve and invest it when the basket has fallen from its peak |

On the chart, a triangle pointing up under a curve is a purchase the rule decided (the reserve going in, an asset bought back), a hollow triangle pointing down above it is a sale. Hovering a triangle or a market event shows what happened and when. Triangles that would overlap are drawn as one larger triangle with the number of orders it stands for; zooming in separates them.

When "Follow the average" is on, a second chart shows what the rule watches for one asset of the basket: its price as a solid line and the tracked average as a dashed line of the same colour.

Zoom with the mouse wheel or a pinch, drag or swipe sideways to move, double-click or "Show all" to come back. The vertical scale follows what is on screen.

Money a rule keeps out of the market (after a sale, or as a reserve) either sits idle at 0% or goes into a money-market fund, as chosen under Payments. The fund earns the short-term rate of the currency less 0.1% a year, and the trade fee is paid when money goes in and again when it comes out. A payment invested the same day does not pass through the fund.

Technical terms carry a small "?" that gives a plain definition on hover, focus or tap.

The map of settings offers only the rules that are switched on. It computes every combination of a rule's settings and compares each with regular investing. Splitting the period in two shows whether a good setting stays good.

## Data

| Series | Source | Since |
|---|---|---|
| Nasdaq-100 and Nasdaq Composite (without dividends), US policy rate, dollar against euro | US Federal Reserve (FRED) | 1986, 1971, 1954, 1971 |
| S&P 500 (prices only, last ten years) | US Federal Reserve (FRED) | ten years back from today |
| Short-term rate in euros: ECB deposit rate, German overnight rate before 1999 | US Federal Reserve (FRED) | 1960 |
| MSCI World, USA, Europe, Emerging Markets, ACWI, and about 25 regions, countries and small caps (net dividends reinvested) | MSCI | end of 2000 |
| 20 cryptocurrencies | Binance; Kraken before 2017 for BTC, ETH, LTC, XRP (`data-seed/`) | 2013 to 2023 depending on the asset |

Before 1999 the euro is rebuilt from the German mark (monthly average).

The **S&P 500** is rebuilt with net dividends: within the ten years FRED offers, each day's S&P 500 move plus that day's dividends of MSCI USA (its net-return move divided by its price move); before them, the moves of MSCI USA, which holds nearly the same companies. Its yearly returns match the published S&P 500 net total return (2022: −18.5%, 2024: +24.5%).

Funds found only through search have their prices in `public/data/more/<series>.json`, loaded when picked, so the first load stays small.

Index funds are **rebuilt** (`src/engine/data.ts`): each day, leverage × the index move, plus or minus interest, minus the yearly fee. They approach the real funds (LQQ, LWLD, PUST, DCAM, CL2) without matching them exactly; the comparison with real prices is still to do.

The reuse terms of each data source have not been checked for a public site.

## Layout

| Folder | Content |
|---|---|
| `src/engine/` | engine: price series, catalogue, simulation, rules, tests |
| `src/components/` | screen: simulator, chart, map of settings, the piggy |
| `scripts/fetch-data.mjs` | gathers the prices |
