# Video script — Grounded (target 2:40, hard cap 3:00)

Record screen + voice. Pre-warm: run each command once before recording so
CoinGecko's keyless rate limit doesn't bite on camera; keep a Demo key in env
if available. Numbers on screen will differ from this script — narrate what
the screen shows, never the script's figures.

**0:00–0:20 — The problem (home page on screen)**
"Most token AI agents hallucinate the numbers they analyse. This is Grounded —
a due-diligence agent for Solana tokens where every number cites its endpoint
and timestamp. Nothing invented; missing data is said out loud."

**0:20–0:55 — Mint address in, memo out (paste USDC mint, click)**
"I paste a raw Solana mint — no ticker, no name. The agent resolves it through
CoinGecko's contract lookup: USDC, rank 4. Market section from /coins/markets.
Then it reads the mint account on Solana mainnet: supply, decimals, and the
two authorities that matter — who can still mint, who can freeze holders.
For USDC those are live, and the memo labels them correctly: a compliance
trust assumption, not a rug flag. Verdict stamp, and every source listed with
its fetch time."

**0:55–1:30 — Ticker + category context (run SOL in terminal)**
"Same agent, CLI, ticker input. SOL resolves via search. The useful line is
category context: SOL's 24-hour move against the Smart Contract Platform
category — so you can see whether it's the token or the whole sector.
Volatility and drawdown are computed from the 7-day sparkline, inputs shown."

**1:30–2:05 — Watch mode (terminal)**
"It also acts on its own. Watch mode polls a list; when a 24-hour move crosses
my threshold it prints a why-did-it-move brief — category comparison, SOL
benchmark, volume ratio. And it explicitly claims no cause, because no news
source is connected. A grounded agent says what it doesn't know."

**2:05–2:35 — Judge-proofing (show README + .env.example)**
"Zero dependencies, Node 18, no API keys required — clone and run. A free
CoinGecko Demo key adds onchain DEX pools; LLM narration is optional and
fenced off from the facts. If CoinGecko rate-limits, it falls back to a
bundled real snapshot and labels it SNAPSHOT with the capture time — never
passed off as live."

**2:35–2:50 — Close (memo on screen, stamp visible)**
"Grounded: CoinGecko data drives it, Solana chain state verifies it, and
every figure can be traced. That's the agent I'd trust with a long-tail token."

---
Checklist before upload: ≤3:00 runtime · repo link in description · no keys
visible in terminal/env · audio levels checked · 2–4 screenshots attached to
the submission (home, USDC memo, SOL CLI, watch brief).
