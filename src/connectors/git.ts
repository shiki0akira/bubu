// Git 連接器：最近的 commit → 推進；BACKLOG.md 的待辦 → 小步驟。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Store } from '../store/db.ts';
import type { GitSource, Project } from '../core/types.ts';
import { today } from '../core/dates.ts';

const run = promisify(execFile);

export interface Commit { hash: string; date: string; subject: string }

export async function readCommits(path: string, sinceDays = 30): Promise<Commit[]> {
  const { stdout } = await run('git', ['-C', path, 'log', `--since=${sinceDays}.days`, '--no-merges',
    '--date=format-local:%Y-%m-%d', '--pretty=format:%H%x1f%ad%x1f%s'], { maxBuffer: 10 * 1024 * 1024, windowsHide: true });
  return stdout.split('\n').filter(Boolean).map(l => { const [hash, date, subject] = l.split('\x1f'); return { hash, date, subject }; });
}

export interface BacklogItem { text: string; done: boolean; ref: string; ord: number }

/** 讀 Markdown 待辦：`- [ ] 事情`、`- [x] 做完的事`。 */
export function parseBacklog(md: string): BacklogItem[] {
  const out: BacklogItem[] = [];
  md.split(/\r?\n/).forEach((line, i) => {
    const m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.+?)\s*$/);
    if (!m) return;
    const text = m[2].replace(/\*\*|`/g, '').trim();
    const ref = createHash('sha1').update(text.split(/[：:（(]/)[0]).digest('hex').slice(0, 12);
    out.push({ text, done: m[1] !== ' ', ref, ord: i });
  });
  return out;
}

export async function syncGit(store: Store, p: Project, src: GitSource): Promise<{ added: number; steps: number }> {
  let added = 0;
  for (const c of await readCommits(src.path)) {
    if (store.addProgress({ projectId: p.id, date: c.date, text: c.subject, source: 'git', sourceRef: c.hash.slice(0, 12), confirmed: true })) added++;
  }
  let steps = 0;
  const file = join(src.path, src.backlog ?? 'BACKLOG.md');
  let md = '';
  try { md = await readFile(file, 'utf8'); } catch { return { added, steps }; }
  const items = parseBacklog(md);
  for (const it of items) {
    store.upsertStep({ projectId: p.id, text: it.text, source: 'backlog', sourceRef: it.ref, ord: 1000 + it.ord, doneDate: it.done ? today() : null });
    if (!it.done) steps++;
  }
  store.pruneSteps(p.id, 'backlog', items.map(i => i.ref));
  return { added, steps };
}
