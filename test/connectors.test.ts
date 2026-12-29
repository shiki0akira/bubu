import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBacklog } from '../src/connectors/git.ts';
import { syncNotion } from '../src/connectors/notion.ts';
import { Store } from '../src/store/db.ts';
import { Bubu } from '../src/service.ts';
import { addDays, today } from '../src/core/dates.ts';

test('BACKLOG：讀出待辦和做完的，去掉 Markdown 符號', () => {
  const items = parseBacklog('# 待辦\n- [ ] **每日同一場**：同一條賽道\n- [x] 分享結果\n其他文字\n  - [ ] `抽獎`活動版');
  assert.equal(items.length, 3);
  assert.equal(items[0].text, '每日同一場：同一條賽道');
  assert.equal(items[1].done, true);
  assert.equal(items[2].text, '抽獎活動版');
});

test('BACKLOG：只改說明文字時，同一項不會變成新步驟', () => {
  const a = parseBacklog('- [ ] 每日同一場：舊說明')[0];
  const b = parseBacklog('- [ ] 每日同一場：新說明')[0];
  assert.equal(a.ref, b.ref);
});

test('Notion：完成的變推進、未完成的變小步驟、太遠的未來不放', async () => {
  const edited = new Date().toISOString();
  const page = (id: string, title: string, status: string, date: string | null) => ({
    id, last_edited_time: edited,
    properties: { 任務: { title: [{ plain_text: title }] }, 狀態: { status: { name: status } }, 期間: { date: date ? { start: date } : null } },
  });
  const fake = (async () => new Response(JSON.stringify({ has_more: false, results: [
    page('p1', '上線賓果', '完成', null),
    page('p2', '申請 AdSense', '未開始', addDays(today(), 3)),
    page('p3', 'Threads 第 9 週', '進行中', null),
    page('p4', '6 月檢查點', '未開始', '2099-06-30'),
  ] }))) as unknown as typeof fetch;
  const b = new Bubu(new Store(':memory:'));
  const p = b.addProject({ name: 'BookSwap' });
  const src = { workspace: 'w', database: 'db', titleProp: '任務', statusProp: '狀態', doneValues: ['完成'], todoValues: ['未開始', '進行中'], dateProp: '期間' };
  const r = await syncNotion(b.store, p, src, 'token', fake);
  assert.equal(r.added, 1);
  const steps = b.store.steps().map(s => s.text);
  assert.deepEqual(steps, ['Threads 第 9 週', '申請 AdSense'], '進行中排前面，2099 年的不放');
  const again = await syncNotion(b.store, p, src, 'token', fake);
  assert.equal(again.added, 0, '再同步一次不會重複');
});
