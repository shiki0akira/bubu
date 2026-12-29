// 線上試用版：沒有伺服器，整個步步都在瀏覽器裡跑。
import { Store } from '../src/store/db.ts';
import { Bubu } from '../src/service.ts';
import { routes } from '../src/server/routes.ts';
import { ask } from './ask.ts';
import { loadDemo } from './demo.ts';
import { DatabaseSync, loadSql } from './sqlite.ts';

const ready = loadSql().then(() => {
  const b = new Bubu(new Store('web'));
  const save = () => (b.store.db as unknown as DatabaseSync).save();
  return { save, table: [...routes(b, ask, () => []),
    ['POST', /^\/api\/demo$/, () => { loadDemo(b); return true; }] as const] };
});

(window as any).bubuReset = () => { DatabaseSync.clear(); location.reload(); };
(window as any).bubuApi = async (method: string, path: string, body?: unknown) => {
  const { table, save } = await ready;
  const r = table.find(([m, re]) => m === method && re.test(path));
  if (!r) throw new Error('沒有這個功能');
  const out = await (r[2] as any)(body ?? {}, path.match(r[1])!.slice(1));
  save();
  return structuredClone(out);
};
