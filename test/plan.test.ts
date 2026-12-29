import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store/db.ts';
import { Bubu } from '../src/service.ts';
import { parseResult } from '../src/ai/claude.ts';
import { proposeMap, readDocs } from '../src/ai/plan.ts';
import { addDays, today } from '../src/core/dates.ts';
import type { MapProposal } from '../src/core/types.ts';

const fresh = () => new Bubu(new Store(':memory:'));
const ms = (title: string, done = false) => ({ title, criteria: [title + '做到了'], due: done ? null : addDays(today(), 7), done, basis: '', stage: 3 });
const map = (): MapProposal => ({ summary: 's', purpose: '想讓朋友玩', milestones: [ms('能跑', true), ms('同一場'), ms('短片')], steps: [{ text: '第一步', note: '打開檔案' }, { text: '第二步', note: '' }], questions: [] });

test('AI 的地圖只是提案，同意之後才生效', async () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  let prompt = '';
  await proposeMap(b, async (_s, x) => { prompt = x; return map(); }, p.id, { docs: [{ name: 'PLAN.md', text: '每日同一場' }] });
  assert.match(prompt, /每日同一場/);
  assert.equal(b.store.checkpoints().length, 0);
  assert.ok(b.overview().projects[0].proposal);
  b.applyMap(p.id, map());
  const o = b.overview().projects[0];
  assert.deepEqual(o.map.map(c => c.status), ['passed', 'open', 'planned']);
  assert.equal(o.nextStep!.text, '第一步');
  assert.equal(o.purpose, '想讓朋友玩');
  assert.equal(o.proposal, null);
});

test('過關後走到地圖上的下一個里程碑；走完就沒有進行中的', () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  b.applyMap(p.id, map());
  b.decide(p.id, { result: 'passed' });
  let o = b.overview().projects[0];
  assert.equal(o.checkpoint!.title, '短片');
  assert.equal(o.checkpoint!.started, today());
  b.decide(p.id, { result: 'passed' });
  o = b.overview().projects[0];
  assert.equal(o.checkpoint, null);
});

test('重新規劃會留下走過的關和自己加的步驟', () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  b.applyMap(p.id, map());
  b.decide(p.id, { result: 'passed' });
  b.store.upsertStep({ projectId: p.id, text: '我自己加的', source: 'manual' });
  b.applyMap(p.id, map());
  const o = b.overview().projects[0];
  assert.deepEqual(o.map.map(c => c.title), ['能跑', '同一場', '同一場', '短片']);
  assert.ok(o.steps.some(s => s.text === '我自己加的'));
});

test('同意地圖前先做掉的小步，不會再出現一次', () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  b.store.completeStep(b.store.addStepFirst(p.id, '第一步', ''));
  b.applyMap(p.id, map());
  assert.equal(b.overview().projects[0].nextStep!.text, '第二步');
});

test('引用對不到原文就不算「你寫的」，初衷不能由 AI 代寫，超量會修剪', async () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  const raw = { ...map(), purpose: '讓世界更好玩', steps: Array(9).fill({ text: 's', note: '' }), milestones: [{ ...ms('甲'), basis: '每日 同一場', stage: 6 }, { ...ms('乙'), basis: '依 PLAN.md 推測' }] };
  const r = await proposeMap(b, async () => raw, p.id, { words: '- **每日同一場**：大家同一條' });
  assert.deepEqual(r.milestones.map(m => m.basis), ['每日 同一場', '']);
  assert.equal(r.purpose, ''); assert.equal(r.steps.length, 5); assert.equal(r.milestones[0].stage, 5);
});

test('停車再開回來，接著走原本那一關', () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  b.applyMap(p.id, map());
  b.park(p.id, addDays(today(), 7));
  assert.equal(b.activate(p.id), true);
  assert.equal(b.overview().projects[0].checkpoint!.title, '同一場');
});

test('AI 回傳不完整的地圖不會存', async () => {
  const b = fresh(); const p = b.addProject({ name: 'A' });
  await assert.rejects(proposeMap(b, async () => ({ milestones: [] }), p.id, { words: 'x' }), /不完整/);
  assert.equal(b.store.proposals().length, 0);
});

test('Claude 沒登入時說得出怎麼做', () => {
  assert.throws(() => parseResult(JSON.stringify({ is_error: true, result: 'Not logged in · Please run /login' })), /claude auth login/);
});

test('只能讀專案資料夾裡列出來的 .md', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bubu-'));
  try {
    writeFileSync(join(dir, 'PLAN.md'), '計畫');
    const b = fresh(); const p = b.addProject({ name: 'A', sources: { git: { path: dir } } });
    assert.equal((await readDocs(b, p.id, ['PLAN.md']))[0].text, '計畫');
    await assert.rejects(readDocs(b, p.id, ['../secret.md']), /不在專案資料夾/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('舊資料庫打開時會補上新欄位，資料還在', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bubu-'));
  const f = join(dir, 'old.db');
  const old = new DatabaseSync(f);
  old.exec(`CREATE TABLE checkpoints (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, due TEXT, criteria TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'open', decided_at TEXT);
    INSERT INTO checkpoints (id,project_id,title) VALUES ('c','p','舊的')`);
  old.close();
  const s = new Store(f);
  assert.equal(s.checkpoints()[0].title, '舊的');
  assert.equal(s.checkpoints()[0].ord, 0);
  s.close(); rmSync(dir, { recursive: true });
});
