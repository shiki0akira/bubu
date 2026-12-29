// 指令：bubu start | sync | brief | mcp | import <檔案>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from './store/db.ts';
import { Bubu } from './service.ts';
import { bubuHome, loadConfig } from './store/paths.ts';
import { syncAll } from './connectors/sync.ts';
import { startScheduler, startServer } from './server/server.ts';

const [cmd = 'start', ...args] = process.argv.slice(2);

async function main() {
  if (cmd === 'mcp') { const { startMcp } = await import('./mcp/server.ts'); return startMcp(); }
  const cfg = loadConfig();
  const b = new Bubu(new Store());
  switch (cmd) {
    case 'start': {
      startServer(b, cfg);
      startScheduler(b, cfg);
      console.log(`步步已啟動：http://localhost:${cfg.port}`);
      console.log(`資料夾：${bubuHome()}（設定檔 config.json、資料庫 bubu.db）`);
      return;
    }
    case 'sync': {
      for (const r of await syncAll(b.store, cfg)) console.log(`${r.ok ? '✓' : '✗'} ${r.project} / ${r.source}：${r.detail}`);
      return;
    }
    case 'brief': {
      console.log(b.brief().text);
      return;
    }
    case 'import': {
      // 一次放進多個專案：[{ name, url, stage, role, sources, checkpoint: { title, due, criteria }, steps: [] }]
      const file = args[0] ?? join(bubuHome(), 'projects.json');
      const list = JSON.parse(readFileSync(file, 'utf8'));
      for (const x of list) {
        if (b.store.projects().some(p => p.name === x.name)) { console.log(`略過（已存在）：${x.name}`); continue; }
        const p = b.addProject({ name: x.name, url: x.url, stage: x.stage ?? 0, sources: x.sources ?? {} });
        if (x.role && x.role !== p.role) {
          if (x.role === 'parked') b.park(p.id, x.review ?? new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10), x.parkNote ?? '');
          else b.store.updateProject(p.id, { role: x.role });
        }
        if (x.checkpoint) b.setCheckpoint(p.id, x.checkpoint.title, x.checkpoint.due ?? null, x.checkpoint.criteria ?? []);
        for (const t of x.steps ?? []) b.store.upsertStep({ projectId: p.id, text: t, source: 'manual' });
        console.log(`已加入：${x.name}（${b.store.project(p.id)!.role}）`);
      }
      return;
    }
    default:
      console.log('用法：bubu start | sync | brief | mcp | import <projects.json>');
  }
}

main().catch(e => { console.error(e.message ?? e); process.exit(1); });
