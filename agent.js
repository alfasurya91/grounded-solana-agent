#!/usr/bin/env node
'use strict';
/**
 * Grounded — Solana token due-diligence agent (CLI)
 *   node agent.js SOL
 *   node agent.js jupiter-exchange-solana
 *   node agent.js EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v   (a Solana mint)
 *   node agent.js SOL --json
 *   node agent.js watch solana,jupiter-exchange-solana --threshold 5 [--once] [--interval 300]
 * No API key required. Optional: COINGECKO_API_KEY, OPENAI_API_KEY (see .env.example).
 */
const cg = require('./lib/coingecko');
const { analyze, narrate, toText, moveBrief } = require('./lib/memo');

const HELP = `Grounded — Solana token due-diligence agent
Usage:
  node agent.js <ticker|coingecko-id|solana-mint> [--json]
  node agent.js watch <id,id,...> --threshold <pct> [--once] [--interval <seconds>]
Examples:
  node agent.js SOL
  node agent.js EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
  node agent.js watch solana,jupiter-exchange-solana --threshold 5 --once`;

function flag(args, name, dflt) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : dflt;
}

async function watch(ids, threshold, intervalSec, once) {
  console.log(`Watching ${ids.join(', ')} — brief when |24h move| >= ${threshold}%` +
    (once ? ' (single pass)' : `, polling every ${intervalSec}s. Ctrl-C to stop.`));
  const alerted = new Set();
  for (;;) {
    try {
      const want = [...new Set([...ids, 'solana'])];
      const { data, source } = await cg.markets(want);
      const byId = Object.fromEntries(data.map((m) => [m.id, m]));
      let cats = [];
      try {
        const [all, ...details] = await Promise.all([cg.categories(), ...ids.map((id) => cg.coin(id))]);
        cats = details.map((d) => all.data.filter((c) => (d.data.categories || []).includes(c.name))
          .sort((a, b) => (/ecosystem|portfolio|index/i.test(a.name) ? 1 : 0) - (/ecosystem|portfolio|index/i.test(b.name) ? 1 : 0))
          .slice(0, 3)
          .map((c) => ({ name: c.name, change24h: c.market_cap_change_24h })));
      } catch { cats = ids.map(() => []); }
      console.log(`\n[${new Date().toISOString()}] checked ${ids.length} token(s) — ${source.endpoint}`);
      ids.forEach((id, i) => {
        const m = byId[id];
        if (!m) { console.log(`  ${id}: not returned by CoinGecko (unknown id?)`); return; }
        const move = m.price_change_percentage_24h;
        console.log(`  ${m.symbol.toUpperCase()} 24h ${move >= 0 ? '+' : ''}${move.toFixed(2)}%`);
        if (Math.abs(move) >= threshold && !alerted.has(id)) {
          alerted.add(id);
          console.log(`\n--- WHY DID IT MOVE? ${m.name} ---\n${moveBrief(m, cats[i], id === 'solana' ? null : byId.solana)}\n`);
        }
        if (Math.abs(move) < threshold) alerted.delete(id); // re-arm when it calms down
      });
    } catch (e) {
      console.error(`watch pass failed: ${e.message}${once ? '' : ' — retrying next interval'}`);
      if (once) process.exitCode = 1;
    }
    if (once) return;
    await new Promise((r) => setTimeout(r, intervalSec * 1000));
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args[0] === 'help') { console.log(HELP); return; }
  if (args[0] === 'watch') {
    const ids = (args[1] || 'solana').split(',').map((s) => s.trim()).filter(Boolean);
    await watch(ids, Number(flag(args, '--threshold', 5)),
      Number(flag(args, '--interval', 300)), args.includes('--once'));
    return;
  }
  const input = args[0] === 'analyze' ? args[1] : args[0];
  if (!input) { console.log(HELP); process.exitCode = 1; return; }
  const memo = await analyze(input);
  if (args.includes('--json')) { console.log(JSON.stringify(memo, null, 2)); return; }
  console.log(toText(memo));
  const narration = await narrate(memo);
  if (narration) console.log(`\n--- OPTIONAL LLM NARRATION (not part of the grounded facts above) ---\n${narration}`);
}

main().catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
