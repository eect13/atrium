import type { ScreenCap, ScreenPe, ScreenVol, ScreenYld, ScreenerId } from "../finance/screener";

export const MODULE_IDS = ["calendar", "weather", "clock", "notes", "finance", "news", "quotes", "system"] as const;
export type ModuleId = (typeof MODULE_IDS)[number];
/** Every routable view; the persisted view is checked against this (no hand list). */
export const VIEW_IDS = ["dashboard", ...MODULE_IDS, "options"] as const;
export type ViewId = (typeof VIEW_IDS)[number];
/** Saved view → current id (legacy aliases, unknown → fallback). */
export function toViewId(raw: unknown, fallback: ViewId): ViewId {
  // Card 188: Topic Finder became Feed › Topics; a saved "topics" view lands on Feed.
  const v = raw === "modules" ? "options" : raw === "topics" ? "news" : raw;
  return (VIEW_IDS as readonly unknown[]).includes(v) ? (v as ViewId) : fallback;
}
/** Feed sub-tabs (Form 185 A): Latest · Topics · Saved · Options. */
export type FeedPane = "latest" | "topics" | "saved" | "options";
/** Card 188: a saved Topic Finder view opens Feed › Topics once after the upgrade. */
export function landingFeedPane(rawView: unknown): FeedPane | undefined {
  return rawView === "topics" ? "topics" : undefined;
}
export type CalMode = "month" | "week" | "day" | "agenda";
/** Category id — defaults plus user-managed (see event-cats). */
export type EventCat = string;
export type EventSource = "local" | "ics" | "google";
export type WidgetKind = "weather" | "agenda" | "calendar" | "quote" | "finance" | "news" | "clock" | "system";
export type WatchKind = "crypto" | "fx" | "stock" | "global" | "cmdty";

export type BoardTab = "all" | "watcher" | "blue" | "reit" | "div" | "crypto" | "fx" | "global" | "cmdty" | "screen";
export type BoardSort = "name" | "chg" | "vol" | "last" | "pe" | "cap" | "wt";
export type SparkRange = "1d" | "1w" | "1m" | "3m" | "6m" | "1y";
export type ScreenId = ScreenerId;
export type StockTape = "auto" | "yahoo";

export const STOCK_TAPES = [
  { id: "auto" as const, label: "Auto", blurb: "PSE last from this desk. Yahoo for the PSEi index, global last, sparks, and PE." },
  { id: "yahoo" as const, label: "Yahoo", blurb: "Same as Auto — Yahoo dropped .PS names, so PSE last stays on this desk." },
] as const;

export function normalizeStockTape(raw?: string): StockTape {
  return raw === "yahoo" ? "yahoo" : "auto";
}

export type MarketPrefs = {
  spark: boolean;
  sparkRange: SparkRange;
  dualPhp: boolean;
  cryptoUsdt: boolean;
  compact: boolean;
  showVol: boolean;
  showTape: boolean;
  showMarkets: boolean;
  showBooks: boolean;
  cmdtyPhp: boolean;
  stockTape: StockTape;
  screen: ScreenId;
  screenPe: ScreenPe;
  screenCap: ScreenCap;
  screenVol: ScreenVol;
  screenYld: ScreenYld;
  home: "books" | "markets";
  tab: BoardTab;
  sort: BoardSort;
  sortDir: 1 | -1;
  /** Yahoo symbol for the left index on All. Empty follows the first open book until you pick. */
  baseIndex: string;
  /** Yahoo symbol for the right index on All. Any listed index, including another country's home. */
  compareIndex: string;
};

export const DEFAULT_MARKET_PREFS: MarketPrefs = {
  spark: true,
  sparkRange: "3m",
  dualPhp: true,
  cryptoUsdt: true,
  compact: false,
  showVol: true,
  showTape: true,
  showMarkets: true,
  showBooks: false,
  cmdtyPhp: false,
  stockTape: "auto",
  screen: "day_gainers",
  screenPe: "any",
  screenCap: "any",
  screenVol: "any",
  screenYld: "any",
  home: "markets",
  tab: "watcher",
  sort: "chg",
  sortDir: -1,
  baseIndex: "",
  compareIndex: "^NSEI",
};

/** Float / Windows-menu titles. Keep in sync with NAV module labels in atrium-app. */
export const WIDGET_LABEL: Record<WidgetKind, string> = {
  weather: "Weather",
  agenda: "Up next",
  calendar: "Calendar",
  quote: "Quotes",
  finance: "Finance",
  news: "Feed",
  clock: "Clock",
  system: "System",
};

export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  cat: EventCat;
  loc: string;
  source: EventSource;
  allDay?: boolean;
  /** Google calendar id when source is google — used to hide Family / other. */
  calId?: string;
  /** Google event id (the series master for a rule). Card 165 two-way sync. */
  remoteId?: string;
  /** Google etag, sent as If-Match so a stale write never overwrites a newer copy. */
  etag?: string;
  /** Which "Other calendars" source (ICS file / iCal URL) an ics event came from. */
  srcId?: string;
  /** Stored rule. Occurrences are painted for the visible range, not saved. */
  repeat?: "daily" | "weekly" | "monthly" | "yearly";
  repeatInterval?: number;
  /** Inclusive last instant (ISO). */
  repeatUntil?: string;
  repeatCount?: number;
  /** Preserved extra RRULE clauses (e.g. BYDAY=MO,WE,FR;WKST=MO) so edits don't destroy Google/ICS rules. */
  repeatExtra?: string;
  /** Master id on a painted occurrence. Not persisted. */
  seriesId?: string;
  /** Desk dates (YYYY-MM-DD) skipped without deleting the series. */
  skip?: string[];
  /** Minutes before start. Empty means no reminder. */
  reminder?: number;
  /** Optional chip color. Category color is used when this is empty. */
  color?: string;
  /** Display only. Google is not written back. */
  guests?: string;
  /** Card 174 K2 (Google): guests other than you, whether you organize it, its eventType when not "default", and the series it is a changed instance of. */
  guestCount?: number;
  organizerSelf?: boolean;
  eventType?: string;
  instanceOf?: string;
  meet?: string;
};

export type GCalDesk = {
  id: string;
  label: string;
  lane: "mine" | "family" | "other";
  /** Google accessRole; owner/writer are two-way, the rest view-only (Card 164). */
  accessRole?: string;
  primary?: boolean;
  /** Atrium-only colour (CAT_PALETTE id); never written to Google. */
  colour?: string;
};

export type NoteStroke = { color: string; w: number; pts: number[] };
export type NotePhoto = { id: string; src: string };
export type NoteCheck = { id: string; text: string; done: boolean };

export type StickyNote = {
  id: string;
  text: string;
  /** Plain title line (Windows Sticky Notes). Empty → first body line is shown. */
  title?: string;
  color: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  pinned: boolean;
  /** Card 204: native float kept on top. */
  onTop?: boolean;
  ink?: NoteStroke[];
  html?: string;
  photos?: NotePhoto[];
  book?: string;
  checks?: NoteCheck[];
  /** Last floating-desk box. Unpin parks the pad on the board; pin restores this. */
  fx?: number;
  fy?: number;
  fw?: number;
  fh?: number;
};

export type FloatWin = {
  id: string;
  kind: WidgetKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Card 204 (Card 203 S7): "Keep on top" survives a restart. */
  onTop?: boolean;
  /** Card 212 (Form 209): lock position = no drag/resize + click-through. */
  locked?: boolean;
  /** Card 212: stay behind windows (always on bottom; exclusive with onTop). */
  behind?: boolean;
  /** Card 212: card frame (shadow + outline). Off = frameless. */
  frame?: boolean;
  /** Rainmeter-style zero-background wallpaper skin for desktop floats. */
  ghost?: boolean;
};

export type AccountKind = "cash" | "bank" | "card" | "ewallet";
export type BooksLayout = "list" | "grid";
export type NotesLayout = "list" | "board";
export type TxKind = "expense" | "income" | "transfer" | "deposit";
export type TxStatus = "pending" | "cleared";

export const ACCOUNT_KINDS = [
  { id: "cash", label: "Cash" },
  { id: "bank", label: "Bank" },
  { id: "ewallet", label: "Wallet" },
  { id: "card", label: "Card" },
] as const;

export const TX_KINDS = [
  { id: "expense", label: "Expense" },
  { id: "income", label: "Income" },
  { id: "transfer", label: "Transfer" },
  { id: "deposit", label: "Deposit" },
] as const;

export const FINANCE_CATS = ["food", "trans", "bills", "fun", "income", "other"] as const;

export const BOOK_CCY = [
  "PHP",
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "KRW",
  "SGD",
  "HKD",
  "CNY",
  "AUD",
  "CAD",
  "CHF",
  "NZD",
  "INR",
  "THB",
  "MYR",
  "IDR",
  "VND",
  "TWD",
  "AED",
  "SAR",
  "QAR",
  "KWD",
  "BHD",
  "OMR",
  "TRY",
  "ILS",
  "ZAR",
  "BRL",
  "MXN",
  "NOK",
  "SEK",
  "DKK",
  "PLN",
  "CZK",
  "HUF",
  "RON",
  "RUB",
  "UAH",
  "NGN",
  "EGP",
  "KES",
  "PKR",
  "BDT",
  "LKR",
  "NPR",
  "MMK",
  "KHR",
  "BND",
  "FJD",
] as const;
export type BookCcy = (typeof BOOK_CCY)[number];
/** Tape last uses the same book list so every desk market can quote in its own unit. */
export const QUOTE_CCY = BOOK_CCY;
export type QuoteCcy = BookCcy;

export type Account = {
  id: string;
  name: string;
  balance: number;
  kind: AccountKind;
  currency?: BookCcy;
  number?: string;
  last4?: string;
  expiry?: string;
  cvc?: string;
  hidden?: boolean;
  hideNumber?: boolean;
};

export type Budget = { id: string; name: string; limit: number };

export type Tx = {
  id: string;
  date: string;
  payee: string;
  amount: number;
  cat: string;
  accountId?: string;
  memo?: string;
  kind?: TxKind;
  status?: TxStatus;
  transferToId?: string;
};

export type Books = {
  name: string;
  density: "comfortable" | "compact";
  mask?: boolean;
  currency: BookCcy;
  walletLayout?: BooksLayout;
  registerLayout?: BooksLayout;
};

export type WatchItem = {
  id: string;
  symbol: string;
  label: string;
  kind: WatchKind;
  name?: string;
  /** Kept so old backups still parse. Star is watcher membership now. */
  starred?: boolean;
  qty?: number;
  avg?: number;
};

export const WATCH_CATALOG: WatchItem[] = [
  { id: "ac", symbol: "AC", label: "AC", name: "Ayala Corp", kind: "stock" },
  { id: "acen", symbol: "ACEN", label: "ACEN", name: "ACEN", kind: "stock" },
  { id: "aev", symbol: "AEV", label: "AEV", name: "Aboitiz Equity", kind: "stock" },
  { id: "ali", symbol: "ALI", label: "ALI", name: "Ayala Land", kind: "stock" },
  { id: "areit", symbol: "AREIT", label: "AREIT", name: "AREIT", kind: "stock" },
  { id: "bdo", symbol: "BDO", label: "BDO", name: "BDO Unibank", kind: "stock" },
  { id: "bpi", symbol: "BPI", label: "BPI", name: "Bank of the PH Islands", kind: "stock" },
  { id: "cbc", symbol: "CBC", label: "CBC", name: "China Bank", kind: "stock" },
  { id: "cnpf", symbol: "CNPF", label: "CNPF", name: "Century Pacific", kind: "stock" },
  { id: "dmc", symbol: "DMC", label: "DMC", name: "DMCI Holdings", kind: "stock" },
  { id: "emi", symbol: "EMI", label: "EMI", name: "Emperador", kind: "stock" },
  { id: "glo", symbol: "GLO", label: "GLO", name: "Globe", kind: "stock" },
  { id: "gtcap", symbol: "GTCAP", label: "GTCAP", name: "GT Capital", kind: "stock" },
  { id: "ict", symbol: "ICT", label: "ICT", name: "ICTSI", kind: "stock" },
  { id: "jfc", symbol: "JFC", label: "JFC", name: "Jollibee", kind: "stock" },
  { id: "jgs", symbol: "JGS", label: "JGS", name: "JG Summit", kind: "stock" },
  { id: "ltg", symbol: "LTG", label: "LTG", name: "LT Group", kind: "stock" },
  { id: "mbt", symbol: "MBT", label: "MBT", name: "Metrobank", kind: "stock" },
  { id: "mer", symbol: "MER", label: "MER", name: "Meralco", kind: "stock" },
  { id: "monde", symbol: "MONDE", label: "MONDE", name: "Monde Nissin", kind: "stock" },
  { id: "mynld", symbol: "MYNLD", label: "MYNLD", name: "Maynilad", kind: "stock" },
  { id: "pgold", symbol: "PGOLD", label: "PGOLD", name: "Puregold", kind: "stock" },
  { id: "plus", symbol: "PLUS", label: "PLUS", name: "DigiPlus", kind: "stock" },
  { id: "rcr", symbol: "RCR", label: "RCR", name: "RL Commercial REIT", kind: "stock" },
  { id: "scc", symbol: "SCC", label: "SCC", name: "Semirara", kind: "stock" },
  { id: "sm", symbol: "SM", label: "SM", name: "SM Investments", kind: "stock" },
  { id: "smc", symbol: "SMC", label: "SMC", name: "San Miguel", kind: "stock" },
  { id: "smph", symbol: "SMPH", label: "SMPH", name: "SM Prime", kind: "stock" },
  { id: "tel", symbol: "TEL", label: "TEL", name: "PLDT", kind: "stock" },
  { id: "urc", symbol: "URC", label: "URC", name: "Universal Robina", kind: "stock" },
  { id: "btc", symbol: "bitcoin", label: "BTC", name: "Bitcoin", kind: "crypto" },
  { id: "eth", symbol: "ethereum", label: "ETH", name: "Ethereum", kind: "crypto" },
  { id: "sol", symbol: "solana", label: "SOL", name: "Solana", kind: "crypto" },
  { id: "xrp", symbol: "ripple", label: "XRP", name: "XRP", kind: "crypto" },
  { id: "bnb", symbol: "binancecoin", label: "BNB", name: "BNB", kind: "crypto" },
  { id: "doge", symbol: "dogecoin", label: "DOGE", name: "Dogecoin", kind: "crypto" },
  { id: "ada", symbol: "cardano", label: "ADA", name: "Cardano", kind: "crypto" },
  { id: "trx", symbol: "tron", label: "TRX", name: "TRON", kind: "crypto" },
  { id: "avax", symbol: "avalanche-2", label: "AVAX", name: "Avalanche", kind: "crypto" },
  { id: "link", symbol: "chainlink", label: "LINK", name: "Chainlink", kind: "crypto" },
  { id: "ton", symbol: "the-open-network", label: "TON", name: "Toncoin", kind: "crypto" },
  { id: "sui", symbol: "sui", label: "SUI", name: "Sui", kind: "crypto" },
  { id: "dot", symbol: "polkadot", label: "DOT", name: "Polkadot", kind: "crypto" },
  { id: "ltc", symbol: "litecoin", label: "LTC", name: "Litecoin", kind: "crypto" },
  { id: "bch", symbol: "bitcoin-cash", label: "BCH", name: "Bitcoin Cash", kind: "crypto" },
  { id: "shib", symbol: "shiba-inu", label: "SHIB", name: "Shiba Inu", kind: "crypto" },
  { id: "uni", symbol: "uniswap", label: "UNI", name: "Uniswap", kind: "crypto" },
  { id: "usdc", symbol: "usd-coin", label: "USDC", name: "USD Coin", kind: "crypto" },
  { id: "usdt", symbol: "tether", label: "USDT", name: "Tether", kind: "crypto" },
  { id: "usdphp", symbol: "USDPHP", label: "USD/PHP", name: "US Dollar", kind: "fx" },
  { id: "cnyphp", symbol: "CNYPHP", label: "CNY/PHP", name: "Chinese Yuan (RMB)", kind: "fx" },
  { id: "eurphp", symbol: "EURPHP", label: "EUR/PHP", name: "Euro", kind: "fx" },
  { id: "jpyphp", symbol: "JPYPHP", label: "JPY/PHP", name: "Japanese Yen", kind: "fx" },
  { id: "gbpphp", symbol: "GBPPHP", label: "GBP/PHP", name: "British Pound", kind: "fx" },
  { id: "sgdphp", symbol: "SGDPHP", label: "SGD/PHP", name: "Singapore Dollar", kind: "fx" },
  { id: "hkdphp", symbol: "HKDPHP", label: "HKD/PHP", name: "Hong Kong Dollar", kind: "fx" },
  { id: "krwphp", symbol: "KRWPHP", label: "KRW/PHP", name: "South Korean Won", kind: "fx" },
  { id: "twdphp", symbol: "TWDPHP", label: "TWD/PHP", name: "Taiwan Dollar", kind: "fx" },
  { id: "audphp", symbol: "AUDPHP", label: "AUD/PHP", name: "Australian Dollar", kind: "fx" },
  { id: "cadphp", symbol: "CADPHP", label: "CAD/PHP", name: "Canadian Dollar", kind: "fx" },
  { id: "chfphp", symbol: "CHFPHP", label: "CHF/PHP", name: "Swiss Franc", kind: "fx" },
  { id: "thbphp", symbol: "THBPHP", label: "THB/PHP", name: "Thai Baht", kind: "fx" },
  { id: "myrphp", symbol: "MYRPHP", label: "MYR/PHP", name: "Malaysian Ringgit", kind: "fx" },
  { id: "inrphp", symbol: "INRPHP", label: "INR/PHP", name: "Indian Rupee", kind: "fx" },
  { id: "aedphp", symbol: "AEDPHP", label: "AED/PHP", name: "UAE Dirham", kind: "fx" },
  { id: "usdcny", symbol: "USDCNY", label: "USD/CNY", name: "US Dollar / Chinese Yuan", kind: "fx" },
  { id: "eurusd", symbol: "EURUSD", label: "EUR/USD", name: "Euro / US Dollar", kind: "fx" },
  { id: "usdjpy", symbol: "USDJPY", label: "USD/JPY", name: "US Dollar / Yen", kind: "fx" },
  { id: "gbpusd", symbol: "GBPUSD", label: "GBP/USD", name: "Pound / US Dollar", kind: "fx" },
  { id: "usdsgd", symbol: "USDSGD", label: "USD/SGD", name: "US Dollar / Singapore Dollar", kind: "fx" },
  { id: "usdhkd", symbol: "USDHKD", label: "USD/HKD", name: "US Dollar / HK Dollar", kind: "fx" },
  { id: "usdkrw", symbol: "USDKRW", label: "USD/KRW", name: "US Dollar / Korean Won", kind: "fx" },
  { id: "audusd", symbol: "AUDUSD", label: "AUD/USD", name: "Australian Dollar / US Dollar", kind: "fx" },
  { id: "usdcad", symbol: "USDCAD", label: "USD/CAD", name: "US Dollar / Canadian Dollar", kind: "fx" },
  { id: "usdchf", symbol: "USDCHF", label: "USD/CHF", name: "US Dollar / Swiss Franc", kind: "fx" },
  { id: "psei", symbol: "PSEI.PS", label: "PSEi", name: "PSEi INDEX", kind: "global" },
  { id: "spx", symbol: "^GSPC", label: "S&P 500", name: "S&P 500", kind: "global" },
  { id: "dji", symbol: "^DJI", label: "DJIA", name: "Dow Jones", kind: "global" },
  { id: "ixic", symbol: "^IXIC", label: "Nasdaq", name: "Nasdaq Composite", kind: "global" },
  { id: "n225", symbol: "^N225", label: "Nikkei", name: "Nikkei 225", kind: "global" },
  { id: "hsi", symbol: "^HSI", label: "HSI", name: "Hang Seng", kind: "global" },
  { id: "ftse", symbol: "^FTSE", label: "FTSE", name: "FTSE 100", kind: "global" },
  { id: "dax", symbol: "^GDAXI", label: "DAX", name: "DAX", kind: "global" },
  { id: "cac", symbol: "^FCHI", label: "CAC 40", name: "CAC 40", kind: "global" },
  { id: "stoxx", symbol: "^STOXX50E", label: "SX5E", name: "Euro Stoxx 50", kind: "global" },
  { id: "asx", symbol: "^AXJO", label: "ASX 200", name: "S&P/ASX 200", kind: "global" },
  { id: "kospi", symbol: "^KS11", label: "KOSPI", name: "KOSPI", kind: "global" },
  { id: "sti", symbol: "^STI", label: "STI", name: "Straits Times", kind: "global" },
  { id: "nifty", symbol: "^NSEI", label: "Nifty", name: "Nifty 50", kind: "global" },
  { id: "tsx", symbol: "^GSPTSE", label: "TSX", name: "S&P/TSX", kind: "global" },
  { id: "aapl", symbol: "AAPL", label: "AAPL", name: "Apple", kind: "global" },
  { id: "msft", symbol: "MSFT", label: "MSFT", name: "Microsoft", kind: "global" },
  { id: "googl", symbol: "GOOGL", label: "GOOGL", name: "Alphabet", kind: "global" },
  { id: "amzn", symbol: "AMZN", label: "AMZN", name: "Amazon", kind: "global" },
  { id: "nvda", symbol: "NVDA", label: "NVDA", name: "NVIDIA", kind: "global" },
  { id: "meta", symbol: "META", label: "META", name: "Meta", kind: "global" },
  { id: "tsla", symbol: "TSLA", label: "TSLA", name: "Tesla", kind: "global" },
  { id: "brk", symbol: "BRK-B", label: "BRK.B", name: "Berkshire Hathaway", kind: "global" },
  { id: "jpm", symbol: "JPM", label: "JPM", name: "JPMorgan", kind: "global" },
  { id: "v", symbol: "V", label: "V", name: "Visa", kind: "global" },
  { id: "unh", symbol: "UNH", label: "UNH", name: "UnitedHealth", kind: "global" },
  { id: "xom", symbol: "XOM", label: "XOM", name: "Exxon Mobil", kind: "global" },
  { id: "lly", symbol: "LLY", label: "LLY", name: "Eli Lilly", kind: "global" },
  { id: "avgo", symbol: "AVGO", label: "AVGO", name: "Broadcom", kind: "global" },
  { id: "wmt", symbol: "WMT", label: "WMT", name: "Walmart", kind: "global" },
  { id: "0700hk", symbol: "0700.HK", label: "0700", name: "Tencent", kind: "global" },
  { id: "reliance", symbol: "RELIANCE.NS", label: "RIL", name: "Reliance", kind: "global" },
  { id: "7203t", symbol: "7203.T", label: "7203", name: "Toyota", kind: "global" },
  { id: "gold", symbol: "GC=F", label: "Gold", name: "Gold", kind: "cmdty" },
  { id: "silver", symbol: "SI=F", label: "Silver", name: "Silver", kind: "cmdty" },
  { id: "wti", symbol: "CL=F", label: "WTI", name: "Crude Oil WTI", kind: "cmdty" },
  { id: "brent", symbol: "BZ=F", label: "Brent", name: "Brent Crude", kind: "cmdty" },
  { id: "natgas", symbol: "NG=F", label: "Nat Gas", name: "Natural Gas", kind: "cmdty" },
  { id: "copper", symbol: "HG=F", label: "Copper", name: "Copper", kind: "cmdty" },
  { id: "platinum", symbol: "PL=F", label: "Platinum", name: "Platinum", kind: "cmdty" },
  { id: "corn", symbol: "ZC=F", label: "Corn", name: "Corn", kind: "cmdty" },
  { id: "wheat", symbol: "ZW=F", label: "Wheat", name: "Wheat", kind: "cmdty" },
  { id: "coffee", symbol: "KC=F", label: "Coffee", name: "Coffee", kind: "cmdty" },
];

/** Old PH-only factory desks pick up S&P 500 and Gold once. Custom global/cmdty lists stay as-is. */
export function withFactoryGlobals(watch: WatchItem[]): WatchItem[] {
  if (!watch.length) return watch;
  if (watch.some((w) => w.kind === "global" || w.kind === "cmdty")) return watch;
  const ph = ["bdo", "sm", "jfc"].some((id) => watch.some((w) => w.id === id));
  if (!ph) return watch;
  const extra = WATCH_CATALOG.filter((w) => w.id === "spx" || w.id === "gold");
  return extra.length ? [...watch, ...extra] : watch;
}

export type Feed = {
  id: string;
  name: string;
  url: string;
  category: string;
  enabled: boolean;
  /** Desk country for catalog grouping. Omitted on a pasted URL. */
  region?: string;
};

export type NewsItem = {
  title: string;
  link: string;
  desc: string;
  date: string;
  src: string;
  category: string;
  /** Explicit desk country from the feed. Never inferred from the headline or the publisher's HQ. */
  region?: string;
};

export type Profile = {
  name: string;
  city: string;
  lat: number | null;
  lon: number | null;
  tagline: string;
  /** Quiet default for weather hint and compare index. Not a gate on the watcher. */
  region: string;
  tz?: string;
  locale?: string;
  /** Country books on All. Watcher can hold any market regardless. */
  markets?: string[];
  /** Custom destination folder for desktop profile backups. Empty = Downloads/default. */
  backupDir?: string;
  /** When true, ask where to save each time (Save As / browser file picker). */
  backupPrompt?: boolean;
};

export const DEFAULT_TAGLINE = "";
