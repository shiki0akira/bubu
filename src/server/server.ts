// 本機服務：只聽 127.0.0.1，提供儀表板和 API，並定時同步、產生早上簡報。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Bubu } from '../service.ts';
import { syncAll } from '../connectors/sync.ts';
import { loadConfig } from '../store/paths.ts';
import { today } from '../core/dates.ts';
import { askClaude } from '../ai/claude.ts';
import { routes } from './routes.ts';

const DASH = fileURLToPath(new URL('../../dashboard/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8' };

async function readBody(r: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of r) { size += c.length; if (size > 1_000_000) throw new Error('資料太大'); chunks.push(c as Buffer); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function startServer(b: Bubu, cfg = loadConfig()) {
  const table = routes(b, askClaude(cfg), () => syncAll(b.store, cfg));
  const allowedHosts = new Set([`127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`]);
  const server = createServer(async (rq, res) => {
    try {
      // 擋掉別的網站透過瀏覽器打本機服務（DNS rebinding、跨站請求）
      if (!allowedHosts.has(rq.headers.host ?? '')) return send(res, 403, { error: 'host not allowed' });
      const url = new URL(rq.url ?? '/', `http://${rq.headers.host}`);
      if (url.pathname.startsWith('/api/')) {
        if (rq.method !== 'GET' && rq.headers['x-bubu'] !== '1') return send(res, 403, { error: 'missing header' });
        const route = table.find(([m, re]) => m === rq.method && re.test(url.pathname));
        if (!route) return send(res, 404, { error: '沒有這個 API' });
        const params = url.pathname.match(route[1])!.slice(1);
        const body = rq.method === 'GET' ? {} : await readBody(rq);
        return send(res, 200, await route[2](body, params));
      }
      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
      const file = normalize(join(DASH, rel));
      if (!file.startsWith(normalize(DASH))) return send(res, 403, { error: 'forbidden' });
      const data = await readFile(file).catch(() => null);
      if (!data) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    } catch (e) {
      send(res, 400, { error: (e as Error).message });
    }
  });
  server.listen(cfg.port, '127.0.0.1');
  return server;
}

/** 每 30 分鐘同步一次；每天 briefHour 點後第一次跑時產生簡報。 */
export function startScheduler(b: Bubu, cfg = loadConfig(), log: (m: string) => void = console.log) {
  const tick = async () => {
    try {
      const rep = await syncAll(b.store, cfg);
      const bad = rep.filter(r => !r.ok);
      if (bad.length) log('同步有問題：' + bad.map(r => `${r.project}/${r.source}：${r.detail}`).join('；'));
      const t = today();
      if (new Date().getHours() >= cfg.briefHour && !b.store.getKv('brief:' + t)) { b.brief(t); log('已產生今天的簡報'); }
    } catch (e) { log('同步失敗：' + (e as Error).message); }
  };
  tick();
  return setInterval(tick, 30 * 60 * 1000);
}
