// 範例資料：都是虛構的專案，讓第一次來的人馬上看得懂。
import type { Bubu } from '../src/service.ts';
import { addDays, today } from '../src/core/dates.ts';

export function loadDemo(b: Bubu) {
  const at = (n: number) => addDays(today(), n);
  const m = (title: string, criteria: string[], due: number | null, stage: number) => ({ title, criteria, due: due === null ? null : at(due), done: due === null, basis: '', stage });
  const book = b.addProject({ name: '換書地圖' });
  b.applyMap(book.id, { summary: '', purpose: '想讓看完的書找到下一個喜歡它的人', questions: [],
    milestones: [m('問過 5 個愛看書的人', ['記下他們怎麼處理舊書'], null, 0), m('第一版打得開', ['有公開網址', '可以刊登一本書'], null, 1), m('10 個人刊登過書', ['10 個不認識的人刊登', '記下他們卡住的地方'], 9, 3), m('第一次換書成功', ['兩個人真的見面換書'], 30, 3), m('每週有人回來看', ['連續 3 週有人回來'], 60, 4)],
    steps: [{ text: '寫一篇貼文，邀 3 個讀書社團試用', note: '先打開最熟的那個社團，看一眼版規' }, { text: '把刊登表單從 6 格減到 3 格', note: '打開表單頁，刪掉「出版社」那格' }, { text: '傳訊息問第一位刊登的人哪裡不順', note: '只問一個問題' }] });
  b.store.updateProject(book.id, { purpose: '想讓看完的書找到下一個喜歡它的人' });
  const lunch = b.addProject({ name: '午餐轉盤' });
  b.setCheckpoint(lunch.id, '先試 7 天', at(4), ['做出一個打得開的小版本', '拿給 1 個人看，記下他的反應']);
  b.store.upsertStep({ projectId: lunch.id, text: '拿給同事轉一次，看他笑不笑', source: 'manual' });
  for (const [name, passed] of [['植物日記', 1], ['讀書筆記站', 0], ['旅行清單', 0]] as const) {
    const p = b.addProject({ name }); if (p.role !== 'parked') b.park(p.id, at(14));
    if (passed) b.store.insertCheckpoint({ projectId: p.id, title: '第一版打得開', due: null, basis: '', stage: 1, ord: 1, criteria: [], status: 'passed', started: null });
  }
  for (const [d, id, text] of [[-1, book.id, '修好手機上按不到的送出鈕'], [-2, book.id, '加上書況的選項'], [-4, book.id, '第一版上線'], [-3, lunch.id, '轉盤會轉了']] as const) b.store.addProgress({ projectId: id, date: at(d), text, source: 'manual' });
  b.addIdea('換書地圖可以顯示「這本書去過哪些城市」');
  b.addIdea('幫貓取名字的網站');
}
