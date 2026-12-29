// SQLite 存取（Node 內建 node:sqlite，不用另外裝套件）。
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { bubuHome } from './paths.ts';
import { COLORS, type Checkpoint, type CheckpointStatus, type Criterion, type Idea, type Metric, type Proposal, type Progress, type ProgressSource, type Project, type Role, type Sources, type Step, type StepSource } from '../core/types.ts';
import { today } from '../core/dates.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', color TEXT NOT NULL,
  role TEXT NOT NULL, stage INTEGER NOT NULL DEFAULT 0, sources TEXT NOT NULL DEFAULT '{}',
  review TEXT, park_note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, due TEXT,
  criteria TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'open', decided_at TEXT);
CREATE TABLE IF NOT EXISTS progress (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, date TEXT NOT NULL, text TEXT NOT NULL,
  source TEXT NOT NULL, source_ref TEXT, confirmed INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL,
  UNIQUE(project_id, source, source_ref));
CREATE TABLE IF NOT EXISTS steps (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, text TEXT NOT NULL, done_date TEXT,
  source TEXT NOT NULL DEFAULT 'manual', source_ref TEXT, ord INTEGER NOT NULL DEFAULT 0,
  UNIQUE(project_id, source, source_ref));
CREATE TABLE IF NOT EXISTS ideas (
  id TEXT PRIMARY KEY, text TEXT NOT NULL, project_id TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS metrics (
  project_id TEXT NOT NULL, date TEXT NOT NULL, key TEXT NOT NULL, value REAL NOT NULL,
  PRIMARY KEY(project_id, date, key));
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL,
  UNIQUE(project_id, kind));
`;

// 舊資料庫補欄位（只加不刪）
const COLUMNS: Array<[string, string, string]> = [
  ['projects', 'purpose', "TEXT NOT NULL DEFAULT ''"],
  ['projects', 'plan_doc', "TEXT NOT NULL DEFAULT ''"],
  ['checkpoints', 'ord', 'INTEGER NOT NULL DEFAULT 0'],
  ['checkpoints', 'basis', "TEXT NOT NULL DEFAULT ''"],
  ['checkpoints', 'stage', 'INTEGER'],
  ['checkpoints', 'started', 'TEXT'],
  ['steps', 'note', "TEXT NOT NULL DEFAULT ''"],
];

type Row = Record<string, any>;
const id = () => randomUUID().slice(0, 8);

const toProject = (r: Row): Project => ({ id: r.id, name: r.name, url: r.url, color: r.color, role: r.role, stage: r.stage, sources: JSON.parse(r.sources), review: r.review ?? null, parkNote: r.park_note, created: r.created, purpose: r.purpose, planDoc: r.plan_doc });
const toCheckpoint = (r: Row): Checkpoint => ({ id: r.id, projectId: r.project_id, title: r.title, due: r.due ?? null, criteria: JSON.parse(r.criteria), status: r.status, decidedAt: r.decided_at ?? null, ord: r.ord, basis: r.basis, stage: r.stage ?? null, started: r.started ?? null });
const toProgress = (r: Row): Progress => ({ id: r.id, projectId: r.project_id, date: r.date, text: r.text, source: r.source, sourceRef: r.source_ref ?? null, confirmed: !!r.confirmed, created: r.created });
const toStep = (r: Row): Step => ({ id: r.id, projectId: r.project_id, text: r.text, doneDate: r.done_date ?? null, source: r.source, sourceRef: r.source_ref ?? null, ord: r.ord, note: r.note });
const toIdea = (r: Row): Idea => ({ id: r.id, text: r.text, projectId: r.project_id ?? null, created: r.created });

export class Store {
  db: DatabaseSync;
  constructor(file = join(bubuHome(), 'bubu.db')) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;');
    this.db.exec(SCHEMA);
    for (const [table, col, def] of COLUMNS) {
      const has = (this.db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).some(c => c.name === col);
      if (!has) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  }
  close() { this.db.close(); }
  private all(sql: string, ...p: any[]): Row[] { return this.db.prepare(sql).all(...p) as Row[]; }
  private get(sql: string, ...p: any[]): Row | undefined { return this.db.prepare(sql).get(...p) as Row | undefined; }
  private run(sql: string, ...p: any[]) { return this.db.prepare(sql).run(...p); }

  /** 全部成功或全部不算。 */
  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  // ---- 專案
  projects(): Project[] { return this.all('SELECT * FROM projects ORDER BY created, rowid').map(toProject); }
  project(pid: string): Project | undefined { const r = this.get('SELECT * FROM projects WHERE id=?', pid); return r && toProject(r); }
  addProject(p: { name: string; url?: string; role: Role; stage?: number; sources?: Sources; color?: string }): Project {
    const used = this.projects().map(x => x.color);
    const color = p.color ?? COLORS.find(c => !used.includes(c)) ?? COLORS[used.length % COLORS.length];
    const pid = id();
    this.run('INSERT INTO projects (id,name,url,color,role,stage,sources,created) VALUES (?,?,?,?,?,?,?,?)',
      pid, p.name, p.url ?? '', color, p.role, p.stage ?? 0, JSON.stringify(p.sources ?? {}), today());
    return this.project(pid)!;
  }
  updateProject(pid: string, patch: Partial<Omit<Project, 'id' | 'created'>>) {
    const cur = this.project(pid); if (!cur) throw new Error('找不到專案');
    const n = { ...cur, ...patch };
    if (patch.role === 'main') this.run("UPDATE projects SET role='keep' WHERE role='main' AND id<>?", pid);
    this.run('UPDATE projects SET name=?,url=?,color=?,role=?,stage=?,sources=?,review=?,park_note=?,purpose=?,plan_doc=? WHERE id=?',
      n.name, n.url, n.color, n.role, n.stage, JSON.stringify(n.sources), n.review, n.parkNote, n.purpose, n.planDoc, pid);
  }
  deleteProject(pid: string) {
    for (const t of ['checkpoints', 'progress', 'steps', 'metrics', 'proposals']) this.run(`DELETE FROM ${t} WHERE project_id=?`, pid);
    this.run('UPDATE ideas SET project_id=NULL WHERE project_id=?', pid);
    this.run('DELETE FROM projects WHERE id=?', pid);
  }

  // ---- 檢查點
  checkpoints(): Checkpoint[] { return this.all('SELECT * FROM checkpoints ORDER BY ord, rowid').map(toCheckpoint); }
  setCheckpoint(projectId: string, title: string, due: string | null, criteria: Criterion[]): Checkpoint {
    const open = this.get("SELECT * FROM checkpoints WHERE project_id=? AND status IN ('open','retry')", projectId);
    if (open) {
      this.run('UPDATE checkpoints SET title=?,due=?,criteria=? WHERE id=?', title, due, JSON.stringify(criteria), open.id);
      return toCheckpoint(this.get('SELECT * FROM checkpoints WHERE id=?', open.id)!);
    }
    const cid = id();
    const ord = Number(this.get("SELECT COALESCE(MAX(ord),0)+1 AS n FROM checkpoints WHERE project_id=? AND status<>'planned'", projectId)!.n);
    this.run('INSERT INTO checkpoints (id,project_id,title,due,criteria,ord,started) VALUES (?,?,?,?,?,?,?)', cid, projectId, title, due, JSON.stringify(criteria), ord, today());
    return toCheckpoint(this.get('SELECT * FROM checkpoints WHERE id=?', cid)!);
  }
  updateCheckpoint(cid: string, patch: { criteria?: Criterion[]; due?: string | null; status?: CheckpointStatus; started?: string }) {
    const r = this.get('SELECT * FROM checkpoints WHERE id=?', cid); if (!r) throw new Error('找不到檢查點');
    const c = { ...toCheckpoint(r), ...patch };
    this.run('UPDATE checkpoints SET criteria=?,due=?,status=?,decided_at=?,started=? WHERE id=?',
      JSON.stringify(c.criteria), c.due, c.status, patch.status && patch.status !== 'open' ? today() : c.decidedAt, c.started, cid);
  }
  insertCheckpoint(c: Omit<Checkpoint, 'id' | 'decidedAt'>) {
    this.run('INSERT INTO checkpoints (id,project_id,title,due,criteria,status,ord,basis,stage,started) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id(), c.projectId, c.title, c.due, JSON.stringify(c.criteria), c.status, c.ord, c.basis, c.stage, c.started);
  }
  /** 換新地圖時，拿掉還沒走完的檢查點；走過的留著。 */
  clearUnpassed(projectId: string) { this.run("DELETE FROM checkpoints WHERE project_id=? AND status<>'passed'", projectId); }

  // ---- AI 的提案（每個專案、每種只留最新一份）
  proposals(): Proposal[] {
    return this.all('SELECT * FROM proposals ORDER BY created').map(r => ({ id: r.id, projectId: r.project_id, kind: r.kind, payload: JSON.parse(r.payload), created: r.created }));
  }
  setProposal(projectId: string, kind: Proposal['kind'], payload: Proposal['payload']) {
    this.run('INSERT OR REPLACE INTO proposals (id,project_id,kind,payload,created) VALUES (?,?,?,?,?)', id(), projectId, kind, JSON.stringify(payload), Date.now());
  }
  deleteProposal(projectId: string, kind: Proposal['kind']) { this.run('DELETE FROM proposals WHERE project_id=? AND kind=?', projectId, kind); }

  // ---- 推進
  progress(since?: string): Progress[] {
    return (since ? this.all('SELECT * FROM progress WHERE date>=? ORDER BY date, created', since) : this.all('SELECT * FROM progress ORDER BY date, created')).map(toProgress);
  }
  /** 加一筆推進；同一個來源（例如同一個 commit）不會重複加。回傳是否新增。 */
  addProgress(p: { projectId: string; date: string; text: string; source: ProgressSource; sourceRef?: string | null; confirmed?: boolean }): boolean {
    const r = this.run('INSERT OR IGNORE INTO progress (id,project_id,date,text,source,source_ref,confirmed,created) VALUES (?,?,?,?,?,?,?,?)',
      id(), p.projectId, p.date, p.text, p.source, p.sourceRef ?? id(), p.confirmed === false ? 0 : 1, Date.now());
    return Number(r.changes) > 0;
  }
  confirmProgress(pid: string) { this.run('UPDATE progress SET confirmed=1 WHERE id=?', pid); }
  deleteProgress(pid: string) { this.run('DELETE FROM progress WHERE id=?', pid); }

  // ---- 小步驟
  steps(): Step[] { return this.all('SELECT * FROM steps ORDER BY ord, rowid').map(toStep); }
  upsertStep(s: { projectId: string; text: string; source: StepSource; sourceRef?: string | null; doneDate?: string | null; ord?: number }) {
    const ref = s.sourceRef ?? id();
    const ex = this.get('SELECT id FROM steps WHERE project_id=? AND source=? AND source_ref=?', s.projectId, s.source, ref);
    if (ex) { this.run('UPDATE steps SET text=?, done_date=COALESCE(done_date, ?), ord=COALESCE(?, ord) WHERE id=?', s.text, s.doneDate ?? null, s.ord ?? null, ex.id); return ex.id as string; }
    const sid = id();
    const ord = s.ord ?? Number(this.get('SELECT COALESCE(MAX(ord),0)+1 AS n FROM steps WHERE project_id=?', s.projectId)!.n);
    this.run('INSERT INTO steps (id,project_id,text,done_date,source,source_ref,ord) VALUES (?,?,?,?,?,?,?)', sid, s.projectId, s.text, s.doneDate ?? null, s.source, ref, ord);
    return sid;
  }
  /** 插到最前面，變成這個專案的下一步。 */
  addStepFirst(projectId: string, text: string, note: string, source: StepSource = 'ai') {
    const ord = Number(this.get('SELECT COALESCE(MIN(ord),0)-1 AS n FROM steps WHERE project_id=?', projectId)!.n);
    const sid = this.upsertStep({ projectId, text, source, ord });
    this.run('UPDATE steps SET note=? WHERE id=?', note, sid);
    return sid;
  }
  /** 排在某一步後面會用到的順序；null＝最前面。取中間值，不動 Notion、BACKLOG 同步進來的順序。 */
  ordAfter(projectId: string, after: string | null): number {
    const list = this.steps().filter(s => s.projectId === projectId && !s.doneDate);
    const k = after === null ? -1 : list.findIndex(s => s.id === after);
    if (after !== null && k < 0) throw new Error('找不到要排在後面的那一步，重新選一次');
    const a = list[k]?.ord, z = list[k + 1]?.ord;
    return a === undefined ? (z ?? 1) - 1 : z === undefined ? a + 1 : (a + z) / 2;
  }
  moveStepFirst(sid: string) {
    const r = this.get('SELECT project_id FROM steps WHERE id=?', sid); if (!r) throw new Error('找不到步驟');
    this.run('UPDATE steps SET ord=? WHERE id=?', this.ordAfter(r.project_id, null), sid);
  }
  clearAiSteps(projectId: string) { this.run("DELETE FROM steps WHERE project_id=? AND source='ai' AND done_date IS NULL", projectId); }
  completeStep(sid: string, date = today()): Step {
    const r = this.get('SELECT * FROM steps WHERE id=?', sid); if (!r) throw new Error('找不到步驟');
    this.run('UPDATE steps SET done_date=? WHERE id=?', date, sid);
    this.addProgress({ projectId: r.project_id, date, text: r.text, source: 'step', sourceRef: sid });
    return toStep({ ...r, done_date: date });
  }
  uncompleteStep(sid: string) {
    this.run('UPDATE steps SET done_date=NULL WHERE id=?', sid);
    this.run("DELETE FROM progress WHERE source='step' AND source_ref=?", sid);
  }
  /** 同步時，來源裡已經不存在的步驟要拿掉（只拿掉還沒完成的）。 */
  pruneSteps(projectId: string, source: StepSource, keepRefs: string[]) {
    const rows = this.all('SELECT id, source_ref FROM steps WHERE project_id=? AND source=? AND done_date IS NULL', projectId, source);
    for (const r of rows) if (!keepRefs.includes(r.source_ref)) this.run('DELETE FROM steps WHERE id=?', r.id);
  }
  deleteStep(sid: string) { this.run('DELETE FROM steps WHERE id=?', sid); }

  // ---- 點子
  ideas(): Idea[] { return this.all('SELECT * FROM ideas ORDER BY created DESC, rowid DESC').map(toIdea); }
  addIdea(text: string, projectId: string | null): Idea {
    const iid = id(); this.run('INSERT INTO ideas (id,text,project_id,created) VALUES (?,?,?,?)', iid, text, projectId, today());
    return toIdea(this.get('SELECT * FROM ideas WHERE id=?', iid)!);
  }
  moveIdea(iid: string, projectId: string | null) { this.run('UPDATE ideas SET project_id=? WHERE id=?', projectId, iid); }
  deleteIdea(iid: string) { this.run('DELETE FROM ideas WHERE id=?', iid); }
  idea(iid: string): Idea | undefined { const r = this.get('SELECT * FROM ideas WHERE id=?', iid); return r && toIdea(r); }

  // ---- 指標（GA）
  setMetric(m: Metric) { this.run('INSERT OR REPLACE INTO metrics (project_id,date,key,value) VALUES (?,?,?,?)', m.projectId, m.date, m.key, m.value); }
  metrics(projectId: string): Metric[] {
    return this.all('SELECT * FROM metrics WHERE project_id=? ORDER BY date', projectId).map(r => ({ projectId: r.project_id, date: r.date, key: r.key, value: r.value }));
  }

  // ---- 雜項
  getKv(key: string): string | null { return (this.get('SELECT value FROM kv WHERE key=?', key)?.value as string) ?? null; }
  setKv(key: string, value: string) { this.run('INSERT OR REPLACE INTO kv (key,value) VALUES (?,?)', key, value); }

  snapshot() { return { projects: this.projects(), steps: this.steps(), progress: this.progress(), checkpoints: this.checkpoints() }; }
}
