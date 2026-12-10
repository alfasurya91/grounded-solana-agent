# Grounded — Solana token due-diligence agent

**Paste a ticker, a CoinGecko id, or a Solana mint address. The agent resolves it,
checks the mint on Solana mainnet, and writes a due-diligence memo where every
figure cites its endpoint and timestamp. Nothing invented; missing data is said
out loud.**

Built for the CoinGecko × Superteam Earn hackathon — Long Tail track, AI Agents.
Zero npm dependencies, Node 18+. Runs with **no API keys at all**.

**Repo:** https://github.com/alfasurya91/grounded-solana-agent · **Demo video:** https://youtu.be/IwtO-ceO7os

Unlike a chat wrapper, Grounded is deterministic: same data in, same memo out,
with a `watch` mode that monitors tokens unattended and only speaks when a
threshold breaks — and explicitly claims no cause it cannot cite.

![Grounded web UI](screenshots/01-home.png)

![Grounded memo for the USDC mint](screenshots/02-usdc-memo.png)

## Run it (30 seconds)

```bash
node agent.js SOL                                            # by ticker
node agent.js jupiter-exchange-solana                        # by CoinGecko id
node agent.js EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v   # by Solana mint
node agent.js SOL --json                                     # structured memo
node agent.js watch solana,jupiter-exchange-solana --threshold 5          # monitor
node agent.js watch solana,jupiter-exchange-solana --threshold 5 --once   # one pass
node server.js                                               # web UI → http://localhost:3000
```

No `npm install` — there is nothing to install. Optional keys live in
`.env.example` (copy to `.env`, then `set -a; . ./.env; set +a`).

## What the agent does on its own

1. **Resolves** the input: mint address → CoinGecko contract lookup; ticker →
   `/search` (exact-symbol match, best rank wins, so "SOL" never resolves to a
   clone); hyphenated input → treated as a CoinGecko id.
2. **Reads the chain**: if a Solana mint is known (from the input, or from
   CoinGecko's platform map), it calls Solana mainnet RPC `getAccountInfo`
   (jsonParsed) and reports mint authority, freeze authority, decimals, supply,
   program (SPL Token vs Token-2022) and slot. These two authorities are the
   classic Solana rug vectors — read from chain state, never from a listing page.
3. **Computes grounded metrics** from the returned series only: volume/market-cap
   liquidity ratio, FDV/market-cap dilution, circulating ratio, 7-day volatility
   (stdev of log returns over the 168-point sparkline), worst 7-day drawdown,
   distance from ATH, 24h range position.
4. **Adds category context**: the token's 24h move against its CoinGecko
   categories' 24h moves, so "down 6%" becomes "down 6% while its category fell 5.3%".
5. **Flags risks with evidence** — every flag prints the value that triggered it —
   and stamps a verdict: `GROUNDED` / `CAUTION` / `HIGH RISK` / `INSUFFICIENT DATA`.
   Stablecoins get contextualised authority flags (a live freeze authority is a
   compliance feature for USDC and a rug vector for a memecoin; the memo says which).
6. **Watch mode** polls a list and, when a 24h move crosses your threshold, prints
   a "why did it move" brief grounded in category + SOL-benchmark context. It
   explicitly claims **no cause** — no news source is connected, so none is invented.

If CoinGecko rate-limits the keyless endpoints, the agent falls back to
`snapshot.json` — real responses captured 2026-12-10 — and labels the memo
`mode: SNAPSHOT` with the capture timestamp. It never passes stale data off as live.

Optional LLM narration (`OPENAI_API_KEY`, any OpenAI-compatible endpoint) is
printed under its own heading, fenced off from the grounded facts, temperature 0,
instructed to invent no numbers. Default is a deterministic template: judges need no keys.

## How CoinGecko API is used

CoinGecko data *is* the product — resolution, market figures, category context
and (with a key) DEX pools all come from it:

| Endpoint | What it drives |
|---|---|
| `GET /api/v3/search?query=` | Ticker/name → coin resolution |
| `GET /api/v3/coins/markets?vs_currency=usd&ids=&sparkline=true&price_change_percentage=7d` | Price, mcap, FDV, volume, supply, ATH, 24h/7d change, 7d sparkline (volatility/drawdown) |
| `GET /api/v3/coins/{id}` | Categories + platform map (finds the Solana mint for ticker inputs) |
| `GET /api/v3/coins/solana/contract/{address}` | Mint address → listed coin |
| `GET /api/v3/coins/categories` | Category market cap + 24h move for context |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/pools` | Top Solana DEX pools by reserve (only with `COINGECKO_API_KEY`, sent as `x-cg-demo-api-key`) |

Every call records `{endpoint, fetchedAt}`; the memo's SOURCES section lists them,
and derived figures show their inputs (e.g. `volume/mcap = $16.30B / $69.75B = 0.2337`).

## How Solana is used

- **Mainnet RPC, read-only**: `getAccountInfo` (jsonParsed) on
  `https://api.mainnet-beta.solana.com` (override with `SOLANA_RPC_URL`).
- The memo reports the mint/freeze authorities, decimals, raw + adjusted supply,
  owning program and the slot the state was read at.
- The agent **never signs or sends a transaction** and needs no wallet. Solana
  integration is verification, not custody — the safe shape for a due-diligence tool.
- A mint with no CoinGecko listing still gets an on-chain memo with an
  `INSUFFICIENT DATA` verdict instead of a fabricated market section.

## Sample output (real run, 2026-12-10)

`node agent.js EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`

```text
========================================================================
GROUNDED MEMO — USDC (USDC) · CoinGecko rank #4
Generated 2026-12-10T15:55:45.848Z · mode: LIVE · resolved via CoinGecko contract lookup for the mint address
========================================================================

MARKET (CoinGecko /coins/markets)
  Price            $0.9998  (last_updated 2026-12-10T15:54:44.000Z)
  24h change       -0.01%   7d change +0.05%
  24h range        $0.9997 – $1  (price sits at 24% of range)
  Market cap       $69.75B   FDV $69.85B (FDV/mcap 1.00×)
  24h volume       $16.30B  (volume/mcap 0.2337)
  Supply           circulating 69,764,475,776 / total 69,869,089,820 (99.9% circulating)
  All-time high    $1.04 on 2018-11-14  (-4.2% from ATH)
  7d volatility    0.01% stdev/interval over 168 sparkline points; worst drawdown -0.1%; range 0.2%

CATEGORY CONTEXT (CoinGecko /coins/categories)
  Stablecoins: category mcap $278.27B, 24h +0.09%  → token -0.01% vs category +0.09%
  USD Stablecoin: category mcap $275.62B, 24h +0.09%  → token -0.01% vs category +0.09%
  Fiat-backed Stablecoin: category mcap $266.25B, 24h +0.03%  → token -0.01% vs category +0.03%
  Made in USA: category mcap $249.26B, 24h -2.17%  → token -0.01% vs category -2.17%

SOLANA MAINNET (RPC getAccountInfo, slot 479,857,669)
  Mint             EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
  Program          TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA (SPL Token)
  Decimals/supply  6 / 8,036,719,603 (raw 8036719602714096)
  Mint authority   BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG
  Freeze authority 7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar

RISK FLAGS
  [note] Mint authority is live — expected for a regulated stablecoin issuer, still a trust assumption
         evidence: mintAuthority=BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG (Solana RPC)
  [note] Freeze authority is live — issuer can freeze holder accounts (compliance feature, and a trust assumption)
         evidence: freezeAuthority=7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar (Solana RPC)
  [ ok ] Active trading relative to size
         evidence: volume/mcap = 0.2337

VERDICT: GROUNDED — no high-severity flags in the checked data — not a buy signal

SOURCES (every figure above traces to one of these)
  1. GET api.coingecko.com/api/v3/coins/solana/contract/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v — fetched 2026-12-10T15:55:47.025Z
  2. GET api.coingecko.com/api/v3/coins/markets — fetched 2026-12-10T15:55:47.879Z
  3. GET api.coingecko.com/api/v3/coins/usd-coin — fetched 2026-12-10T15:55:48.443Z
  4. Solana RPC getAccountInfo (api.mainnet-beta.solana.com) — fetched 2026-12-10T15:55:49.484Z
  5. GET api.coingecko.com/api/v3/coins/categories — fetched 2026-12-10T15:55:49.830Z

Data memo, not financial advice. Figures are only as fresh as their cited timestamps.
```

Watch mode, same day — SOL crossed the 5% threshold, JUP did not:

```text
Watching solana, jupiter-exchange-solana — brief when |24h move| >= 5% (single pass)

[2026-12-10T15:56:14.622Z] checked 2 token(s) — GET api.coingecko.com/api/v3/coins/markets
  SOL 24h -5.74%

--- WHY DID IT MOVE? Solana ---
Solana (SOL) -5.74% in 24h → $59.21
  volume/mcap 0.0987 ($3.47B on $35.16B)
  7d change -8.05%, -79.8% from ATH $293.31
  category "Smart Contract Platform" -5.34% in 24h → token underperformed its category by 0.40 pts
  category "Layer 1 (L1)" -5.37% in 24h → token underperformed its category by 0.37 pts
  category "Proof of Stake (PoS)" -4.00% in 24h → token underperformed its category by 1.74 pts
  category "Made in USA" -2.17% in 24h → token underperformed its category by 3.57 pts
  category "CoinList Launchpad" -5.50% in 24h → token underperformed its category by 0.24 pts
  cause: no news/social source is connected, so no cause is claimed — the figures above are the grounded context.

  JUP 24h -3.16%
```

## Layout

```
agent.js          CLI: analyze + watch
server.js         web UI + /api/analyze + /api/health (zero deps)
lib/coingecko.js  CoinGecko client, citation recording, rate-limit handling
lib/solana.js     Solana RPC mint inspection
lib/memo.js       resolution, metrics, flags, verdict, rendering, narration
public/index.html forensic-ledger memo UI (verdict stamp, cited sources)
snapshot.json     real captured responses for labelled rate-limit fallback
screenshots/      UI captures from live runs
```

## Analyst sample — JUP memo with onchain pools, 2026-12-10T17:13:48Z

Run live with complimentary Analyst access for the pools leg
(`GET /onchain/networks/solana/tokens/{mint}/pools`, pro-api; no key is
committed — set your own key to reproduce). `node agent.js JUP` at
2026-12-10T17:13:49Z: rank #82, $0.1988, −1.51% 24h vs DEX category −1.29%,
mcap $659.79M, FDV/mcap 2.07×, volume/mcap 0.0629, mint and freeze authority
both renounced on mainnet (slot 479,879,538). The onchain pools leg adds what
the CEX-style volume figure hides:

| Pool | DEX | 24h volume | Reserve | 24h change |
|---|---|---:|---:|---:|
| JUP/SOL | Orca | $1,556,738 | $418,606 | −1.63% |
| JUP/SOL | Meteora | $979,735 | $1,380,573 | −0.90% |
| JUP/USDC | Meteora | $164,700 | $179,593 | −0.61% |
| JUP/JitoSOL | Meteora | $62,945 | $296,394 | −0.65% |
| JUP/SOL | Meteora | $72,225 | $163,015 | −1.49% |

Top-5 pools sum to **$2.84M of 24h volume — about 6.8% of JUP's $41.51M
total 24h volume** — and the deepest reserve ($1.38M, Meteora JUP/SOL) is not
the busiest pool (Orca, $418,606 reserve turning over 3.7×/day). Every figure
above traces to the cited endpoint and timestamp; holder concentration was
rate-limited on public RPC in this run and the memo said so out loud.

## Limits, stated plainly

- Keyless CoinGecko calls are rate-limited; heavy use wants a free Demo key.
- Authority checks cover mint/freeze, plus holder concentration via
  `getTokenLargestAccounts` (top-1/top-10 share of supply; public RPC may
  rate-limit it, in which case the memo says so). LP lock and Token-2022
  extension details are future work, and the memo does not pretend otherwise.
- A `GROUNDED` verdict means "no high-severity flags in the checked data".
  It is not a buy signal. This is a data memo, not financial advice.

## Attribution

Market data by [CoinGecko](https://www.coingecko.com/en/api). Chain state via
Solana mainnet RPC. Built for CoinGecko × Superteam Earn (Long Tail — AI Agents).
