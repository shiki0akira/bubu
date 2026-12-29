// Notion 連接器：用使用者自己的「內部整合」金鑰讀計畫資料庫。
// 做完的任務 → 推進；還沒做的 → 小步驟（進行中優先、日期近的優先）。
import type { Store } from '../store/db.ts';
import type { NotionSource, Project } from '../core/types.ts';
import { addDays, today, ymd } from '../core/dates.ts';

const API = 'https://api.notion.com/v1';
const VERSION = '2022-06-28';

export interface NotionTask { id: string; title: string; status: string; edited: string; date: string | null }

function text(prop: any): string {
  if (!prop) return '';
  const arr = prop.title ?? prop.rich_text ?? [];
  return arr.map((x: any) => x.plain_text).join('').trim();
}

export async function queryTasks(token: string, src: NotionSource, fetchImpl: typeof fetch = fetch): Promise<NotionTask[]> {
  const out: NotionTask[] = [];
  let cursor: string | undefined;
  do {
    const res = await fetchImpl(`${API}/databases/${src.database}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
    });
    if (!res.ok) {
      const msg = res.status === 401 ? '金鑰不對' : res.status === 404 ? '找不到資料庫：記得在 Notion 把資料庫分享給這個整合' : `Notion 回應 ${res.status}`;
      throw new Error(msg);
    }
    const data: any = await res.json();
    for (const pg of data.results) {
      const props = pg.properties ?? {};
      const st = props[src.statusProp];
      const dateProp = src.dateProp ? props[src.dateProp]?.date?.start ?? null : null;
      out.push({
        id: pg.id,
        title: text(props[src.titleProp]),
        status: st?.status?.name ?? st?.select?.name ?? '',
        edited: ymd(new Date(pg.last_edited_time)),
        date: dateProp ? String(dateProp).slice(0, 10) : null,
      });
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return out;
}

export async function syncNotion(store: Store, p: Project, src: NotionSource, token: string, fetchImpl: typeof fetch = fetch) {
  const tasks = await queryTasks(token, src, fetchImpl);
  const since = addDays(today(), -30);
  let added = 0;
  for (const t of tasks) {
    if (src.doneValues.includes(t.status) && t.edited >= since && t.title) {
      if (store.addProgress({ projectId: p.id, date: t.edited, text: t.title, source: 'notion', sourceRef: t.id, confirmed: true })) added++;
    }
  }
  // 小步驟：進行中先，再來是日期最近的未開始；只取前 8 個，太遠的未來不放
  const horizon = addDays(today(), 21);
  const todo = tasks
    .filter(t => src.todoValues.includes(t.status) && t.title && (!t.date || t.date <= horizon))
    .sort((a, b) => (src.todoValues.indexOf(b.status) - src.todoValues.indexOf(a.status)) || (a.date ?? '9999').localeCompare(b.date ?? '9999'))
    .slice(0, 8);
  todo.forEach((t, i) => store.upsertStep({ projectId: p.id, text: t.title, source: 'notion', sourceRef: t.id, ord: 500 + i }));
  // 已經在 Notion 完成的步驟，也在這裡標完成
  for (const t of tasks.filter(t => src.doneValues.includes(t.status))) {
    const s = store.steps().find(x => x.source === 'notion' && x.sourceRef === t.id && !x.doneDate);
    if (s) store.completeStep(s.id, t.edited);
  }
  store.pruneSteps(p.id, 'notion', todo.map(t => t.id));
  return { added, steps: todo.length };
}
