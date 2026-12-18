// Price series and the catalogue of things one can invest in.

export const DAY_MS = 86_400_000;
export const toDay = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / DAY_MS);
export const toIso = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** One value per calendar day, starting at `start` (days since 1970). */
export type Series = { start: number; v: Float64Array };

export type Dataset = {
  updated: string;
  cryptos: [string, string][];
  series: Record<string, Series>;
};

export type Currency = "EUR" | "USD";

export type Asset = {
  id: string;
  name: string;
  group: "Stocks" | "Crypto";
  /** Series the price is built from. */
  base: string;
  /** Daily multiple of the base: 1 plain, 2 doubled each day, -1 inverted. */
  leverage: number;
  /** Yearly running cost, as a fraction (0.006 = 0.6%). */
  fee: number;
  /** Fund listed in Paris that this rebuilt series stands for. */
  like?: string;
  /** Not in the default list: found through search, its series loaded when picked (`public/data/more/`). */
  searchOnly?: boolean;
  /** Extra words search should find it by, such as fund tickers. */
  keywords?: string;
  /** What to know about how the series is built. */
  note?: string;
};

type RawSeries = { start: string; v: number[] };

export const parseSeries = (s: RawSeries): Series => ({ start: toDay(s.start), v: Float64Array.from(s.v) });

export function parseDataset(raw: { updated: string; cryptos: [string, string][]; series: Record<string, RawSeries> }): Dataset {
  const series: Record<string, Series> = {};
  for (const [id, s] of Object.entries(raw.series)) series[id] = parseSeries(s);
  return { updated: raw.updated, cryptos: raw.cryptos, series };
}

const NO_DIVIDENDS = "Built from the index without its dividends, so a real fund did slightly better.";
const SP500_NOTE =
  "Daily S&P 500 prices are free for the last ten years only. Before that, this follows MSCI USA, which holds nearly the same companies. Dividends are reinvested.";

const index = (id: string, name: string, base: string, leverage: number, fee: number, more: Partial<Asset> = {}): Asset => ({
  id, name, group: "Stocks", base, leverage, fee, ...more,
});
/** An index fund offered only through search. */
const extra = (id: string, name: string, base: string, fee: number, keywords?: string): Asset =>
  index(id, name, base, 1, fee, { searchOnly: true, keywords });

export function catalogue(data: Dataset): Asset[] {
  return [
    index("SP500", "S&P 500", "SP500", 1, 0.0005, { like: "ESE", keywords: "SPX SPY VOO CSPX VUSA PE500", note: SP500_NOTE }),
    index("SP5002", "S&P 500 ×2", "SP500", 2, 0.006, { note: SP500_NOTE }),
    index("NDX", "Nasdaq-100", "NASDAQ100", 1, 0.003, { like: "PUST", keywords: "QQQ CNDX EQQQ", note: NO_DIVIDENDS }),
    index("NDX2", "Nasdaq-100 ×2", "NASDAQ100", 2, 0.006, { like: "LQQ", note: NO_DIVIDENDS }),
    index("NDX3", "Nasdaq-100 ×3", "NASDAQ100", 3, 0.0095, { note: NO_DIVIDENDS }),
    index("NDX-1", "Nasdaq-100 ×−1", "NASDAQ100", -1, 0.006, { note: NO_DIVIDENDS }),
    index("WORLD", "MSCI World", "MSCI_WORLD", 1, 0.002, { like: "DCAM", keywords: "CW8 IWDA SWRD" }),
    index("WORLD2", "MSCI World ×2", "MSCI_WORLD", 2, 0.006, { like: "LWLD" }),
    index("ACWI", "MSCI ACWI", "MSCI_ACWI", 1, 0.002, { keywords: "all country world SSAC IUSQ" }),
    index("USA", "MSCI USA", "MSCI_USA", 1, 0.002),
    index("USA2", "MSCI USA ×2", "MSCI_USA", 2, 0.005, { like: "CL2" }),
    index("EUROPE", "MSCI Europe", "MSCI_EUROPE", 1, 0.002),
    index("EM", "MSCI Emerging Markets", "MSCI_EM", 1, 0.002, { keywords: "PAEEM AEEM" }),
    { ...extra("NASDAQCOM", "Nasdaq Composite", "NASDAQCOM", 0.003), note: NO_DIVIDENDS },
    extra("ACWI_IMI", "MSCI ACWI IMI", "MSCI_ACWI_IMI", 0.002, "all country world small mid"),
    extra("WORLD_SMALL", "MSCI World Small Cap", "MSCI_WORLD_SMALL", 0.0035),
    extra("WORLD_EX_USA", "MSCI World ex USA", "MSCI_WORLD_EX_USA", 0.002),
    extra("USA_SMALL", "MSCI USA Small Cap", "MSCI_USA_SMALL", 0.0035),
    extra("EUROPE_SMALL", "MSCI Europe Small Cap", "MSCI_EUROPE_SMALL", 0.0035),
    extra("EUROPE_EX_UK", "MSCI Europe ex UK", "MSCI_EUROPE_EX_UK", 0.002),
    extra("EMU", "MSCI EMU", "MSCI_EMU", 0.002, "eurozone euro area"),
    extra("EMU_SMALL", "MSCI EMU Small Cap", "MSCI_EMU_SMALL", 0.0035, "eurozone euro area"),
    extra("PACIFIC", "MSCI Pacific", "MSCI_PACIFIC", 0.002, "asia"),
    extra("PACIFIC_EX_JAPAN", "MSCI Pacific ex Japan", "MSCI_PACIFIC_EX_JAPAN", 0.002, "asia"),
    extra("EM_ASIA", "MSCI EM Asia", "MSCI_EM_ASIA", 0.004, "emerging"),
    extra("EM_LATAM", "MSCI EM Latin America", "MSCI_EM_LATAM", 0.004, "emerging"),
    extra("FRANCE", "MSCI France", "MSCI_FRANCE", 0.002),
    extra("GERMANY", "MSCI Germany", "MSCI_GERMANY", 0.002),
    extra("UK", "MSCI United Kingdom", "MSCI_UK", 0.002, "UK britain"),
    extra("SWITZERLAND", "MSCI Switzerland", "MSCI_SWITZERLAND", 0.002),
    extra("JAPAN", "MSCI Japan", "MSCI_JAPAN", 0.002),
    extra("CANADA", "MSCI Canada", "MSCI_CANADA", 0.002),
    extra("AUSTRALIA", "MSCI Australia", "MSCI_AUSTRALIA", 0.002),
    extra("CHINA", "MSCI China", "MSCI_CHINA", 0.005, "emerging"),
    extra("INDIA", "MSCI India", "MSCI_INDIA", 0.005, "emerging"),
    extra("KOREA", "MSCI Korea", "MSCI_KOREA", 0.005, "emerging"),
    extra("TAIWAN", "MSCI Taiwan", "MSCI_TAIWAN", 0.005, "emerging"),
    extra("BRAZIL", "MSCI Brazil", "MSCI_BRAZIL", 0.005, "emerging"),
    ...data.cryptos.map(([id, name]): Asset => ({ id, name, group: "Crypto", base: id, leverage: 1, fee: 0 })),
  ];
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Whether every word of the query appears in the asset's name, tickers or kind. */
export function matches(asset: Asset, query: string): boolean {
  const kind =
    asset.leverage < 0 ? "inverse short" : asset.leverage > 1 ? `leveraged x${asset.leverage} ${asset.leverage}x` : "";
  const text = squash([asset.name, asset.id, asset.like, asset.keywords, asset.group, kind].join(" "));
  return query.split(/\s+/).map(squash).filter(Boolean).every((word) => text.includes(word));
}

/** Extra yearly cost a leveraged fund pays on what it borrows, above the central bank rate. */
const BORROW_SPREAD = 0.005;

/**
 * Price of an asset, day by day, in the chosen currency.
 *
 * A leveraged fund multiplies each day's move of its base, not the move over
 * a year. Each day: leverage × move of the base, plus interest on the cash it
 * holds (or minus interest on what it borrows), minus its running cost.
 */
export function assetPrices(data: Dataset, asset: Asset, currency: Currency): Series {
  const base = data.series[asset.base];
  const rate = data.series.USD_RATE;
  const fx = data.series.USD_PER_EUR;
  const n = base.v.length;
  const v = new Float64Array(n);
  let level = 100;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const move = base.v[i] / base.v[i - 1] - 1;
      if (asset.leverage === 1 && asset.fee === 0) {
        level *= 1 + move;
      } else {
        const yearly = valueAt(rate, base.start + i) / 100 + (asset.leverage > 1 ? BORROW_SPREAD : 0);
        const carry = asset.leverage === 1 ? 0 : ((1 - asset.leverage) * yearly) / 365;
        level *= Math.max(0, 1 + asset.leverage * move + carry - asset.fee / 365);
      }
    } else if (asset.leverage === 1 && asset.fee === 0) {
      level = base.v[0];
    }
    v[i] = currency === "EUR" ? level / valueAt(fx, base.start + i) : level;
  }
  return { start: base.start, v };
}

/** Value on a day, holding the first or last known value outside the series. */
export function valueAt(s: Series, day: number): number {
  const i = Math.min(Math.max(day - s.start, 0), s.v.length - 1);
  return s.v[i];
}
