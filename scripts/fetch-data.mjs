// Gathers every price series the simulator needs into public/data/series.json.
// Sources, all public and free:
//   - Federal Reserve (FRED): Nasdaq-100, Nasdaq Composite, S&P 500 (last ten years only), short-term rates
//     in dollars and euros, dollars per euro, marks per dollar
//   - MSCI: net-return indices in dollars
//   - Binance: daily closing prices of cryptocurrencies against USDT
//   - data-seed/: older Bitcoin, Ether, Litecoin and XRP prices exported once from Kraken's archive
// Series offered only through search go to public/data/more/<id>.json, loaded when picked,
// so the first load stays small.
// Run: npm run fetch-data
import { readFile, writeFile, mkdir } from "node:fs/promises";

const DAY = 86_400_000;
const toDay = (iso) => Math.round(Date.parse(iso + "T00:00:00Z") / DAY);
const toIso = (day) => new Date(day * DAY).toISOString().slice(0, 10);

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) return res;
    if (attempt === 4) throw new Error(`${url}: ${res.status}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

// Each source returns a list of [dayNumber, value], sorted by day.
async function fred(id) {
  const text = await (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`)).text();
  return text
    .split("\n")
    .slice(1)
    .map((line) => line.split(","))
    .filter(([d, v]) => d && v && !Number.isNaN(Number(v)))
    .map(([d, v]) => [toDay(d), Number(v)]);
}

async function msci(code, variant = "NETR") {
  const url =
    "https://app2.msci.com/products/service/index/indexmaster/getLevelDataForGraph" +
    `?currency_symbol=USD&index_variant=${variant}&start_date=19970101&end_date=${toIso(Math.floor(Date.now() / DAY)).replaceAll("-", "")}` +
    `&data_frequency=DAILY&index_codes=${code}`;
  const json = await (await get(url)).json();
  return json.indexes.INDEX_LEVELS.map((x) => {
    const s = String(x.calc_date);
    return [toDay(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`), x.level_eod];
  });
}

async function binance(symbol) {
  const out = [];
  let start = Date.UTC(2017, 0, 1);
  const today = Math.floor(Date.now() / DAY);
  for (;;) {
    const rows = await (
      await get(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1d&limit=1000&startTime=${start}`)
    ).json();
    for (const r of rows) {
      const day = Math.round(r[0] / DAY);
      if (day < today) out.push([day, Number(r[4])]); // closed days only
    }
    if (rows.length < 1000) return out;
    start = rows[rows.length - 1][0] + DAY;
  }
}

async function seed(name) {
  const text = await readFile(new URL(`../data-seed/${name}.csv`, import.meta.url), "utf8");
  return text
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => line.split(","))
    .map(([d, v]) => [toDay(d), Number(v)]);
}

// Older history first, then the newer source from its first day on.
function join(older, newer) {
  const cut = newer[0][0];
  return [...older.filter(([d]) => d < cut), ...newer];
}

// One value per calendar day, the last known value carried over closed days.
function pack(points) {
  const start = points[0][0];
  const end = points[points.length - 1][0];
  const v = new Array(end - start + 1);
  let i = 0;
  let last = points[0][1];
  for (let day = start; day <= end; day++) {
    while (i < points.length && points[i][0] <= day) last = points[i++][1];
    v[day - start] = Number(last.toPrecision(7));
  }
  return { start: toIso(start), v };
}

const cryptos = [
  ["BTC", "Bitcoin"], ["ETH", "Ethereum"], ["SOL", "Solana"], ["BNB", "BNB"], ["XRP", "XRP"],
  ["ADA", "Cardano"], ["DOGE", "Dogecoin"], ["TRX", "Tron"], ["LINK", "Chainlink"], ["AVAX", "Avalanche"],
  ["LTC", "Litecoin"], ["BCH", "Bitcoin Cash"], ["DOT", "Polkadot"], ["XLM", "Stellar"], ["SUI", "Sui"],
  ["HBAR", "Hedera"], ["UNI", "Uniswap"], ["NEAR", "Near"], ["ATOM", "Cosmos"], ["ETC", "Ethereum Classic"],
];
const seeded = new Set(["BTC", "ETH", "LTC", "XRP"]);
// Series id and MSCI index code. Codes come from MSCI's own index list
// (searchIndexes), which gives each code's name; keep src/engine/data.ts in step.
const indices = [
  ["MSCI_WORLD", "990100"],
  ["MSCI_USA", "984000"],
  ["MSCI_EUROPE", "990500"],
  ["MSCI_EM", "891800"],
  ["MSCI_ACWI", "892400"],
];
const moreIndices = [
  ["MSCI_ACWI_IMI", "664204"],
  ["MSCI_WORLD_SMALL", "106230"],
  ["MSCI_WORLD_EX_USA", "991000"],
  ["MSCI_USA_SMALL", "106229"],
  ["MSCI_EUROPE_SMALL", "106233"],
  ["MSCI_EUROPE_EX_UK", "991700"],
  ["MSCI_EMU", "106400"],
  ["MSCI_EMU_SMALL", "106333"],
  ["MSCI_PACIFIC", "990800"],
  ["MSCI_PACIFIC_EX_JAPAN", "991400"],
  ["MSCI_EM_ASIA", "899700"],
  ["MSCI_EM_LATAM", "892000"],
  ["MSCI_FRANCE", "925000"],
  ["MSCI_GERMANY", "928000"],
  ["MSCI_UK", "982600"],
  ["MSCI_SWITZERLAND", "975600"],
  ["MSCI_JAPAN", "939200"],
  ["MSCI_CHINA", "302400"],
  ["MSCI_INDIA", "935600"],
  ["MSCI_KOREA", "941000"],
  ["MSCI_TAIWAN", "915800"],
  ["MSCI_BRAZIL", "907600"],
  ["MSCI_CANADA", "912400"],
  ["MSCI_AUSTRALIA", "903600"],
];

/**
 * S&P 500 with net dividends reinvested, one value per calendar day.
 * Free daily S&P 500 prices (FRED) cover only the last ten years, without
 * dividends. Before them the series follows MSCI USA, which holds nearly the
 * same companies. Within them, each day's S&P 500 move gets the dividends of
 * MSCI USA that day (its net-return move divided by its price move).
 */
function sp500(sp, usaNet, usaPrice) {
  const at = (s, day) => s.v[Math.min(Math.max(day - toDay(s.start), 0), s.v.length - 1)];
  const start = toDay(usaNet.start);
  const spStart = toDay(sp.start);
  const v = [usaNet.v[0]];
  let level = usaNet.v[0];
  for (let i = 1; i < usaNet.v.length; i++) {
    const day = start + i;
    const net = usaNet.v[i] / usaNet.v[i - 1];
    const move = day > spStart ? (at(sp, day) / at(sp, day - 1)) * (net / (at(usaPrice, day) / at(usaPrice, day - 1))) : net;
    level *= move;
    v.push(Number(level.toPrecision(7)));
  }
  return { start: usaNet.start, v };
}

const series = {};
const more = {};
console.log("Federal Reserve…");
series.NASDAQ100 = pack(await fred("NASDAQ100"));
more.NASDAQCOM = pack(await fred("NASDAQCOM"));
const sp = pack(await fred("SP500"));
series.USD_RATE = pack(await fred("DFF")); // percent per year
// Short-term rate in euros: the ECB deposit rate, and before 1999 the German
// overnight rate (monthly average, held flat within each month).
series.EUR_RATE = pack(join(await fred("IRSTCI01DEM156N"), await fred("ECBDFR")));
// Dollars for one euro. Before 1999 the euro is rebuilt from the German
// mark at its fixed conversion rate (1 euro = 1.95583 marks); that older
// series is a monthly average, held flat within each month.
const marksPerDollar = await fred("EXGEUS");
const euro = await fred("DEXUSEU");
series.USD_PER_EUR = pack(join(marksPerDollar.map(([d, v]) => [d, 1.95583 / v]), euro));

for (const [id, code] of indices) {
  console.log("MSCI", id);
  series[id] = pack(await msci(code));
}
for (const [id, code] of moreIndices) {
  console.log("MSCI", id);
  more[id] = pack(await msci(code));
}
series.SP500 = sp500(sp, series.MSCI_USA, pack(await msci("984000", "STRD")));
for (const [asset] of cryptos) {
  console.log("Binance", asset);
  const recent = await binance(asset + "USDT");
  series[asset] = pack(seeded.has(asset) ? join(await seed("kraken-spot-" + asset), recent) : recent);
}

await mkdir(new URL("../public/data/more/", import.meta.url), { recursive: true });
const out = { updated: new Date().toISOString().slice(0, 10), cryptos, series };
await writeFile(new URL("../public/data/series.json", import.meta.url), JSON.stringify(out));
for (const [id, s] of Object.entries(more)) {
  await writeFile(new URL(`../public/data/more/${id}.json`, import.meta.url), JSON.stringify(s));
}
for (const [id, s] of Object.entries({ ...series, ...more })) console.log(id.padEnd(12), s.start, "→", toIso(toDay(s.start) + s.v.length - 1));
