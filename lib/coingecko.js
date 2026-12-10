'use strict';
/** CoinGecko client. Public keyless endpoints by default; if COINGECKO_API_KEY
 *  is set it is sent as x-cg-demo-api-key (Demo plan) and the onchain pools
 *  endpoint is enabled. Every call records {endpoint, fetchedAt} for citation. */
const BASE = 'https://api.coingecko.com/api/v3';
const cache = new Map(); // url -> {at, data}
const TTL_MS = 60_000;

class RateLimitError extends Error {}

async function get(path, { ttl = TTL_MS } = {}) {
  const url = BASE + path;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return { data: hit.data, source: hit.source, cached: true };
  const headers = { accept: 'application/json' };
  if (process.env.COINGECKO_API_KEY) headers['x-cg-demo-api-key'] = process.env.COINGECKO_API_KEY;
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new Error(`CoinGecko unreachable (${path}): ${e.message}`);
  }
  const fetchedAt = new Date().toISOString();
  if (res.status === 429) throw new RateLimitError(`CoinGecko rate limit (429) on ${path}`);
  if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${path}`);
  const data = await res.json();
  const source = { endpoint: `GET api.coingecko.com/api/v3${path.split('?')[0]}`, fetchedAt };
  cache.set(url, { at: Date.now(), data, source });
  return { data, source, cached: false };
}

const search = (q) => get(`/search?query=${encodeURIComponent(q)}`);
const markets = (ids) =>
  get(`/coins/markets?vs_currency=usd&ids=${ids.map(encodeURIComponent).join(',')}` +
      `&sparkline=true&price_change_percentage=7d`);
const coin = (id) =>
  get(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`);
const coinBySolanaContract = (address) =>
  get(`/coins/solana/contract/${encodeURIComponent(address)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`);
const categories = () => get('/coins/categories', { ttl: 5 * 60_000 });
/** Onchain DEX pools — only attempted with a Demo/Pro key (keyless returns 401). */
const solanaPools = (address) =>
  get(`/onchain/networks/solana/tokens/${encodeURIComponent(address)}/pools`);

module.exports = { search, markets, coin, coinBySolanaContract, categories, solanaPools, RateLimitError };
