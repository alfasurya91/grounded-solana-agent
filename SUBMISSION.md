# Submission — paste-ready (CoinGecko × Superteam Earn, Long Tail: AI Agents)

**Title:** Grounded — Solana token due-diligence agent (every number cited, none invented)

**One-liner:** Paste a ticker or a Solana mint; the agent resolves it on CoinGecko, reads the mint account on Solana mainnet, and stamps a due-diligence memo where every figure traces to a named endpoint and timestamp.

**Links (fill before submitting):**
- Live demo / repo: https://github.com/alfasurya91/grounded-solana-agent
- Video (≤3 min): <VIDEO_URL>
- Screenshots: `screenshots/01-home.png`, `screenshots/02-usdc-memo.png` (+ 1–2 more from the video shoot: SOL memo, watch brief)

---

## Description

Most token "AI agents" hallucinate the numbers they analyse. Grounded is built the other way: it is an autonomous due-diligence agent whose every figure is either copied from a named CoinGecko/Solana response or shown as arithmetic on those figures.

Give it a ticker (`SOL`), a CoinGecko id (`jupiter-exchange-solana`), or a raw Solana mint address. On its own it:

1. **Resolves** the token via CoinGecko `/search` or the Solana contract lookup (exact-symbol, best-rank wins — "SOL" never resolves to a clone).
2. **Reads Solana mainnet** (`getAccountInfo`, jsonParsed): mint authority, freeze authority, decimals, supply, SPL Token vs Token-2022, slot. The two classic rug vectors, from chain state — with stablecoin-aware context (USDC's live freeze authority is labelled a compliance trust assumption, not a rug flag).
3. **Computes grounded metrics**: volume/market-cap liquidity, FDV dilution, circulating ratio, 7-day volatility and worst drawdown from the 168-point sparkline, distance from ATH.
4. **Adds category context**: token move vs its CoinGecko categories' 24h moves.
5. **Flags risks with printed evidence** and stamps a verdict: GROUNDED / CAUTION / HIGH RISK / INSUFFICIENT DATA.
6. **Watch mode** monitors a list and prints "why did it move" briefs when a 24h move crosses your threshold — grounded in category + SOL benchmark, explicitly claiming no cause it cannot source.

Verified live on 2026-12-10: SOL memo (rank #7, $59.24, −5.70% 24h vs Smart Contract Platform category −5.34%); USDC mint memo (contract lookup → rank #4, on-chain supply 8,036,719,603 at slot 479,857,669, both authorities identified); watch pass fired a brief for SOL (−5.74% ≥ 5% threshold) and correctly stayed silent on JUP (−3.16%).

Zero npm dependencies, Node 18+, **no API keys required** — a judge runs `node agent.js SOL` or `node server.js` and it works. Optional CoinGecko Demo key unlocks onchain DEX pools; optional LLM narration is fenced off from the facts. If CoinGecko rate-limits, a bundled real snapshot is used and labelled `mode: SNAPSHOT` with its capture time — never passed off as live.

## How CoinGecko API is used

CoinGecko data drives the whole product: `/search` (resolution), `/coins/markets` with sparkline + 7d change (price/mcap/FDV/volume/supply/ATH/volatility), `/coins/{id}` (categories + Solana platform map), `/coins/solana/contract/{address}` (mint → coin), `/coins/categories` (category context), and with a Demo key `/onchain/networks/solana/tokens/{address}/pools` (top DEX pools). Every call records endpoint + fetch timestamp; each memo ends with a SOURCES list, and derived figures show their inputs.

## How Solana is used

Read-only mainnet RPC `getAccountInfo` on the mint account: mint/freeze authorities, decimals, raw and adjusted supply, owning program, slot. The agent never signs or sends a transaction and needs no wallet — Solana integration as verification, the safe shape for due diligence. An unlisted mint still gets an on-chain memo with an INSUFFICIENT DATA verdict instead of fabricated market data.

## Attribution

Market data by CoinGecko (coingecko.com/en/api). Chain state via Solana mainnet RPC.
