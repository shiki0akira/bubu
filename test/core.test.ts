import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/db.ts';
import { Bubu } from '../src/service.ts';
import { addDays, today } from '../src/core/dates.ts';

function fresh() { return new Bubu(new Store(':memory:')); }

test('第一個專案是主線，之後是維持，滿 3 個以後新專案自動停車', () => {
  const b = fresh();
  const a = b.addProject({ name: 'A' });
  const c = b.addProject({ name: 'B' });
  b.addProject({ name: 'C' });
  const d = b.addProject({ name: 'D' });
  assert.equal(a.role, 'main');
  assert.equal(c.role, 'keep');
  assert.equal(d.role, 'parked');
  assert.ok(d.review, '停車要有回顧日');
});

test('地圖滿了不能開回來；停一個之後就可以', () => {
  const b = fresh();
  const [a] = ['A', 'B', 'C'].map(n => b.addProject({ name: n }));
  const d = b.addProject({ name: 'D' });
  assert.equal(b.activate(d.id), false);
  b.park(a.id, addDays(today(), 30));
  assert.equal(b.activate(d.id), true);
  assert.equal(b.store.project(d.id)!.role, 'main', '主線停車後，開回來的變主線');
});

test('今天一小步：主線優先；主線今天推進過就換最少推進的', () => {
  const b = fresh();
  const main = b.addProject({ name: 'Main' });
  const k1 = b.addProject({ name: 'K1' });
  const k2 = b.addProject({ name: 'K2' });
  for (const p of [main, k1, k2]) b.store.upsertStep({ projectId: p.id, text: p.name + ' 第一步', source: 'manual' });
  assert.equal(b.overview().suggestion!.projectId, main.id);
  const s = b.store.steps().find(x => x.projectId === main.id)!;
  b.store.completeStep(s.id);
  b.store.addProgress({ projectId: k1.id, date: addDays(today(), -1), text: '昨天做的', source: 'manual' });
  assert.equal(b.overview().suggestion!.projectId, k2.id, 'K2 最近 7 天最少推進');
});

test('同一個來源不會重複記推進', () => {
  const b = fresh();
  const p = b.addProject({ name: 'A' });
  assert.equal(b.store.addProgress({ projectId: p.id, date: today(), text: 'x', source: 'git', sourceRef: 'abc' }), true);
  assert.equal(b.store.addProgress({ projectId: p.id, date: today(), text: 'x', source: 'git', sourceRef: 'abc' }), false);
});

test('檢查點過關：進下一關、記一筆里程碑、開新檢查點', () => {
  const b = fresh();
  const p = b.addProject({ name: 'A', stage: 1 });
  b.setCheckpoint(p.id, '第一版上線', addDays(today(), 7), ['能打開', '有網址']);
  b.decide(p.id, { result: 'passed', nextTitle: '找到 3 個使用者', nextDue: addDays(today(), 14) });
  const o = b.overview().projects[0];
  assert.equal(o.stage, 2);
  assert.equal(o.checkpoint!.title, '找到 3 個使用者');
  assert.ok(b.store.progress().some(x => x.source === 'milestone'));
});

test('檢查點停車：專案停車、檢查點標成停車', () => {
  const b = fresh();
  const p = b.addProject({ name: 'A' });
  b.setCheckpoint(p.id, 'x', today(), []);
  b.decide(p.id, { result: 'parked', review: addDays(today(), 30), note: '先忙別的' });
  assert.equal(b.store.project(p.id)!.role, 'parked');
  assert.equal(b.store.checkpoints()[0].status, 'parked');
});

test('取消完成步驟會一起拿掉那筆推進', () => {
  const b = fresh();
  const p = b.addProject({ name: 'A' });
  const sid = b.store.upsertStep({ projectId: p.id, text: 's', source: 'manual' });
  b.store.completeStep(sid);
  assert.equal(b.store.progress().length, 1);
  b.store.uncompleteStep(sid);
  assert.equal(b.store.progress().length, 0);
});

test('簡報會提到今天一小步和快到期的檢查點', () => {
  const b = fresh();
  const p = b.addProject({ name: 'BookSwap' });
  b.store.upsertStep({ projectId: p.id, text: '送出 AdSense 申請', source: 'manual' });
  b.setCheckpoint(p.id, '1 月瀏覽 7 萬', addDays(today(), 3), []);
  const br = b.brief();
  assert.match(br.text, /送出 AdSense 申請/);
  assert.match(br.text, /3 天後檢查/);
});
