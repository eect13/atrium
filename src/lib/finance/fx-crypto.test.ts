import assert from "node:assert/strict";
import { test } from "node:test";
import { moneyQuote } from "../core/format.ts";
import { WATCH_CATALOG } from "../core/types.ts";
import { phpPerUnit } from "./books.ts";
import {
  BINANCE_PAIRS,
  cryptoGroupOf,
  fxPairItem,
  matchQuery,
  parseFxPair,
  resolveSearchWatch,
} from "./market-board.ts";

test("parseFxPair parses standard, slash, and Yahoo shorthand pairs", () => {
  assert.deepEqual(parseFxPair("CNYPHP"), { id: "CNYPHP", base: "CNY", quote: "PHP", label: "CNY/PHP" });
  assert.deepEqual(parseFxPair("cny/php"), { id: "CNYPHP", base: "CNY", quote: "PHP", label: "CNY/PHP" });
  assert.deepEqual(parseFxPair("CNYPHP=X"), { id: "CNYPHP", base: "CNY", quote: "PHP", label: "CNY/PHP" });
  assert.deepEqual(parseFxPair("CNY=X"), { id: "USDCNY", base: "USD", quote: "CNY", label: "USD/CNY" });
  assert.deepEqual(parseFxPair("EURUSD"), { id: "EURUSD", base: "EUR", quote: "USD", label: "EUR/USD" });
  assert.equal(parseFxPair("USDUSD"), null);
  assert.equal(parseFxPair("USD=X"), null);
  assert.equal(parseFxPair("ZZZPHP"), null);
  assert.equal(parseFxPair("BDO"), null);
});

test("WATCH_CATALOG includes Chinese Yuan, global crosses, and expanded crypto", () => {
  const syms = new Set(WATCH_CATALOG.map((w) => w.symbol));
  for (const fx of ["USDPHP", "CNYPHP", "USDCNY", "EURPHP", "EURUSD", "JPYPHP", "USDJPY", "GBPPHP", "SGDPHP", "HKDPHP", "KRWPHP"]) {
    assert.equal(syms.has(fx), true, `missing FX pair ${fx}`);
  }
  for (const c of ["bitcoin", "ethereum", "solana", "ripple", "binancecoin", "dogecoin", "cardano", "tether", "usd-coin"]) {
    assert.equal(syms.has(c), true, `missing crypto ${c}`);
  }
  assert.ok(Object.keys(BINANCE_PAIRS).length >= 18);
  assert.equal(cryptoGroupOf("BTC"), "majors");
  assert.equal(cryptoGroupOf("SOL"), "l1");
  assert.equal(cryptoGroupOf("UNI"), "defi");
  assert.equal(cryptoGroupOf("DOGE"), "memes");
  assert.equal(cryptoGroupOf("USDT"), "stable");
  assert.equal(cryptoGroupOf("bitcoin"), "majors");
});

test("matchQuery hits yuan/rmb/chinese and btc usd queries", () => {
  const cny = fxPairItem("CNY", "PHP");
  assert.equal(matchQuery("chinese yuan", cny), true);
  assert.equal(matchQuery("yuan", cny), true);
  assert.equal(matchQuery("rmb", cny), true);
  assert.equal(matchQuery("cny/php", cny), true);
  assert.equal(matchQuery("cny php", cny), true);
  assert.equal(matchQuery("peso", cny), true);

  const usdcny = fxPairItem("USD", "CNY");
  assert.equal(matchQuery("usdcny", usdcny), true);
  assert.equal(matchQuery("usd cny", usdcny), true);
  assert.equal(matchQuery("peso", usdcny), false);

  const btc = { label: "BTC", symbol: "bitcoin", name: "Bitcoin", kind: "crypto" };
  assert.equal(matchQuery("btc usd", btc), true);
  assert.equal(matchQuery("btc/usd", btc), true);
  assert.equal(matchQuery("bitcoin usd", btc), true);
  assert.equal(matchQuery("btc usdt", btc), true);
});

test("resolveSearchWatch canonicalizes Binance crypto and Yahoo FX pairs", () => {
  const doge = resolveSearchWatch({ symbol: "DOGE-USD", name: "Dogecoin USD", type: "CRYPTOCURRENCY", exch: "CCC" }, WATCH_CATALOG);
  assert.equal(doge.kind, "crypto");
  assert.equal(doge.symbol, "dogecoin");
  assert.equal(doge.label, "DOGE");

  const pepe = resolveSearchWatch({ symbol: "PEPE-USD", name: "Pepe USD", type: "CRYPTOCURRENCY", exch: "CCC" }, WATCH_CATALOG);
  assert.equal(pepe.kind, "crypto");
  assert.equal(pepe.symbol, "PEPE-USD");
  assert.equal(pepe.label, "PEPE");

  const cny = resolveSearchWatch({ symbol: "CNY=X", name: "USD/CNY", type: "CURRENCY", exch: "CCY" }, WATCH_CATALOG);
  assert.equal(cny.kind, "fx");
  assert.equal(cny.symbol, "USDCNY");
  assert.equal(cny.label, "USD/CNY");

  const cnyphp = resolveSearchWatch({ symbol: "CNYPHP=X", name: "CNY/PHP", type: "CURRENCY", exch: "CCY" }, WATCH_CATALOG);
  assert.equal(cnyphp.kind, "fx");
  assert.equal(cnyphp.symbol, "CNYPHP");
  assert.equal(cnyphp.label, "CNY/PHP");
});

test("moneyQuote keeps precision for sub-cent crypto and sub-unit JPY crosses", () => {
  assert.equal(moneyQuote(0.000018, "USD"), "$0.00001800");
  assert.equal(moneyQuote(0.38, "JPY"), "¥0.3800");
  assert.equal(moneyQuote(155, "JPY"), "¥155");
  assert.equal(moneyQuote(8.05, "PHP"), "₱8.05");
  assert.equal(moneyQuote(105_420, "USD"), "$105,420");
});

test("phpPerUnit converts CNY and other BOOK_CCY via fx.per", () => {
  const fx = { usdphp: 58, eurphp: 62, jpyphp: 0.38, gbpphp: 74, per: { CNY: 8.02, SGD: 43.1 } };
  assert.equal(phpPerUnit("CNY", fx), 8.02);
  assert.equal(phpPerUnit("SGD", fx), 43.1);
  assert.equal(phpPerUnit("PHP", fx), 1);
  assert.equal(phpPerUnit("USD", fx), 58);
});
