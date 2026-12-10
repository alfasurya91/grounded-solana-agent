'use strict';
/**
 * Grounded — the due-diligence engine.
 * Rule of the house: every figure in a memo is either (a) copied from a named
 * endpoint response, or (b) arithmetic on those figures, shown with its inputs.
 * Nothing is estimated, and a missing field is reported as missing.
 */
const cg = require('./coingecko');
const sol = require('./solana');
const snapshot = require('../snapshot.json');

/* ---------- formatting (display only; raw values stay in the JSON) ---------- */
const fmtUsd = (n) => n == null || !isFinite(n) ? 'not reported'
  : Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)}B`
  : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M`
  : Math.abs(n) >= 1 ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  : `$${n.toPrecision(4)}`;
const fmtPct = (n, d = 2) => n == null || !isFinite(n) ? 'not reported' : `${n >= 0 ? '+' : ''}${n.toFixed(d)}%`;
const fmtNum = (n) => n == null || !isFinite(n) ? 'not reported' : Math.round(n).toLocaleString('en-US');

/* ---------- derived metrics: pure arithmetic on sourced inputs ---------- */
function derive(m) {
  const spark = (m.sparkline_in_7d && m.sparkline_in_7d.price) || [];
  let vol7d = null, drawdown7d = null, range7d = null;
  if (spark.length > 10) {
    const rets = [];
    for (let i = 1; i < spark.length; i++) if (spark[i - 1] > 0) rets.push(Math.log(spark[i] / spark[i - 1]));
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
    vol7d = sd * 100; // % stdev per sparkline interval (~hourly), not annualised
    let peak = -Infinity, worst = 0;
    for (const p of spark) { peak = Math.max(peak, p); worst = Math.min(worst, p / peak - 1); }
    drawdown7d = worst * 100;
    range7d = (Math.max(...spark) / Math.min(...spark) - 1) * 100;
  }
  return {
    volumeToMcap: m.market_cap ? m.total_volume / m.market_cap : null,
    fdvToMcap: m.market_cap && m.fully_diluted_valuation ? m.fully_diluted_valuation / m.market_cap : null,
    circulatingRatio: m.total_supply ? m.circulating_supply / m.total_supply : null,
    rangePosition24h: m.high_24h > m.low_24h
      ? (m.current_price - m.low_24h) / (m.high_24h - m.low_24h) : null,
    vol7dPerIntervalPct: vol7d, drawdown7dPct: drawdown7d, range7dPct: range7d,
    sparkPoints: spark.length,
  };
}

/* ---------- risk flags: each cites the value that triggered it ---------- */
function flagsFor(m, d, chain, cats) {
  const f = [];
  const add = (level, text, evidence) => f.push({ level, text, evidence });
  const isStable = cats.some((c) => /stablecoin/i.test(c.name));

  if (chain && chain.exists && chain.isMint) {
    if (chain.mintAuthority) add(isStable ? 'note' : 'high',
      isStable ? 'Mint authority is live — expected for a regulated stablecoin issuer, still a trust assumption'
               : 'Mint authority is live — supply can be inflated by one key',
      `mintAuthority=${chain.mintAuthority} (Solana RPC)`);
    else add('good', 'Mint authority renounced — on-chain supply cannot grow', 'mintAuthority=null (Solana RPC)');
    if (chain.freezeAuthority) add(isStable ? 'note' : 'high',
      isStable ? 'Freeze authority is live — issuer can freeze holder accounts (compliance feature, and a trust assumption)'
               : 'Freeze authority is live — holder accounts can be frozen by one key',
      `freezeAuthority=${chain.freezeAuthority} (Solana RPC)`);
    else add('good', 'Freeze authority renounced — nobody can freeze holder accounts', 'freezeAuthority=null (Solana RPC)');
    if (chain.token2022) add('note', 'Token-2022 program — extensions may add transfer hooks/fees; check before integrating', `owner=${chain.ownerProgram}`);
    const conc = chain.concentration;
    if (conc) {
      const pct = (x) => `${(x * 100).toFixed(1)}%`;
      if (conc.top10Share > 0.5) add('high', `Holder concentration: top 10 token accounts hold ${pct(conc.top10Share)} of supply (largest ${pct(conc.top1Share)}) — a few accounts can move or dump this market; note vaults/exchanges inflate this, verify owners`,
        `getTokenLargestAccounts top10/supply = ${pct(conc.top10Share)}, largest=${conc.largestAccount}`);
      else if (conc.top10Share > 0.3) add('note', `Holder concentration is material: top 10 token accounts hold ${pct(conc.top10Share)} of supply (largest ${pct(conc.top1Share)}); vaults/exchanges may inflate this`,
        `getTokenLargestAccounts top10/supply = ${pct(conc.top10Share)}`);
      else add('good', `Supply is not concentrated in a few accounts: top 10 hold ${pct(conc.top10Share)}`,
        `getTokenLargestAccounts top10/supply = ${pct(conc.top10Share)}`);
    }
  } else if (chain && chain.exists && !chain.isMint) {
    add('high', 'Address exists on Solana but is not a mint account', `owner=${chain.ownerProgram}`);
  } else if (chain && !chain.exists) {
    add('high', 'Address not found on Solana mainnet', chain.address);
  }

  if (!m) { add('high', 'No CoinGecko listing resolved — no market data to ground a memo on', 'search/contract lookup returned nothing'); return f; }
  if (d.volumeToMcap != null && d.volumeToMcap < 0.01)
    add('high', 'Thin trading: 24h volume is under 1% of market cap — exits may move the price',
      `volume/mcap = ${fmtUsd(m.total_volume)} / ${fmtUsd(m.market_cap)} = ${d.volumeToMcap.toFixed(4)}`);
  else if (d.volumeToMcap != null && d.volumeToMcap >= 0.05)
    add('good', 'Active trading relative to size', `volume/mcap = ${d.volumeToMcap.toFixed(4)}`);
  if (m.market_cap != null && m.market_cap < 10_000_000)
    add('high', 'Micro-cap: under $10M market cap', `market_cap=${fmtUsd(m.market_cap)}`);
  if (m.market_cap_rank != null && m.market_cap_rank > 500)
    add('note', 'Long-tail listing: ranked below #500 by market cap', `market_cap_rank=${m.market_cap_rank}`);
  if (d.fdvToMcap != null && d.fdvToMcap > 2)
    add('note', 'Fully diluted value is more than 2× market cap — future unlocks/emissions can dilute holders',
      `FDV/mcap = ${d.fdvToMcap.toFixed(2)}×`);
  if (d.circulatingRatio != null && d.circulatingRatio < 0.5)
    add('note', 'Less than half of total supply circulates', `circulating/total = ${(d.circulatingRatio * 100).toFixed(1)}%`);
  if (m.ath_change_percentage != null && m.ath_change_percentage < -80 && !isStable)
    add('note', 'Trading more than 80% below its all-time high', `ath_change_percentage=${fmtPct(m.ath_change_percentage, 1)} (ATH ${fmtUsd(m.ath)} on ${(m.ath_date || '').slice(0, 10)})`);
  if (d.vol7dPerIntervalPct != null && d.vol7dPerIntervalPct > 2)
    add('note', 'High 7-day volatility', `stdev of log returns over ${d.sparkPoints} sparkline points = ${d.vol7dPerIntervalPct.toFixed(2)}% per interval; worst 7d drawdown ${fmtPct(d.drawdown7dPct, 1)}`);
  if (m.price_change_percentage_24h != null && Math.abs(m.price_change_percentage_24h) > 20)
    add('note', 'Large 24h move — check the watch brief before acting', `price_change_percentage_24h=${fmtPct(m.price_change_percentage_24h)}`);
  return f;
}

function verdictFor(flags, hasMarket) {
  if (!hasMarket) return { label: 'INSUFFICIENT DATA', why: 'no CoinGecko market data resolved; on-chain facts only' };
  const high = flags.filter((x) => x.level === 'high').length;
  const note = flags.filter((x) => x.level === 'note').length;
  if (high >= 2) return { label: 'HIGH RISK', why: `${high} high-severity flags` };
  if (high === 1 || note >= 3) return { label: 'CAUTION', why: `${high} high, ${note} caution flags` };
  return { label: 'GROUNDED', why: 'no high-severity flags in the checked data — not a buy signal' };
}

/* ---------- resolution: ticker / CoinGecko id / Solana mint ---------- */
async function resolve(input, sources) {
  const q = String(input).trim();
  if (sol.isMintAddress(q)) {
    try {
      const { data, source } = await cg.coinBySolanaContract(q);
      sources.push(source);
      return { id: data.id, mint: q, via: 'CoinGecko contract lookup for the mint address' };
    } catch (e) {
      if (e instanceof cg.RateLimitError) throw e;
      return { id: null, mint: q, via: 'mint address (no CoinGecko contract match)' };
    }
  }
  // Hyphenated input is almost certainly a CoinGecko id — try it directly.
  // Plain tickers go through /search (one call saved against the rate limit).
  if (q.includes('-')) {
    const direct = await cg.markets([q.toLowerCase()]);
    sources.push(direct.source);
    if (direct.data.length) return { id: direct.data[0].id, mint: null, via: 'exact CoinGecko id', market: direct.data[0] };
  }
  const { data, source } = await cg.search(q);
  sources.push(source);
  const coins = (data.coins || []).filter((c) => c.market_cap_rank != null)
    .sort((a, b) => a.market_cap_rank - b.market_cap_rank);
  const exact = coins.find((c) => c.symbol.toLowerCase() === q.toLowerCase())
             || coins.find((c) => c.id === q.toLowerCase()) || coins[0];
  if (!exact) return { id: null, mint: null, via: 'search returned no ranked coin' };
  return { id: exact.id, mint: null, via: `CoinGecko /search "${q}" → ${exact.id} (rank #${exact.market_cap_rank})` };
}

function snapshotFallback(input) {
  const q = String(input).trim().toLowerCase();
  const m = snapshot.markets.find((x) => x.id === q || x.symbol === q ||
    (snapshot.solanaMints[x.id] && snapshot.solanaMints[x.id] === String(input).trim()));
  return m || null;
}

/** Full autonomous analysis. Returns a structured memo; render with toText(). */
async function analyze(input) {
  const sources = [];
  const generatedAt = new Date().toISOString();
  let mode = 'live';
  let resolved, market = null, detail = null, cats = [], chain = null, pools = null;

  try {
    resolved = await resolve(input, sources);
    if (resolved.id) {
      if (resolved.market) market = resolved.market;
      else { const r = await cg.markets([resolved.id]); sources.push(r.source); market = r.data[0] || null; }
      const d = await cg.coin(resolved.id); sources.push(d.source); detail = d.data;
    }
  } catch (e) {
    if (!(e instanceof cg.RateLimitError)) throw e;
    const snap = snapshotFallback(input);
    if (!snap) throw new Error(`${e.message}. No bundled snapshot for "${input}" (snapshot covers: ${snapshot.markets.map((m) => m.symbol.toUpperCase()).join(', ')}). Wait ~60s or set COINGECKO_API_KEY.`);
    mode = 'snapshot';
    market = snap;
    resolved = { id: snap.id, mint: snapshot.solanaMints[snap.id] || null, via: 'bundled snapshot (CoinGecko rate-limited)' };
    detail = { categories: snapshot.categories[snap.id] || [], platforms: resolved.mint ? { solana: resolved.mint } : {} };
    sources.push({ endpoint: `bundled snapshot.json (real CoinGecko response captured ${snapshot.capturedAt})`, fetchedAt: snapshot.capturedAt });
  }

  // Solana leg: mint from the input, or from CoinGecko's platform map.
  const mint = resolved.mint || (detail && detail.platforms && detail.platforms.solana) || null;
  if (mint && sol.isMintAddress(mint)) {
    try { chain = await sol.inspectMint(mint); sources.push(chain.source); }
    catch (e) { chain = { address: mint, exists: false, error: e.message }; }
    if (process.env.COINGECKO_API_KEY) {
      try {
        const p = await cg.solanaPools(mint); sources.push(p.source);
        pools = (p.data.data || []).slice(0, 3).map((x) => ({
          name: x.attributes.name, reserveUsd: x.attributes.reserve_in_usd,
          volume24hUsd: x.attributes.volume_usd && x.attributes.volume_usd.h24,
        }));
      } catch { pools = null; /* pools are enrichment, never fatal */ }
    }
  }

  // Category context (live only; snapshot carries category names without moves).
  const catNames = (detail && detail.categories) || [];
  if (mode === 'live' && catNames.length) {
    try {
      const c = await cg.categories(); sources.push(c.source);
      cats = c.data.filter((x) => catNames.includes(x.name))
        .sort((a, b) => (/ecosystem|portfolio|index/i.test(a.name) ? 1 : 0) - (/ecosystem|portfolio|index/i.test(b.name) ? 1 : 0))
        .slice(0, 4)
        .map((x) => ({ name: x.name, marketCap: x.market_cap, change24h: x.market_cap_change_24h }));
    } catch { cats = catNames.map((name) => ({ name, marketCap: null, change24h: null })); }
  } else cats = catNames.map((name) => ({ name, marketCap: null, change24h: null }));

  const derived = market ? derive(market) : null;
  const flags = flagsFor(market, derived, chain, cats);
  return {
    product: 'Grounded — Solana token due-diligence agent',
    input: String(input), resolvedVia: resolved.via, mode, generatedAt,
    token: market ? { id: market.id, symbol: market.symbol.toUpperCase(), name: market.name, rank: market.market_cap_rank }
                   : { id: null, symbol: null, name: null, rank: null },
    market, derived, categories: cats, solana: chain, pools,
    flags, verdict: verdictFor(flags, !!market), sources,
    disclaimer: 'Data memo, not financial advice. Figures are only as fresh as their cited timestamps.',
  };
}

/* ---------- optional LLM narration: clearly fenced off from the facts ---------- */
async function narrate(memo) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const facts = JSON.stringify({ token: memo.token, market: memo.market && {
    price: memo.market.current_price, mcap: memo.market.market_cap, volume: memo.market.total_volume,
    change24h: memo.market.price_change_percentage_24h }, derived: memo.derived,
    flags: memo.flags, verdict: memo.verdict });
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-4o-mini', temperature: 0,
        messages: [{ role: 'system', content: 'Summarise ONLY the supplied JSON facts in 3 sentences. Invent no numbers, no causes, no advice.' },
                   { role: 'user', content: facts }] }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return `(narration unavailable: HTTP ${res.status})`;
    const j = await res.json();
    return j.choices[0].message.content.trim();
  } catch (e) { return `(narration unavailable: ${e.message})`; }
}

/* ---------- text rendering: every figure keeps its citation ---------- */
function toText(memo) {
  const m = memo.market, d = memo.derived, L = [];
  const cite = (i) => memo.sources[i] ? ` [${memo.sources[i].endpoint}, ${memo.sources[i].fetchedAt}]` : '';
  L.push('='.repeat(72));
  L.push(`GROUNDED MEMO — ${memo.token.name || memo.input}${memo.token.symbol ? ` (${memo.token.symbol})` : ''}` +
         `${memo.token.rank ? ` · CoinGecko rank #${memo.token.rank}` : ''}`);
  L.push(`Generated ${memo.generatedAt} · mode: ${memo.mode.toUpperCase()} · resolved via ${memo.resolvedVia}`);
  L.push('='.repeat(72));
  if (m) {
    L.push('', 'MARKET (CoinGecko /coins/markets)');
    L.push(`  Price            ${fmtUsd(m.current_price)}  (last_updated ${m.last_updated})`);
    L.push(`  24h change       ${fmtPct(m.price_change_percentage_24h)}   7d change ${fmtPct(m.price_change_percentage_7d_in_currency)}`);
    L.push(`  24h range        ${fmtUsd(m.low_24h)} – ${fmtUsd(m.high_24h)}  (${d.rangePosition24h == null ? 'range position n/a' : d.rangePosition24h < 0 ? 'price below the reported 24h low — fields updated at different moments' : d.rangePosition24h > 1 ? 'price above the reported 24h high — fields updated at different moments' : 'price sits at ' + (d.rangePosition24h * 100).toFixed(0) + '% of range'})`);
    L.push(`  Market cap       ${fmtUsd(m.market_cap)}   FDV ${fmtUsd(m.fully_diluted_valuation)} (FDV/mcap ${d.fdvToMcap ? d.fdvToMcap.toFixed(2) + '×' : 'n/a'})`);
    L.push(`  24h volume       ${fmtUsd(m.total_volume)}  (volume/mcap ${d.volumeToMcap != null ? d.volumeToMcap.toFixed(4) : 'n/a'})`);
    L.push(`  Supply           circulating ${fmtNum(m.circulating_supply)} / total ${fmtNum(m.total_supply)}` +
           `${d.circulatingRatio != null ? ` (${(d.circulatingRatio * 100).toFixed(1)}% circulating)` : ''}`);
    L.push(`  All-time high    ${fmtUsd(m.ath)} on ${(m.ath_date || '').slice(0, 10)}  (${fmtPct(m.ath_change_percentage, 1)} from ATH)`);
    if (d.vol7dPerIntervalPct != null)
      L.push(`  7d volatility    ${d.vol7dPerIntervalPct.toFixed(2)}% stdev/interval over ${d.sparkPoints} sparkline points; worst drawdown ${fmtPct(d.drawdown7dPct, 1)}; range ${d.range7dPct.toFixed(1)}%`);
  }
  if (memo.categories.length) {
    L.push('', 'CATEGORY CONTEXT (CoinGecko /coins/categories)');
    for (const c of memo.categories)
      L.push(`  ${c.name}: category mcap ${fmtUsd(c.marketCap)}, 24h ${fmtPct(c.change24h)}` +
             (m && c.change24h != null ? `  → token ${fmtPct(m.price_change_percentage_24h)} vs category ${fmtPct(c.change24h)}` : ''));
  }
  if (memo.solana) {
    const s = memo.solana;
    L.push('', `SOLANA MAINNET (RPC getAccountInfo, slot ${s.slot != null ? fmtNum(s.slot) : 'n/a'})`);
    L.push(`  Mint             ${s.address}`);
    if (s.exists && s.isMint) {
      L.push(`  Program          ${s.ownerProgram}${s.token2022 ? ' (Token-2022)' : ' (SPL Token)'}`);
      L.push(`  Decimals/supply  ${s.decimals} / ${fmtNum(s.supply)} (raw ${s.supplyRaw})`);
      L.push(`  Mint authority   ${s.mintAuthority || 'RENOUNCED (null)'}`);
      L.push(`  Freeze authority ${s.freezeAuthority || 'RENOUNCED (null)'}`);
      if (s.concentration) L.push(`  Concentration    top-1 account ${(s.concentration.top1Share * 100).toFixed(1)}% · top-10 ${(s.concentration.top10Share * 100).toFixed(1)}% of supply (getTokenLargestAccounts; vaults/exchanges inflate this)`);
      else L.push('  Concentration    missing — getTokenLargestAccounts returned nothing');
    } else L.push(`  ${s.error || (s.exists ? 'Account exists but is not a mint.' : 'Account not found on mainnet.')}`);
  } else L.push('', 'SOLANA MAINNET', '  No Solana mint known for this token (native asset or not on Solana) — no authority check possible.');
  if (memo.pools && memo.pools.length) {
    L.push('', 'TOP SOLANA DEX POOLS (CoinGecko onchain)');
    for (const p of memo.pools) L.push(`  ${p.name}: reserve ${fmtUsd(Number(p.reserveUsd))}, 24h volume ${fmtUsd(Number(p.volume24hUsd))}`);
  }
  L.push('', 'RISK FLAGS');
  const icon = { high: '[HIGH]', note: '[note]', good: '[ ok ]' };
  for (const f of memo.flags) L.push(`  ${icon[f.level]} ${f.text}\n         evidence: ${f.evidence}`);
  if (!memo.flags.length) L.push('  (none triggered by the checked data)');
  L.push('', `VERDICT: ${memo.verdict.label} — ${memo.verdict.why}`);
  L.push('', 'SOURCES (every figure above traces to one of these)');
  memo.sources.forEach((s, i) => L.push(`  ${i + 1}. ${s.endpoint} — fetched ${s.fetchedAt}`));
  L.push('', memo.disclaimer);
  return L.join('\n');
}

/** "Why did it move" brief for watch mode — context only, no invented cause. */
function moveBrief(m, cats, benchmark) {
  const d = derive(m);
  const lines = [`${m.name} (${m.symbol.toUpperCase()}) ${fmtPct(m.price_change_percentage_24h)} in 24h → ${fmtUsd(m.current_price)}`,
    `  volume/mcap ${d.volumeToMcap != null ? d.volumeToMcap.toFixed(4) : 'n/a'} (${fmtUsd(m.total_volume)} on ${fmtUsd(m.market_cap)})`,
    `  7d change ${fmtPct(m.price_change_percentage_7d_in_currency)}, ${fmtPct(m.ath_change_percentage, 1)} from ATH ${fmtUsd(m.ath)}`];
  for (const c of cats) if (c.change24h != null)
    lines.push(`  category "${c.name}" ${fmtPct(c.change24h)} in 24h → token ${m.price_change_percentage_24h >= c.change24h ? 'outperformed' : 'underperformed'} its category by ${Math.abs(m.price_change_percentage_24h - c.change24h).toFixed(2)} pts`);
  if (benchmark) lines.push(`  benchmark SOL ${fmtPct(benchmark.price_change_percentage_24h)} in 24h → move is ${Math.abs(m.price_change_percentage_24h - benchmark.price_change_percentage_24h) < 2 ? 'broadly market-wide' : 'largely token-specific'} by this comparison`);
  lines.push('  cause: no news/social source is connected, so no cause is claimed — the figures above are the grounded context.');
  return lines.join('\n');
}

module.exports = { analyze, narrate, toText, moveBrief, derive, fmtUsd, fmtPct };
