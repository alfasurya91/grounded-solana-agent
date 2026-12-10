'use strict';
/** Solana mainnet checks via public JSON-RPC. No key, no wallet, read-only:
 *  the agent never signs or sends a transaction. */
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

/** Base58, 32–44 chars, and not a CoinGecko-style slug (those contain '-'). */
const isMintAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s).trim());

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status} on ${method}`);
  const body = await res.json();
  if (body.error) throw new Error(`Solana RPC ${method}: ${body.error.message}`);
  return { result: body.result, fetchedAt: new Date().toISOString() };
}

/**
 * Inspect a mint account: who can still mint, who can freeze holder accounts,
 * decimals and on-chain supply. These two authorities are the classic Solana
 * rug vectors, so they are read from chain state, never from a listing page.
 */
async function inspectMint(address) {
  const { result, fetchedAt } = await rpc('getAccountInfo', [address, { encoding: 'jsonParsed' }]);
  const source = { endpoint: `Solana RPC getAccountInfo (${new URL(RPC).host})`, fetchedAt };
  if (!result || !result.value) return { address, exists: false, source };
  const v = result.value;
  const info = v.data && v.data.parsed && v.data.parsed.info;
  const isMint = !!(info && v.data.parsed.type === 'mint');
  if (!isMint) {
    return { address, exists: true, isMint: false, ownerProgram: v.owner, slot: result.context.slot, source };
  }
  const supplyRaw = BigInt(info.supply);
  const supply = Number(supplyRaw) / 10 ** info.decimals;
  // Holder concentration: share of supply in the largest token accounts.
  // Note: largest accounts are often exchange/pool vaults, so this is a
  // concentration signal to investigate, not proof of one holder.
  let concentration = null;
  try {
    let la;
    try { la = await rpc('getTokenLargestAccounts', [address]); }
    catch { await new Promise((r) => setTimeout(r, 3000)); la = await rpc('getTokenLargestAccounts', [address]); }
    const accts = (la.result && la.result.value) || [];
    if (accts.length && supply > 0) {
      const amounts = accts.map((a) => a.uiAmount || 0);
      const top1 = amounts[0] / supply;
      const top10 = amounts.slice(0, 10).reduce((s, x) => s + x, 0) / supply;
      concentration = { accounts: accts.length, top1Share: top1, top10Share: top10,
        largestAccount: accts[0].address, slot: la.result.context.slot };
    }
  } catch { concentration = null; } // said out loud as missing in the memo
  return {
    address, exists: true, isMint: true,
    ownerProgram: v.owner, // Tokenkeg… = SPL Token, TokenzQd… = Token-2022
    token2022: v.owner.startsWith('TokenzQd'),
    decimals: info.decimals,
    supplyRaw: info.supply,
    supply,
    mintAuthority: info.mintAuthority || null,     // null = supply is fixed forever
    freezeAuthority: info.freezeAuthority || null, // null = nobody can freeze holders
    isInitialized: info.isInitialized,
    concentration,
    slot: result.context.slot,
    source,
  };
}

module.exports = { isMintAddress, inspectMint, RPC };
