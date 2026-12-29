// 把每個專案的資料來源都跑一次。一個來源壞掉不影響其他的。
import type { Store } from '../store/db.ts';
import type { Config } from '../store/paths.ts';
import { syncGit } from './git.ts';
import { syncNotion } from './notion.ts';
import { syncGa4 } from './ga4.ts';

export interface SyncReport { project: string; source: string; ok: boolean; detail: string }

export async function syncAll(store: Store, cfg: Config): Promise<SyncReport[]> {
  const out: SyncReport[] = [];
  for (const p of store.projects()) {
    const s = p.sources;
    if (s.git) {
      try { const r = await syncGit(store, p, s.git); out.push({ project: p.name, source: 'git', ok: true, detail: `新推進 ${r.added}、待辦 ${r.steps}` }); }
      catch (e) { out.push({ project: p.name, source: 'git', ok: false, detail: (e as Error).message }); }
    }
    if (s.notion) {
      const token = cfg.notion[s.notion.workspace];
      if (!token) out.push({ project: p.name, source: 'notion', ok: false, detail: `config.json 沒有「${s.notion.workspace}」的 Notion 金鑰` });
      else {
        try { const r = await syncNotion(store, p, s.notion, token); out.push({ project: p.name, source: 'notion', ok: true, detail: `新推進 ${r.added}、待辦 ${r.steps}` }); }
        catch (e) { out.push({ project: p.name, source: 'notion', ok: false, detail: (e as Error).message }); }
      }
    }
    if (s.ga4) {
      try { const r = await syncGa4(store, p, s.ga4, cfg.ga4.keyFile); out.push({ project: p.name, source: 'ga4', ok: true, detail: `${r.days} 天的瀏覽數` }); }
      catch (e) { out.push({ project: p.name, source: 'ga4', ok: false, detail: (e as Error).message }); }
    }
  }
  store.setKv('lastSync', new Date().toISOString());
  store.setKv('lastSyncReport', JSON.stringify(out));
  return out;
}
