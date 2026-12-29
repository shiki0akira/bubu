// 線上版沒有接 AI。兩條路：用內建範本，或把提示詞貼給自己的 AI、再把回答貼回來。
import { AiError, type Ask } from '../src/ai/claude.ts';
import { addDays, today } from '../src/core/dates.ts';

const at = (n: number) => addDays(today(), n);
const template = () => ({
  summary: '這是通用範本，不是 AI 規劃的。請把每一關改成你專案的樣子。', purpose: '',
  milestones: [
    { title: '說得出做給誰用', criteria: ['寫出一個具體的人', '寫出他現在遇到的麻煩'], due: at(3), done: false, basis: '', stage: 0 },
    { title: '第一版打得開', criteria: ['有公開網址', '用手機也能用'], due: at(14), done: false, basis: '', stage: 1 },
    { title: '5 個人用過', criteria: ['5 個人實際用過', '記下他們卡住的地方'], due: at(28), done: false, basis: '', stage: 3 },
    { title: '決定要不要繼續', criteria: ['有人主動回來用', '自己還想做下去'], due: at(42), done: false, basis: '', stage: 4 },
  ],
  steps: [
    { text: '寫下一個會用它的人', note: '想一個你認識的人，寫下名字' },
    { text: '問他現在怎麼解決這件事', note: '傳一則訊息，只問這一題' },
    { text: '畫出第一版唯一的一頁', note: '拿紙筆，只畫一個畫面' },
  ],
  questions: ['如果只能留一個功能，你會留哪個？'],
});
function unstuck(prompt: string) {
  const why = prompt.split('使用者卡住的原因：')[1] ?? '';
  const [reflect, question, options] =
    /太大/.test(why) ? ['卡住常常是因為這一步其實是好幾步。', '這一步裡，哪個部分你最有把握？', [
      ['只做最前面的 10 分鐘', '設一個 10 分鐘的計時器，時間到就停', '先動起來，不用想完整件事'], ['把這一步拆成三行', '打開記事本，寫三行就好', '寫出來就會看到第一行該做什麼'], ['先做一個很醜的版本', '不管好不好看，先讓它能動', '有東西可以改，比從零開始容易']]]
    : /不想做/.test(why) ? ['不想做也是一個訊息，不用急著逼自己。', '是累了，還是這個方向不對了？', [
      ['寫下停在哪，訂一天回來看', '寫兩句話：做到哪、為什麼先停', '停車不是放棄，之後接得回來'], ['看一次你最喜歡的那個功能', '打開你的網站，用一次', '想起當初為什麼想做它'], ['問一個用過的人最喜歡哪裡', '傳一則訊息給他', '別人的一句話常常比計畫有用']]]
    : /沒有想法/.test(why) ? ['沒有想法的時候，看別人怎麼用，通常比自己想更快。', '你最想看到誰用它？', [
      ['拿給一個人用，看他卡在哪', '傳網址給一個朋友，請他邊用邊說', '他卡住的地方就是下一步'], ['寫下三句話：給誰、解決什麼、怎樣算成功', '打開記事本，只寫三行', '想清楚為什麼，下一步會自己出現'], ['看一次類似的網站，記下一個想學的', '只看一個，看 10 分鐘', '換個角度找靈感']]]
    : ['不知道下一步的時候，先看這一關還差什麼。', '離這一關過關，最缺哪一樣？', [
      ['挑一條還沒做到的標準，寫出第一個動作', '打開專案，看「怎樣算做到」', '從結果往回推，比較容易知道要做什麼'], ['拿給一個人用，問他缺什麼', '傳網址給一個朋友', '讓用的人告訴你下一步'], ['列出三件能做的事，圈最小的', '寫三行，圈一個', '先選最小的，動起來再說']]];
  return { reflect, question, options: (options as string[][]).map(([text, note, w]) => ({ text, note, why: w })) };
}

export const ask: Ask = (system, prompt, schema) => {
  const keys = Object.keys((schema as any).properties);
  if (keys.includes('index')) return Promise.resolve({ index: 0 });   // 靈感分類：沒有 AI 就留在「新網站」
  const isMap = keys.includes('milestones');
  return new Promise((resolve, reject) => {
    const full = `${system}\n\n${prompt}\n\n只回一個 JSON，不要加說明，格式照這份 JSON Schema：\n${JSON.stringify(schema)}`;
    const el = document.createElement('div');
    el.className = 'sheet-bg ask';
    el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="選一種方式">
      <h2>線上試用版沒有接 AI</h2><p class="mu" style="margin:6px 0 16px">選一種方式繼續：</p>
      <button class="btn" data-a="tpl">${isMap ? '先用範本，自己改' : '看內建的建議'}</button>
      <details style="margin-top:20px"><summary>用我自己的 AI（ChatGPT、Claude 都可以）</summary>
        <p style="margin:12px 0 8px">1. 複製提示詞，貼給你的 AI</p><button class="btn o s" data-a="copy">複製提示詞</button>
        <p style="margin:16px 0 8px">2. 把它的回答整段貼回來</p><textarea class="field" rows="4" aria-label="AI 的回答"></textarea>
        <p class="err" role="alert"></p><button class="btn o s" style="margin-top:8px" data-a="use">用這個回答</button></details>
      <button class="link sm" style="margin-top:20px" data-a="no">先不用</button></div>`;
    const err = el.querySelector('.err')!, box = el.querySelector('textarea')!;
    const done = (fn: () => void) => { el.remove(); fn(); };
    el.addEventListener('click', async e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (!b) return;
      if (b.dataset.a === 'tpl') done(() => resolve(isMap ? template() : unstuck(prompt)));
      if (b.dataset.a === 'no') done(() => reject(new AiError('先不用，什麼都沒有改。')));
      if (b.dataset.a === 'copy') { try { await navigator.clipboard.writeText(full); b.textContent = '複製好了'; } catch { box.value = full; box.select(); err.textContent = '瀏覽器不讓自動複製，請從下面的框自己複製。'; } }
      if (b.dataset.a === 'use') {
        const t = box.value;
        try { const r = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); done(() => resolve(r)); } catch { err.textContent = '讀不懂這段回答。請把 AI 回的整段（從 { 到 }）貼上來。'; }
      }
    });
    document.body.append(el);
  });
};
