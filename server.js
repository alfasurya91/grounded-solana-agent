#!/usr/bin/env node
'use strict';
/** Grounded web UI + JSON API. Zero dependencies: `node server.js` → http://localhost:3000 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { analyze, narrate } = require('./lib/memo');

const PORT = process.env.PORT || 3000;
const index = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(index);
    } else if (url.pathname === '/api/health') {
      json(200, { ok: true, product: 'Grounded', time: new Date().toISOString(),
        coingeckoKey: !!process.env.COINGECKO_API_KEY, narration: !!process.env.OPENAI_API_KEY });
    } else if (url.pathname === '/api/analyze') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json(400, { error: 'Pass ?q=<ticker|coingecko-id|solana-mint>' });
      const memo = await analyze(q);
      memo.narration = await narrate(memo); // null unless OPENAI_API_KEY is set
      json(200, memo);
    } else json(404, { error: 'not found' });
  } catch (e) {
    json(502, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`Grounded listening on http://localhost:${PORT}`));
