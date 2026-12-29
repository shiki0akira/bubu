import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/db.ts';
import { Bubu } from '../src/service.ts';
import { sortIdea, suggestPlace } from '../src/ai/plan.ts';
import { addDays, today } from '../src/core/dates.ts';

const fresh = () => new Bubu(new Store(':memory:'));
const add = (b: Bubu, ...names: string[]) => names.map(name => b.addProject({ name }));

test('排隊順序：自己排的 → 到回顧日的 → 走過關的 → 先放進來的', () => {
  const b = fresh();
  const [, , , d, e, f, g] = add(b, 'A', 'B', 'C', 'D', 'E', 'F', 'G');
  b.store.insertCheckpoint({ projectId: e.id, title: '上線', due: null, basis: '', stage: 0, ord: 1, criteria: [], status: 'passed', started: null });
  b.store.updateProject(f.id, { review: today() });
  b.queueFirst(g.id);
  assert.deepEqual(b.overview().queue.map(q => q.projectId), [g.id, f.id, e.id, d.id]);
});

test('靈感提到專案名字就排進去，名字長的優先；沒提到就當新網站', () => {
  const b = fresh();
  const [, hop] = add(b, 'Book', 'BookSwap');
  assert.equal(b.addIdea('bookswap 加一個抽獎').projectId, hop.id);
  assert.equal(b.addIdea('做一個記帳網站').projectId, null);
});

test('記靈感不會改變今天要做的事', () => {
  const b = fresh();
  const [p] = add(b, 'BookSwap');
  b.store.upsertStep({ projectId: p.id, text: '第一步', source: 'manual' });
  const before = b.overview().suggestion;
  const i = b.addIdea('BookSwap 想做新遊戲');
  assert.deepEqual(b.overview().suggestion, before);
  assert.equal(b.overview().ideas.find(x => x.id === i.id)!.ready, addDays(today(), 3));
});

test('新網站靈感：有位子先試 7 天，滿了去排隊；排到了開始時也有 7 天檢查點', () => {
  const b = fresh();
  const [a] = add(b, 'A', 'B');
  const t = b.tryIdea(b.addIdea('記帳網站').id);
  assert.equal(b.overview().projects.find(p => p.id === t.id)!.checkpoint!.due, addDays(today(), 7));
  const q = b.tryIdea(b.addIdea('天氣網站').id);
  assert.equal(q.role, 'parked');
  assert.equal(b.store.checkpoints().some(c => c.projectId === q.id), false);
  b.park(a.id, addDays(today(), 30));
  assert.equal(b.activate(q.id), true);
  assert.equal(b.overview().projects.find(p => p.id === q.id)!.checkpoint!.due, addDays(today(), 7));
  assert.equal(b.store.ideas().length, 0);
});

test('AI 分類靈感：編號對到專案才搬，0 或亂回就留在新網站', async () => {
  const b = fresh();
  const [, p] = add(b, 'BookSwap', 'LunchWheel');
  const x = b.addIdea('彈珠加音效'), y = b.addIdea('做食譜站');
  assert.equal(await sortIdea(b, async () => ({ index: 2 }), x.id), p.id);
  assert.equal(b.store.idea(x.id)!.projectId, p.id);
  for (const index of [0, 99, 'x']) assert.equal(await sortIdea(b, async () => ({ index }), y.id), null);
  assert.equal(b.store.idea(y.id)!.projectId, null);
});

test('主線還沒拆小步，今天也先推主線，不會跳去維持的專案', () => {
  const b = fresh();
  const [main, keep] = add(b, 'Main', 'Keep');
  b.setCheckpoint(main.id, '上線', addDays(today(), 7), ['有網址']);
  b.store.upsertStep({ projectId: keep.id, text: '維持的小步', source: 'manual' });
  assert.equal(b.overview().suggestion!.projectId, main.id);
  b.store.addProgress({ projectId: main.id, date: today(), text: 'x', source: 'manual' });
  assert.equal(b.overview().suggestion!.projectId, keep.id, '主線今天動過了，才輪到維持');
});

test('今天可以選兩個專案：做完一個換下一個，都做完才算收工，還能再做一件', () => {
  const b = fresh();
  const [a, c] = add(b, 'A', 'B');
  for (const p of [a, c]) for (const n of [1, 2]) b.store.upsertStep({ projectId: p.id, text: `${p.name}${n}`, source: 'manual' });
  assert.equal(b.overview().day.picked, false);
  b.setPicks([a.id, c.id]);
  assert.equal(b.overview().suggestion!.step!.text, 'A1');
  b.pick(c.id);
  assert.equal(b.overview().suggestion!.step!.text, 'B1', '可以先做另一個');
  b.store.completeStep(b.overview().suggestion!.step!.id);
  assert.equal(b.overview().suggestion!.step!.text, 'A1');
  b.store.completeStep(b.overview().suggestion!.step!.id);
  assert.equal(b.overview().day.allDone, true);
  b.pick(c.id);
  assert.equal(b.overview().day.allDone, false);
  assert.equal(b.overview().suggestion!.step!.text, 'B2');
});

test('今天選的專案停車後就不算在今天裡；舊版存的格式也讀得懂', () => {
  const b = fresh();
  const [a, c] = add(b, 'A', 'B');
  b.store.setKv('pick', JSON.stringify({ date: today(), projectId: c.id }));
  assert.equal(b.overview().suggestion!.projectId, c.id);
  b.setPicks([a.id, c.id]); b.park(a.id, addDays(today(), 30));
  assert.deepEqual(b.overview().day.items.map(x => x.projectId), [c.id]);
});

test('靈感變成小步：可以排最前、某一步後面、最後；同步進來的順序不變', () => {
  const b = fresh();
  const [p] = add(b, 'BookSwap');
  const sync = () => ['甲', '乙', '丙'].forEach((t, n) => b.store.upsertStep({ projectId: p.id, text: t, source: 'notion', sourceRef: t, ord: 500 + n }));
  const order = () => b.store.steps().filter(s => !s.doneDate).map(s => s.text).join('');
  sync();
  const yi = b.store.steps().find(s => s.text === '乙')!.id;
  b.ideaToStep(b.addIdea('前', p.id).id, null);
  b.ideaToStep(b.addIdea('中', p.id).id, yi);
  b.ideaToStep(b.addIdea('後', p.id).id);
  sync();
  assert.equal(order(), '前甲乙中丙後');
  assert.equal(b.store.ideas().length, 0);
  b.store.moveStepFirst(b.store.steps().find(s => s.text === '後')!.id);
  assert.equal(order(), '後前甲乙中丙');
  const x = b.addIdea('留', p.id);
  assert.throws(() => b.ideaToStep(x.id, '不存在'));
  assert.ok(b.store.idea(x.id), '排失敗時靈感要還在');
});

test('AI 建議靈感排哪裡：只建議不改資料，亂回就請使用者自己選', async () => {
  const b = fresh();
  const [p] = add(b, 'BookSwap');
  for (const t of ['甲', '乙']) b.store.upsertStep({ projectId: p.id, text: t, source: 'manual' });
  const i = b.addIdea('想法', p.id), at = (position: unknown) => suggestPlace(b, async () => ({ position, why: '因為' }), i.id);
  assert.equal((await at(-1)).place, 'keep');
  assert.equal((await at(0)).place, 'first');
  assert.deepEqual(await at(1), { place: 'after', after: b.store.steps()[0].id, why: '因為' });
  assert.equal((await at(2)).place, 'last');
  for (const bad of [3, -2, 1.5, '1', undefined]) await assert.rejects(at(bad));
  assert.equal(b.store.steps().length, 2);
  assert.ok(b.store.idea(i.id));
});

test('主推停車後，路上的下一個補上主推，而且只有一個', () => {
  const b = fresh();
  const [a, k] = add(b, 'A', 'B', 'C');
  b.store.updateProject(a.id, { role: 'parked' });
  const roles = () => b.overview().projects.filter(p => p.role === 'main').map(p => p.id);
  assert.deepEqual(roles(), [k.id]);
  b.store.updateProject(k.id, { role: 'keep' });
  assert.equal(roles().length, 1);
});

test('靈感確定要做：路上滿了就排第一個，或換掉一個，主推不會被新點子搶走', () => {
  const b = fresh();
  const [a, k] = add(b, 'A', 'B', 'C', 'D');
  const q = b.tryIdea(b.addIdea('天氣網站').id);
  assert.equal(q.role, 'parked');
  assert.equal(b.overview().queue[0].projectId, q.id);
  const n = b.tryIdea(b.addIdea('記帳網站 可以拍照').id, { name: '記帳', swap: a.id });
  assert.equal(n.name, '記帳');
  assert.equal(b.store.project(n.id)!.planDoc, '記帳網站 可以拍照');
  assert.equal(b.store.project(n.id)!.role, 'keep');
  assert.equal(b.store.project(a.id)!.role, 'parked');
  assert.equal(b.store.project(k.id)!.role, 'main');
  assert.equal(b.store.ideas().length, 0);
});
