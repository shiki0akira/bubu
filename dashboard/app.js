// 步步儀表板：資料都從本機服務 /api 拿。首頁只回答一件事：今天做什麼。
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const ROLE = { main: '主推', keep: '維持', parked: '停車中' };
const SRC = { git: 'commit', notion: 'Notion', step: '小步', manual: '手動', milestone: '過關', claude: 'Claude' };

const WEB = !!window.bubuApi;                // 線上試用版：沒有本機服務，資料在瀏覽器裡（web/）
let S = null;                              // /api/state
let page = { v: 'today' };                 // v：today map park review set project plan proposal；id：專案（後三個用）
let skipDecision = false;                  // 今天先不處理到期的檢查點
const qs = new URLSearchParams(location.search);
{ const v = qs.get('v') === 'home' ? 'map' : qs.get('v'); if (['map', 'park', 'review', 'set'].includes(v)) page = { v }; else if (['project', 'plan', 'proposal'].includes(v) && qs.get('id')) page = { v, id: qs.get('id') }; }

/* ---------- API ---------- */
async function api(method, path, body) {
  if (WEB) return window.bubuApi(method, '/api' + path, body);
  const res = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Bubu': '1' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '出錯了');
  return data;
}
/** 存資料一件一件來，連點才不會互相蓋掉。body 給函式的話，輪到時才用最新的 S 算。 */
let queue = Promise.resolve();
const act = (...a) => (queue = queue.then(() => save(...a)));
async function save(method, path, body, msg) {
  try { const r = await api(method, path, typeof body === 'function' ? body() : body); if (msg) toast(msg); await refresh(); return r; } catch (e) { toast(e.message); return null; }
}
async function refresh() { S = await api('GET', '/state'); render(); }

/* ---------- 小工具 ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) el.append(c);
  return el;
}
const btn = (label, onclick, cls = '') => h('button', { class: 'btn ' + cls, onclick }, label);
const link = (label, onclick) => h('button', { class: 'link sm', onclick }, label);
const field = (attrs, val) => { const e = h(attrs.rows ? 'textarea' : 'input', { class: 'field', ...attrs }); if (val != null) e.value = val; return e; };
const lb = (text, el) => h('label', { class: 'lb' }, text, el);
function toast(m) { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3000); }
const md = s => s ? `${+s.slice(5, 7)}/${+s.slice(8)}` : '';
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const x = toDate(s); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const P = id => S.projects.find(p => p.id === id);
const active = () => S.projects.filter(p => p.role !== 'parked').sort((a, b) => (b.role === 'main') - (a.role === 'main'));
const parked = () => S.projects.filter(p => p.role === 'parked');
const roleTag = p => h('span', { class: 'tag ' + p.role }, ROLE[p.role]);
const lines = s => s.split('\n').map(x => x.trim()).filter(Boolean);
const hasPlan = p => p.map.length > 1 || p.map.some(c => c.basis);
function dueText(p) { return p.due.kind === 'none' ? '沒訂檢查日' : p.due.kind === 'due' ? '今天可以檢查了' : `${p.due.days} 天後檢查`; }

function sheet(...kids) {
  close();
  const bg = h('div', { class: 'sheet-bg', id: 'sheet', onclick: e => { if (e.target.id === 'sheet') close(); } }, h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, kids));
  document.body.append(bg);
  bg.querySelector('textarea,input')?.focus();
}
function close() { document.getElementById('sheet')?.remove(); }
/** 等 AI 時的狀態：會跑秒數，讓人知道還活著。 */
function waiting(text) {
  const sec = h('span', { class: 'num mu sm' }, '0 秒'), t0 = Date.now();
  const el = h('div', { class: 'row', style: 'justify-content:flex-start;margin-top:16px' }, h('span', { class: 'wait' }), h('span', {}, text), sec);
  const t = setInterval(() => { sec.textContent = Math.round((Date.now() - t0) / 1000) + ' 秒'; }, 1000);
  return { el, stop: () => clearInterval(t) };
}
const aiError = e => h('div', { style: 'margin-top:16px' }, h('p', { class: 'err' }, e.message), !WEB && h('p', { class: 'mu sm' }, '也可以在 Claude Code 對話裡說「用步步幫我規劃」，結果一樣會出現在這裡等你同意。'));

/* ---------- 今天 ---------- */
function renderToday(root) {
  if (!S.projects.length) return root.append(h('section', { class: 'card focus' }, h('p', { class: 'mu' }, '從一個專案開始'), h('h1', {}, '你現在想把哪個網站做下去？'),
    h('p', { class: 'why' }, WEB ? '放進一個專案，就能排出它自己的地圖，每天只做一小步。' : '放進專案，丟一份計畫或寫兩句想法，AI 會幫你畫出這個專案自己的地圖。'), h('div', { class: 'acts' }, btn('放進第一個專案', addProjectSheet), WEB && btn('先看範例', () => act('POST', '/demo', {}, '這些是範例，隨便按沒關係'), 'o')),
    WEB && h('p', { class: 'mu sm', style: 'margin-top:18px' }, '線上試用版：不用註冊，資料只存在你這個瀏覽器，別人看不到。')));
  if (S.lastOpenGap >= 3) root.append(h('p', { style: 'margin-bottom:16px' }, `歡迎回來。隔了 ${S.lastOpenGap} 天沒關係，你停在下面這一步，接著走就好。`));
  root.append(h('div', { class: 'stack day' }, ...[switcher(), focusCard(), ...dayLog()].filter(Boolean)));
}
function focusCard() {
  const d = toDate(S.today), date = `${d.getMonth() + 1} 月 ${d.getDate()} 日 週${WEEK[d.getDay()]}`;
  const card = (label, title, ...rest) => h('section', { class: 'card focus' }, h('div', { class: 'row' }, h('span', {}, label), h('span', { class: 'mu sm', style: 'white-space:nowrap' }, date)), h('h1', {}, title), rest);
  // 1. 到期的檢查點：今天要做的是一個決定
  const due = !skipDecision && active().find(p => p.due.kind === 'due');
  if (due) return card('今天做這個決定', `「${due.checkpoint.title}」走到了嗎？`, h('p', {}, due.name), h('p', { class: 'why' }, '這是你之前訂的檢查日。過關、縮小範圍或先停車都可以。'),
    h('div', { class: 'acts' }, btn('來決定', () => decideSheet(due)), btn('先做今天的小步', () => { skipDecision = true; render(); }, 'o')));
  // 2. 路上不只一個專案：先選今天要推哪幾個
  const sg = S.suggestion, p = sg && P(sg.projectId);
  if (!p) return card('今天', '路上沒有專案', h('p', { class: 'why' }, '專案都停著。想動哪一個，就從排隊的第一個開始。'), h('div', { class: 'acts' }, btn('去看看', () => go('map'))));
  if (!S.day.picked && active().length > 1) return card('先選好再開始', '今天想推哪個專案？', h('p', { class: 'mu' }, '可以選兩個，會一件一件來。建議的先幫你勾好了。'), picker('就這樣開始'));
  if (S.day.allDone) return card('今天', '今天選的都做完了', h('p', { class: 'why' }, '到這裡就可以收工。還有力氣的話，再挑一個接著做。'), h('div', { class: 'acts' }, active().map(q => btn(`${q.name} 再做一步`, () => act('POST', '/pick', { projectId: q.id }), 'o'))));
  // 3. 現在做的這一件
  const cp = p.checkpoint, at = p.map.findIndex(isNow), label = sg.step && at >= 0 ? `第 ${at + 1}／${p.map.length} 關：${cp.title}` : nowText(p);
  if (!sg.step) {
    // 還沒同意整張地圖，也可以先做提案的第一步
    const first = draftStep(p);
    if (first) return card(label, first.text, first.note && h('p', { class: 'start' }, h('span', { class: 'mu' }, '從這裡開始：'), first.note),
      h('p', { class: 'why' }, 'AI 提案的一步。整張地圖有空再看，先做這步也可以。'),
      h('div', { class: 'acts' }, btn('好，做這個', () => act('POST', `/projects/${p.id}/first-step`, { ...first, ai: true }, '開始吧')), btn('我卡住了', () => stuckSheet(p), 'o')), upNext(p, first.text));
    // 沒有提案：從這一關還沒做到的標準，寫一個今天做得完的大小
    const todo = cp?.criteria.find(c => !c.ok), t = field({ placeholder: '例如：寫好一篇 Threads 草稿', 'aria-label': '今天做哪一小塊' });
    if (todo) return card(label, todo.t, h('p', { class: 'why', style: 'margin-bottom:0' }, '這一關還沒做到的。今天先做哪一小塊？'),
      h('div', { class: 'inline', style: 'margin-bottom:28px' }, t, btn('就做這個', () => t.value.trim() ? act('POST', `/projects/${p.id}/first-step`, { text: t.value.trim() }, '開始吧') : toast('寫一小塊就好'))),
      h('div', { class: 'acts' }, btn('讓 AI 幫我拆', () => go('plan', p.id), 'o'), btn('我卡住了', () => stuckSheet(p), 'o')));
    return card(label, '還沒有下一步', h('p', { class: 'why' }, hasPlan(p) ? '這一關的小步做完了。可以去檢查這一關，或再拆幾步。' : '丟一份計畫給 AI，它會畫出這個專案的地圖，拆好第一關的小步。'),
      h('div', { class: 'acts' }, btn('讓 AI 規劃', () => go('plan', p.id)), btn('我卡住了', () => stuckSheet(p), 'o')));
  }
  const st = sg.step;
  return card(label, st.text,
    st.note && h('p', { class: 'start' }, h('span', { class: 'mu' }, '從這裡開始：'), st.note),
    h('p', { class: 'why' }, cp && `做完就離過關更近一點，${dueText(p)}。`),
    h('div', { class: 'acts' }, btn('做完了', () => act('POST', `/steps/${st.id}/done`, null, '記下了，又前進一步')), btn('我卡住了', () => stuckSheet(p, st), 'o'), link('複製給 AI 一起做', () => copyPrompt(p, st))), upNext(p, st.text));
}
const draftStep = p => { const did = new Set(p.steps.filter(s => s.doneDate).map(s => s.text)); return p.proposal?.steps.find(s => !did.has(s.text)); };
/** 這個專案接下來要做的那一件，選專案時看得到自己在選什麼。 */
const todoText = p => p.nextStep?.text ?? draftStep(p)?.text ?? p.checkpoint?.criteria.find(c => !c.ok)?.t ?? '還沒有下一步';
const pulse = p => p.due.kind === 'due' || (p.due.kind === 'later' && p.due.days <= 7) ? dueText(p) : p.activeDays ? `這週動了 ${p.activeDays} 天` : '這週還沒動';
function picker(label) {
  const on = new Set(S.day.picked ? S.day.items.map(x => x.projectId) : [S.suggestion.projectId]);
  return h('div', {}, active().map(p => h('button', { class: 'chk' + (on.has(p.id) ? ' ok' : ''), role: 'checkbox', 'aria-checked': String(on.has(p.id)), onclick: e => {
    const el = e.currentTarget, x = !on.has(p.id); x ? on.add(p.id) : on.delete(p.id);
    el.classList.toggle('ok', x); el.setAttribute('aria-checked', x); el.firstChild.textContent = x ? '✓' : '';
  } }, h('span', { class: 'box' }, on.has(p.id) ? '✓' : ''), h('span', { class: 'pk' }, h('b', {}, p.name), h('span', {}, todoText(p)), h('span', { class: 'mu sm' }, `${ROLE[p.role]}，${pulse(p)}`)))),
  h('div', { class: 'acts', style: 'margin-top:22px' }, btn(label, () => on.size ? act('POST', '/pick', { projectIds: active().filter(p => on.has(p.id)).map(p => p.id) }) : toast('至少選一個'))));
}
function copyPrompt(p, st) {
  const cp = p.checkpoint;
  navigator.clipboard.writeText([`我正在做「${p.name}」${p.url ? `（${p.url}）` : ''}。`, cp && `這一關的目標：${cp.title}。完成標準：${cp.criteria.map(c => c.t).join('；')}。`,
    `今天只想做完這一小步：${st.text}`, st.note && `我打算從這裡開始：${st.note}`, '請陪我一步一步做完，一次只給我一個動作。跟這一步無關的想法先不要做。'].filter(Boolean).join('\n'))
    .then(() => toast('複製好了，貼給你的 AI'), () => toast('瀏覽器不讓複製'));
}
const seg = p => h('div', { class: 'seg' }, (routeOf(p).stops.length ? routeOf(p).stops : [{}]).map(c => h('i', { class: c.status || '' })));
const nowText = p => { const { stops } = routeOf(p), i = stops.findIndex(isNow); return i >= 0 ? `第 ${i + 1}／${stops.length} 關：${stops[i].title}` : stops.length ? '這張地圖走完了' : '還沒有地圖'; };
/** 換專案：路上的專案都在這裡，點哪個就做哪個。✓ 是今天已經做過一步的。 */
function switcher() {
  if (!S.day.picked || active().length < 2) return null;
  const cur = S.day.allDone ? null : S.suggestion?.projectId;
  return h('div', { class: 'pick', role: 'group', 'aria-label': '現在做哪個專案' }, h('span', { class: 'mu sm' }, '現在做'), active().map(p => { const done = S.day.items.find(x => x.projectId === p.id)?.done;
    return h('button', { class: 'chip' + (p.id === cur ? ' on' : ''), 'aria-pressed': String(p.id === cur), onclick: () => { skipDecision = true; if (p.id !== cur) act('POST', '/pick', { projectId: p.id }); else render(); } }, done ? `✓ ${p.name}` : p.name); }));
}
/** 做完這步之後還有哪些，最多先看 3 個。先做後面的也可以，直接打勾。 */
function upNext(p, cur) {
  const draft = !p.nextStep && !!p.proposal, did = new Set(p.steps.filter(s => s.doneDate).map(s => s.text));
  const all = (draft ? p.proposal.steps.filter(s => !did.has(s.text)) : p.steps.filter(s => !s.doneDate)).filter(s => s.text !== cur), own = s => ['manual', 'idea', 'ai'].includes(s.source);
  return h('div', { class: 'up' }, h('h3', {}, all.length ? '做完這步，接下來' : '這是最後一個小步'), !all.length && h('p', { class: 'mu sm' }, '做完就來看看這一關過了沒，或再拆幾步。'),
    all.slice(0, 3).map(s => h('div', { class: 'li' }, h('button', { class: 'box', 'aria-label': `完成：${s.text}`, onclick: () => draft ? approveSheet(p, { step: s.text }) : finishStep(s) }), h('span', { class: 'g' }, s.text), !draft && own(s) && link('先做這步', () => act('POST', `/steps/${s.id}/first`, null, '換成這一步了')))),
    h('div', { style: 'margin-top:12px' }, link(all.length > 3 ? `還有 ${all.length - 3} 步，看整條路` : '看整條路', () => { openStop = null; go('project', p.id); })));
}
function dayLog() {
  const done = S.projects.flatMap(q => q.recent.filter(x => x.date === S.today).map(x => ({ ...x, name: q.name })));
  return [S.unconfirmed.length > 0 && h('section', { class: 'card' }, h('h3', {}, 'Claude 幫你記的，對嗎？'), S.unconfirmed.slice(0, 5).map(x => h('div', { class: 'li sm' }, h('span', { class: 'g' }, `${P(x.projectId)?.name ?? ''}：${x.text}`),
    link('對', () => act('POST', `/progress/${x.id}/confirm`)), link('不算', () => act('DELETE', `/progress/${x.id}`))))),
  done.length > 0 && h('details', { style: 'padding:0 6px' }, h('summary', {}, `今天已經推進 ${done.length} 件`), done.map(x => h('div', { class: 'li sm' }, h('span', { class: 'g' }, `${x.name}：${x.text}`), h('span', { class: 'mu' }, SRC[x.source]))))];
}

/* ---------- 卡住了 ---------- */
function stuckSheet(p, st) {
  let reason = '';
  const words = field({ rows: 3, placeholder: '想到什麼寫什麼，不寫也可以' });
  const out = h('div', {}), box = h('div', {});
  const ask = btn('幫我找一小步', run);
  ask.disabled = true;
  const pickReason = (r, q) => h('button', { class: 'choice', onclick: e => { reason = r; ask.disabled = false; box.querySelectorAll('.choice').forEach(x => x.classList.remove('on')); e.currentTarget.classList.add('on'); prompt.textContent = q; } }, h('b', {}, r));
  const prompt = h('span', {}, '想補充什麼嗎？');
  box.append(...[st && ['這一步太大，不知道從哪開始', '卡在哪個地方？'], ['不知道下一步該做什麼', '你最近在想什麼？'], ['沒有想法了', '當初為什麼想做它？做成什麼樣你會開心？'], ['有點不想做了', '是累了，還是這個方向不對了？']].filter(Boolean).map(a => pickReason(...a)));
  async function run() {
    ask.disabled = true;
    const w = waiting(WEB ? '等你選一種方式' : '正在看你的地圖和最近做過的事'); out.replaceChildren(w.el);
    try {
      const r = await api('POST', `/projects/${p.id}/unstuck`, { reason: reason + (st ? `（卡在：${st.text}）` : ''), words: words.value.trim() });
      if (!out.isConnected) return;
      form.classList.add('hidden');
      const ans = field({ rows: 2, placeholder: '寫下來會記在這個專案的初衷裡（選填）' });
      const use = o => async () => { const a = ans.value.trim(); if (a) await api('PATCH', `/projects/${p.id}`, { purpose: [p.purpose, a].filter(Boolean).join('\n') }).catch(() => {}); act('POST', `/projects/${p.id}/first-step`, { ...o, ai: true }, '好，今天就做這一步'); };
      out.replaceChildren(h('p', { style: 'margin-top:12px' }, r.reflect), lb(r.question, ans), h('p', { style: 'margin-top:18px;font-weight:500' }, '挑一個你願意動手的：'),
        ...r.options.map(o => h('button', { class: 'choice', onclick: use({ text: o.text, note: o.note }) }, h('b', {}, o.text), h('span', {}, o.why))), own());
    } catch (e) { ask.disabled = false; out.replaceChildren(aiError(e), own()); }
    finally { w.stop(); }
  }
  const own = () => { const t = field({ placeholder: '或自己寫一步，15 分鐘做得完的大小' }); return h('div', { class: 'inline' }, t, btn('用這個', () => t.value.trim() && act('POST', `/projects/${p.id}/first-step`, { text: t.value.trim() }, '好，今天就做這一步'), 'o')); };
  const form = h('div', {}, box, h('label', { class: 'lb' }, prompt, words), h('div', { class: 'acts', style: 'margin-top:14px' }, ask, p.role !== 'parked' && link('我想先放下它', () => parkSheet(p))));
  sheet(h('h2', {}, `「${p.name}」卡在哪裡？`), p.purpose && h('p', { class: 'mu', style: 'margin-top:8px' }, `你說過想做它是因為：${p.purpose}`), form, out);
}

/* ---------- 地圖 ---------- */
let openStop = null;                       // 地圖上點開的那一站：{ id, key }
/** 要畫的路。還沒同意的提案也先畫出來，不然只看得到一站。 */
function routeOf(p) {
  if (!p.proposal) return { draft: false, stops: p.map };
  const now = p.proposal.milestones.findIndex(m => !m.done);
  return { draft: true, stops: p.proposal.milestones.map((m, i) => ({ id: 'd' + i, title: m.title, due: m.due, basis: m.basis, status: m.done ? 'passed' : i === now ? 'open' : 'planned', criteria: m.criteria.map(t => ({ t, ok: m.done })) })) };
}
const isNow = c => c.status === 'open' || c.status === 'retry';
const stopText = c => c.status === 'passed' ? '走過了' : isNow(c) ? '現在' : md(c.due) || '之後';
/** 路線圖：一個專案一條線。走過超過 3 站就收起來，後面的路才放得下。 */
function route(p, onStop, sel) {
  const { stops, draft } = routeOf(p), passed = stops.filter(c => c.status === 'passed').length;
  const fold = stops.length > 7 && passed > 3 && sel !== 'fold' ? passed - 2 : 0;
  const stop = (key, cls, dot, title, foot, onclick) => h('button', { class: `stop ${cls}` + (sel === key ? ' sel' : ''), onclick, 'aria-expanded': String(sel === key) }, h('i', { class: 'dot num' }, dot), h('b', {}, title), h('span', { class: 'mu sm' }, foot));
  return h('div', { class: 'route' + (draft ? ' draft' : '') },
    fold > 0 && stop('fold', 'passed', '✓', `前 ${fold} 關`, '走過了，點開看', () => onStop('fold')),
    stops.slice(fold).map((c, i) => stop(c.id, c.status, c.status === 'passed' ? '✓' : String(fold + i + 1), c.title, stopText(c), () => onStop(c.id, c))),
    stop('goal', 'goal', '★', p.purpose || '為什麼想做它？', p.purpose ? '你的初衷' : '點這裡寫一句', () => purposeSheet(p)));
}
/** 可以打勾的一行。整行都能點，不用瞄準方框。 */
const tick = (ok, text, onclick, ...sub) => h('button', { class: 'chk' + (ok ? ' ok' : ''), 'aria-pressed': String(ok), onclick }, h('span', { class: 'box' }, ok ? '✓' : ''), h('span', { class: 't' }, text, sub));
const toggleCriterion = (cp, i) => act('PATCH', `/checkpoints/${cp.id}`, () => ({ criteria: (S.projects.find(p => p.checkpoint?.id === cp.id)?.checkpoint ?? cp).criteria.map((x, j) => j === i ? { ...x, ok: !x.ok } : x) }));
const finishStep = st => act('POST', `/steps/${st.id}/done`, null, '記下了，又前進一步');
/** 點開一站：現在這一站可以直接打勾，先看小步，再看怎樣算過關。 */
function stopPanel(p, c) {
  const { draft } = routeOf(p), dot = x => h('div', { class: 'li' }, h('span', { class: 'g' }, x.t));
  if (!isNow(c)) return h('div', { class: 'panel' }, h('h3', {}, c.status === 'passed' ? '走過了' : '走到這裡，要做到'), c.criteria.map(dot),
    h('p', { class: 'mu sm', style: 'margin-top:10px' }, c.status === 'passed' ? (c.decidedAt ? `${md(c.decidedAt)} 過關` : '規劃前就做到了') : '小步等走到這一站再拆，現在不用想。'));
  const did = new Set(p.steps.filter(s => s.doneDate).map(s => s.text)), todo = draft ? p.proposal.steps.filter(s => !did.has(s.text)) : p.steps.filter(s => !s.doneDate), more = todo.length - 4;
  const all = !draft && c.criteria.length > 0 && c.criteria.every(x => x.ok);
  return h('div', { class: 'panel' }, h('div', { class: 'cols' },
    h('div', {}, h('h3', {}, '一步一步來'), todo.slice(0, 4).map((s, i) => tick(false, `${i + 1}. ${s.text}`, () => draft ? approveSheet(p, { step: s.text }) : finishStep(s), i === 0 && s.note && h('span', { class: 'mu sm', style: 'display:block' }, s.note))),
      !todo.length && h('p', { class: 'mu', style: 'margin:8px 0' }, '還沒有小步'), (more > 0 || !todo.length) && h('div', { style: 'margin-top:12px' }, link(more > 0 ? `還有 ${more} 步` : '去加一步', () => go(draft ? 'proposal' : 'project', p.id)))),
    h('div', {}, h('h3', {}, '做到這些，就過關'), c.criteria.map((x, i) => tick(x.ok, x.t, () => draft ? approveSheet(p, { criterion: x.t }) : toggleCriterion(c, i))), !c.criteria.length && h('p', { class: 'mu' }, '還沒寫'),
      all && h('div', { class: 'acts', style: 'margin-top:14px' }, btn('都做到了，來過關', () => decideSheet(p), 's')))));
}
const saveMap = (p, m) => api('POST', `/projects/${p.id}/map`, m);
/** 在還沒同意的提案上打勾：先問要不要用這張地圖，同意後順便把剛才那一項勾起來。 */
function approveSheet(p, hit) {
  const yes = btn('用這張地圖，並打勾', async () => {
    yes.disabled = true;
    try {
      await saveMap(p, { ...p.proposal, purpose: p.purpose });
      S = await api('GET', '/state');
      const now = P(p.id), st = hit.step && now.steps.find(x => !x.doneDate && x.text === hit.step), i = hit.criterion ? now.checkpoint.criteria.findIndex(x => x.t === hit.criterion && !x.ok) : -1;
      if (st) return finishStep(st);
      if (i >= 0) return toggleCriterion(now.checkpoint, i);
      render();
    } catch (e) { toast(e.message); refresh().catch(() => {}); }
  });
  sheet(h('h2', {}, '要用這張地圖嗎？'), h('p', { style: 'margin-top:8px' }, '這條路還是提案，用了才能打勾。'), h('p', { class: 'mu sm', style: 'margin-top:6px' }, '會換掉你現在還沒過的關卡。做過的紀錄都會留著，之後也還能改。'),
    h('div', { class: 'acts', style: 'margin-top:18px' }, yes, btn('先看一遍', () => go('proposal', p.id), 'o')));
}
function lane(p) {
  const { stops, draft } = routeOf(p), k = stops.findIndex(isNow), sel = openStop?.id === p.id ? openStop.key : stops[k]?.id ?? null, c = stops.find(x => x.id === sel);
  const next = p.nextStep ?? draftStep(p);
  return h('section', { class: 'lane card' },
    h('div', { class: 'row' }, h('div', { class: 'acts' }, h('h2', {}, p.name), roleTag(p), draft && h('span', { class: 'tag doc' }, '提案，還沒同意'), h('span', { class: 'mu sm' }, k >= 0 ? `第 ${k + 1} 關，共 ${stops.length} 關` : stops.length ? '走完了' : '')),
      h('div', { class: 'acts' }, draft ? btn('看一遍再決定', () => go('proposal', p.id), 's') : link(hasPlan(p) ? '重新規劃' : '讓 AI 規劃這張地圖', () => go('plan', p.id)), link('打開專案', () => go('project', p.id)))),
    route(p, key => { openStop = { id: p.id, key: sel === key ? null : key }; render(); }, sel),
    c ? stopPanel(p, c) : next && h('p', { class: 'next' }, h('span', { class: 'mu' }, '下一步：'), next.text));
}
/** 維持的專案：只留名字、走到哪、哪天檢查，點了進到它自己的頁面。 */
function laneRow(p) {
  return h('button', { class: 'card lrow', onclick: () => go('project', p.id) }, h('b', {}, p.name), seg(p), h('span', { class: 'one' }, nowText(p)), h('span', { class: 'mu sm' }, p.checkpoint ? dueText(p) : ''), h('span', { class: 'mu', 'aria-hidden': 'true' }, '›'));
}
/** 排隊的專案。預設只看前 3 個，順序和原因都寫出來。 */
function queueList() {
  const room = active().length < S.maxActive;
  const row = (q, i) => { const p = P(q.projectId); return h('div', { class: 'li' }, h('span', { class: 'num mu', style: 'width:20px' }, i + 1), h('div', { class: 'g' }, h('button', { onclick: () => go('project', p.id) }, h('b', { style: 'font-weight:500' }, p.name)), h('div', { class: 'mu sm' }, [p.checkpoint || p.map.length || p.proposal ? nowText(p) : '還沒開始', q.why, p.review > S.today && `${md(p.review)} 回來看`].filter(Boolean).join('，'))),
    i > 0 && link('排到最前', () => act('POST', `/projects/${p.id}/first`, null, `「${p.name}」排第一個了`)), i === 0 && room ? btn('開始', () => activate(p), 's') : link('開始', () => activate(p))); };
  return [S.queue.slice(0, 3).map(row), S.queue.length > 3 && h('details', { style: 'margin-top:10px' }, h('summary', {}, `還有 ${S.queue.length - 3} 個`), S.queue.slice(3).map((q, i) => row(q, i + 3)))];
}
function renderMap(root) {
  const [lead, ...rest] = active(), room = S.maxActive - active().length;
  root.append(h('div', { class: 'head' }, h('h1', {}, '所有專案'), btn('＋ 新增專案', addProjectSheet, 'o')));
  if (!lead) root.append(h('p', { class: 'mu', style: 'margin-bottom:20px' }, S.queue.length ? '路上沒有專案，從下面挑一個開始。' : '還沒有專案，先新增一個。'));
  if (lead) root.append(h('h3', { class: 'tier' }, '現在主推'), lane(lead));
  if (rest.length) root.append(h('h3', { class: 'tier' }, '維持就好'), ...rest.map(laneRow));
  if (S.queue.length) root.append(h('h3', { class: 'tier' }, `排隊中 ${S.queue.length} 個`), h('section', { class: 'card' }, h('p', { class: 'mu sm' }, room > 0 ? `路上還有 ${room} 個位子，想開始就從第一個開。` : `路上滿 ${S.maxActive} 個了。停一個，才開下一個。`), queueList()));
}

/* ---------- 專案 ---------- */
function renderProject(root, p) {
  const cp = p.checkpoint;
  root.append(h('div', { style: 'margin-bottom:10px' }, link('‹ 所有專案', () => go('map'))), h('div', { class: 'head' }, h('div', { class: 'acts' }, h('h1', {}, p.name), roleTag(p), p.url && h('a', { class: 'link sm', href: /^https?:/.test(p.url) ? p.url : 'https://' + p.url, target: '_blank', rel: 'noopener' }, '開網站')),
    h('div', { class: 'acts' }, p.proposal && btn('看 AI 的提案', () => go('proposal', p.id), 's'), (cp || p.map.length > 0) && btn(hasPlan(p) ? '重新規劃' : '讓 AI 規劃', () => go('plan', p.id), 'o s'), btn('專案設定', () => editProjectSheet(p), 'o s'))));
  if (routeOf(p).stops.length) root.append(h('div', { class: 'card rbox', style: 'margin-bottom:14px' }, p.proposal && h('p', { class: 'mu sm' }, '這是 AI 提案的路，還沒同意。下面是你現在的進度。'), route(p, (key, c) => c ? tileSheet(c) : (openStop = openStop ? null : { id: p.id, key }, render()), openStop?.id === p.id && openStop.key === 'fold' ? 'fold' : null)));

  const now = h('section', { class: 'card' });
  if (cp) {
    now.append(h('div', { class: 'row' }, h('h2', {}, cp.title), h('span', { class: 'mu sm' }, cp.due ? `${md(cp.due)}，${dueText(p)}` : dueText(p))), h('p', { class: 'mu sm', style: 'margin:4px 0 6px' }, '做到了就自己勾，AI 和流量數字都不會替你打分數。'),
      ...cp.criteria.map((c, i) => tick(c.ok, c.t, () => toggleCriterion(cp, i))));
    const views = p.metrics.filter(m => m.key === 'views');
    if (views.length) { const last = views.slice(-30), max = Math.max(1, ...last.map(m => m.value));
      now.append(h('details', { style: 'margin-top:14px' }, h('summary', {}, '看流量當參考'), h('p', { class: 'sm', style: 'margin-top:8px' }, `最近 7 天瀏覽 ${views.slice(-7).reduce((a, m) => a + m.value, 0).toLocaleString()}`), h('div', { class: 'spark' }, last.map(m => h('i', { style: `height:${m.value / max * 100}%`, title: `${md(m.date)}：${m.value}` }))))); }
    now.append(h('div', { class: 'acts', style: 'margin-top:18px' }, btn('檢查這一關', () => decideSheet(p)), btn('修改', () => cpEditSheet(p), 'o')));
  } else now.append(h('h2', {}, p.map.length ? '這張地圖走完了' : '還沒有地圖'), h('p', { class: 'mu', style: 'margin:6px 0 16px' }, p.map.length ? '接下來想往哪裡去？可以依現在的狀況再規劃一段。' : '丟一份計畫或寫幾句想法，AI 會畫出這個專案自己的路。'),
    h('div', { class: 'acts' }, btn('讓 AI 規劃', () => go('plan', p.id)), btn('自己訂下一關', () => cpEditSheet(p), 'o'), !p.map.length && !p.proposal && link(p.purpose ? '改初衷' : '為什麼想做它？', () => purposeSheet(p))));

  const todo = p.steps.filter(s => !s.doneDate), inp = field({ placeholder: '加一小步', onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) add(); } });
  const add = () => { const t = inp.value.trim(); if (t) act('POST', '/steps', { projectId: p.id, text: t }); };
  const own = s => ['manual', 'idea', 'ai'].includes(s.source);
  const stepRow = s => h('div', { class: 'li' }, h('button', { class: 'box', 'aria-label': `完成：${s.text}`, onclick: () => act('POST', `/steps/${s.id}/done`, null, '記下了，又前進一步') }), h('div', { class: 'g' }, s.text, s.note && h('div', { class: 'mu sm' }, s.note)),
    own(s) && s !== todo[0] && link('先做', () => act('POST', `/steps/${s.id}/first`, null, '排到最前面了')), own(s) ? link('刪掉', () => act('DELETE', `/steps/${s.id}`)) : h('span', { class: 'tag' }, s.source === 'backlog' ? 'BACKLOG' : 'Notion'));
  const steps = h('section', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, '一步一步來'), link('我卡住了', () => stuckSheet(p, todo[0]))), todo.slice(0, 5).map(stepRow), !todo.length && h('p', { class: 'mu', style: 'margin-top:8px' }, '還沒有小步'),
    todo.length > 5 && h('details', { style: 'margin-top:10px' }, h('summary', {}, `還有 ${todo.length - 5} 個`), todo.slice(5).map(stepRow)), h('div', { class: 'inline' }, inp, btn('加', add, 'o')));

  const note = field({ placeholder: '補記一筆' });
  const log = h('section', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, '最近 7 天'), h('div', { class: 'dots', title: `動了 ${p.activeDays} 天` }, p.week.map(d => h('i', { class: d.count ? 'on' : '', title: `${md(d.date)}：${d.count} 件` })))),
    !p.recent.length && h('p', { class: 'mu', style: 'margin-top:8px' }, '這週還沒有紀錄'), p.recent.slice(0, 6).map(x => h('div', { class: 'li sm' }, h('span', { class: 'd num' }, md(x.date)), h('span', { class: 'g' }, x.text), link('不算', () => act('DELETE', `/progress/${x.id}`)))),
    p.recent.length > 6 && h('p', { class: 'mu sm' }, `還有 ${p.recent.length - 6} 件`), h('div', { class: 'inline' }, note, btn('記', () => note.value.trim() && act('POST', '/progress', { projectId: p.id, text: note.value.trim() }, '記下了'), 'o')));
  const role = h('div', { class: 'acts', style: 'padding:0 6px' }, p.role === 'parked' && btn('開回地圖', () => activate(p), 's'), p.role === 'keep' && link('設成主推', () => act('PATCH', `/projects/${p.id}`, { role: 'main' })), p.role !== 'parked' && link('先停車', () => parkSheet(p)));
  root.append(h('div', { class: 'cols' }, h('div', { class: 'stack' }, cp ? [steps] : [now, steps]), h('div', { class: 'stack' }, cp && now, log, role)));
}
function tileSheet(c) {
  sheet(h('h2', {}, c.title), h('p', { class: 'mu sm', style: 'margin:6px 0 10px' }, c.status === 'passed' ? (c.decidedAt ? `${md(c.decidedAt)} 走過` : '規劃前就走過了') : c.status === 'planned' ? `預計 ${md(c.due) || '還沒訂日期'}，走到了再調整就好` : `現在這一關${c.started ? `，${md(c.started)} 開始` : ''}`),
    c.criteria.map(x => h('div', { class: 'chk' + (x.ok ? ' ok' : '') }, h('span', { class: 'box' }, x.ok ? '✓' : ''), h('span', { class: 't' }, x.t))), c.basis && h('p', { class: 'mu sm', style: 'margin-top:14px' }, `依據你的文件：「${c.basis}」`), h('div', { class: 'acts', style: 'margin-top:18px' }, btn('關閉', close, 'o')));
}
function purposeSheet(p) {
  const t = field({ rows: 4, placeholder: '例如：想讓朋友聚會不用下載就能一起玩' }, p.purpose);
  sheet(h('h2', {}, `為什麼想做「${p.name}」？`), h('p', { class: 'mu', style: 'margin:6px 0 12px' }, '用你自己的話寫。卡住的時候，步步會拿這句提醒你。'), t, h('div', { class: 'acts', style: 'margin-top:14px' }, btn('存起來', () => act('PATCH', `/projects/${p.id}`, { purpose: t.value.trim() }))));
}

/* ---------- AI 規劃 ---------- */
function renderPlan(root, p) {
  const docs = [], chosen = new Set(), list = h('div', {}), out = h('div', {});
  const words = field({ rows: 5, placeholder: '沒有文件也可以。寫寫看：你想做什麼、想讓誰用、現在做到哪、最煩惱什麼' });
  const showDocs = () => list.replaceChildren(...docs.map((d, i) => h('div', { class: 'li' }, h('span', { class: 'g' }, d.name), link('拿掉', () => { docs.splice(i, 1); showDocs(); }))));
  async function addFiles(files) {
    for (const f of files) {
      if (!/\.(md|markdown|txt)$/i.test(f.name)) { toast(`${f.name} 不是文字檔，先跳過`); continue; }
      if (f.size > 300_000) { toast(`${f.name} 太大了，挑重點的檔案就好`); continue; }
      docs.push({ name: f.name, text: await f.text() });
    }
    showDocs();
  }
  const file = h('input', { type: 'file', accept: '.md,.markdown,.txt', multiple: true, class: 'hidden', onchange: () => addFiles(file.files) });
  const drop = h('button', { class: 'drop', onclick: () => file.click(), ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); } }, h('h2', {}, '把規劃文件拖進來'), h('span', { class: 'mu sm' }, '或點這裡選檔案（.md、.txt）'));
  const go1 = btn('讓 AI 規劃', async () => {
    if (!docs.length && !chosen.size && !words.value.trim() && !p.hasPlanDoc) return toast('放一份文件，或寫兩句想法');
    go1.disabled = true;
    const w = waiting(WEB ? '等你選一種方式' : '正在讀你的文件和最近的進度，通常要一分鐘左右'); out.replaceChildren(w.el);
    try {
      await api('POST', `/projects/${p.id}/plan`, { docs, files: [...chosen], words: words.value });
      S = await api('GET', '/state');
      if (out.isConnected) go('proposal', p.id); else toast(`「${p.name}」的地圖規劃好了`);
    } catch (e) { go1.disabled = false; out.replaceChildren(aiError(e)); } finally { w.stop(); }
  });
  const repo = h('div', {});
  api('GET', `/projects/${p.id}/docs`).then(ds => { if (ds.length) repo.append(h('p', { class: 'lb' }, '專案資料夾裡找到的文件'), ...ds.map(d => h('button', { class: 'chk', 'aria-pressed': 'false', onclick: e => { const on = !chosen.has(d.name); on ? chosen.add(d.name) : chosen.delete(d.name); e.currentTarget.classList.toggle('ok', on); e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.firstChild.textContent = on ? '✓' : ''; } }, h('span', { class: 'box' }), h('span', {}, d.name)))); }).catch(() => {});
  root.append(link(`回到 ${p.name}`, () => go('project', p.id)), h('div', { class: 'head', style: 'margin-top:10px' }, h('h1', {}, `規劃「${p.name}」的地圖`)),
    h('div', { class: 'cols' }, h('section', { class: 'card' }, drop, file, list, repo, lb('或用自己的話寫', words), h('div', { class: 'acts', style: 'margin-top:18px' }, go1), out),
      h('section', { style: 'padding:8px 6px' }, h('h3', {}, 'AI 會做的事'), h('p', { style: 'margin:6px 0 18px' }, WEB ? '線上試用版沒有接 AI。可以先用範本自己改，或把提示詞貼給你自己的 AI，再把回答貼回來。' : '讀你的文件、最近的 commit 和做完的步驟，畫出 3～6 個這個專案自己的里程碑，再把第一關拆成小步。'),
        h('h3', {}, '你決定的事'), h('p', { style: 'margin:6px 0 18px' }, '每個里程碑都可以改、可以刪。按下同意之前，現在的地圖不會變。'), h('h3', {}, '資料去哪裡'), h('p', { style: 'margin-top:6px' }, WEB ? '留在你這個瀏覽器裡。只有你自己複製給 AI 的內容才會出去。' : '你選的文件和最近的進度，會透過你電腦上的 Claude Code 傳給你自己的 Claude 帳號。'))));
}
/** 看提案：一次只看一件事。1 這條路對嗎 → 2 現在這一關怎麼走 → 3 為什麼想做它。 */
function renderProposal(root, p) {
  const did = new Set(p.steps.filter(s => s.doneDate).map(s => s.text)), m = structuredClone(p.proposal), body = h('section', { class: 'card wz' }), nav = h('div', { class: 'row', style: 'margin-top:18px' }), top = h('div', {});
  m.steps = m.steps.filter(x => !did.has(x.text)); // 做完的就不用再看
  let at = 0, open = null, seen = false; // open：正在改的那一行；seen：看過初衷那一頁了沒
  const purpose = field({ rows: 3, 'aria-label': '你為什麼想做它', placeholder: '用你自己的話寫，卡住時會提醒你' }, p.purpose || m.purpose), fb = field({ rows: 3, placeholder: '例如：短片先不做，我想先找朋友試玩' }), out = h('div', {});
  const now = () => m.milestones.find(x => !x.done), lead = () => at ? m.steps[0] : now();
  const accept = () => {
    const ms = m.milestones.filter(x => x.title.trim());
    if (!ms.some(x => !x.done)) return toast('至少留一個還沒走到的里程碑');
    saveMap(p, { ...m, purpose: seen ? purpose.value.trim() : p.purpose, // 沒看過的初衷不替他填
       milestones: ms, steps: m.steps.filter(x => x.text.trim()) }).then(() => { page = { v: 'project', id: p.id }; openStop = null; toast('地圖換好了，從第一步開始'); return refresh(); }).catch(e => toast(e.message));
  };
  const drop = (list, x) => { list.splice(list.indexOf(x), 1); open = null; draw(); };
  /** 平常只有一行字，點了才展開來改。 */
  const line = (x, n, title, foot, ...edit) => h('div', { class: 'wl' + (open === x ? ' on' : '') + (x === lead() ? ' first' : '') }, h('button', { class: 'wh', 'aria-expanded': String(open === x), onclick: () => { open = open === x ? null : x; draw(); } }, h('i', { class: 'dot num' }, String(n)), h('b', {}, title), h('span', { class: 'mu sm' }, foot)), open === x && h('div', { class: 'we' }, edit));
  const done = () => btn('改好了', () => { open = null; draw(); }, 's');
  const views = [
    () => {
      const past = m.milestones.filter(x => x.done), ahead = m.milestones.filter(x => !x.done);
      return ['這條路對嗎？', '先看大方向就好。想改哪一關，點它。', past.length > 0 && h('details', { style: 'margin-bottom:12px' }, h('summary', {}, `已經走過 ${past.length} 關`), past.map(x => h('div', { class: 'li sm' }, h('span', { class: 'g' }, x.title), link('還沒做到', () => { x.done = false; draw(); }), link('刪掉', () => drop(m.milestones, x))))),
        ahead.map((x, i) => line(x, past.length + i + 1, x.title || '（沒有名稱）', i === 0 ? '現在' : md(x.due) || '之後',
          lb('名稱', field({ oninput: e => { x.title = e.target.value; } }, x.title)), lb('做到這些就過關，一行一個', field({ rows: Math.max(2, x.criteria.length), oninput: e => { x.criteria = lines(e.target.value); } }, x.criteria.join('\n'))), lb('檢查日', field({ type: 'date', oninput: e => { x.due = e.target.value || null; } }, x.due)),
          h('p', { class: 'mu sm', style: 'margin-top:12px' }, x.basis ? `根據你寫的：「${x.basis}」` : WEB ? '這是範本建議的，改成你的' : '這是 AI 推測的，看看對不對'), h('div', { class: 'acts', style: 'margin-top:12px' }, done(), link('刪掉這一關', () => drop(m.milestones, x)))))];
    },
    () => ['這一關，一步一步做', now()?.title ?? '', m.steps.map((x, i) => line(x, i + 1, x.text || '（空白）', i === 0 ? '先做這步' : '',
      x.note && h('p', { class: 'mu' }, x.note), lb('這一步', field({ oninput: e => { x.text = e.target.value; } }, x.text)), h('div', { class: 'acts', style: 'margin-top:12px' }, done(), link('刪掉這一步', () => drop(m.steps, x))))),
      !m.steps.length && h('p', { class: 'mu' }, '還沒有小步。用了這張地圖之後，可以自己加。')],
    () => ['你為什麼想做它？', '可以先空著。卡住的時候，步步會拿這句話提醒你。', purpose, m.questions.length > 0 && h('details', { style: 'margin-top:16px' }, h('summary', {}, `還有 ${m.questions.length} 個只有你能回答的問題`), m.questions.map(q => h('p', { style: 'margin-top:8px' }, q)))],
  ];
  const move = n => { at = n; seen ||= n === views.length - 1; open = null; draw(); scrollTo(0, 0); };
  function draw() {
    const [t, sub, ...rest] = views[at](), last = at === views.length - 1;
    top.replaceChildren(h('p', { class: 'mu sm' }, `「${p.name}」的地圖提案，${at + 1} / ${views.length}`), h('h1', { style: 'margin-top:4px' }, t), sub && h('p', { class: 'mu', style: 'margin:8px 0 18px' }, sub));
    body.replaceChildren(...rest.flat().filter(Boolean));
    nav.replaceChildren(at ? btn('上一步', () => move(at - 1), 'o') : h('span', {}), h('div', { class: 'acts' }, !last && link('不用看了，直接用', accept), last ? btn('用這張地圖', accept) : btn('下一步', () => move(at + 1))));
  }
  const again = btn('照這個重新規劃', async () => {
    if (!fb.value.trim()) return toast('寫一下想改哪裡');
    again.disabled = true; const w = waiting(WEB ? '等你選一種方式' : '正在照你說的改'); out.replaceChildren(w.el);
    try { await api('POST', `/projects/${p.id}/plan`, { feedback: fb.value.trim() }); S = await api('GET', '/state'); if (out.isConnected) { render(); scrollTo(0, 0); } else toast('改好了'); }
    catch (e) { again.disabled = false; out.replaceChildren(aiError(e)); } finally { w.stop(); }
  }, 'o');
  draw();
  root.append(h('div', { class: 'wizard' }, top, body, nav,
    h('details', { style: 'margin-top:36px' }, h('summary', {}, '整個方向不對？'), h('div', { style: 'margin:12px 0' }, fb), h('div', { class: 'acts' }, again, link('不要這份提案', () => { page = { v: 'map' }; act('DELETE', `/projects/${p.id}/plan`); })), out)));
}

/* ---------- 檢查點 ---------- */
function decideSheet(p) {
  const cp = p.checkpoint, ideas = S.ideas.filter(i => i.projectId === p.id), next = p.map.find(c => c.status === 'planned'), ok = cp.criteria.filter(c => c.ok).length, form = h('div', { style: 'margin-top:14px' });
  const box = h('div', {}), opt = (t, d, body) => h('button', { class: 'choice', onclick: e => { box.querySelectorAll('.choice').forEach(x => x.classList.remove('on')); e.currentTarget.classList.add('on'); form.replaceChildren(...body()); } }, h('b', {}, t), h('span', {}, d));
  const send = (body, msg) => act('POST', `/projects/${p.id}/decide`, body, msg);
  const nt = field({ placeholder: '例如：第一位付費使用者' }), nd = field({ type: 'date' }, next?.due > S.today ? next.due : addDays(S.today, 14)), rd = field({ type: 'date' }, addDays(S.today, 7));
  box.append(opt('過關，往下一關走', next ? `下一關：${next.title}` : '這是地圖上最後一關', () => [!next && lb('下一關是什麼？（留空就先走到這裡）', nt), lb('下一次檢查日', nd), h('div', { class: 'acts', style: 'margin-top:14px' }, btn('過關', () => send({ result: 'passed', nextTitle: next ? undefined : nt.value.trim() || undefined, nextDue: nd.value || null }, '過關了')))].filter(Boolean)),
    opt('縮小範圍，再試一次', '留在這一關，把標準改簡單一點', () => [lb('下次檢查日', rd), h('div', { class: 'acts', style: 'margin-top:14px' }, btn('再試一次', async () => { await send({ result: 'retry', due: rd.value }); cpEditSheet(P(p.id)); }))]),
    opt('先停車', '這陣子不推它，訂一天回來看', () => [h('div', { class: 'acts' }, btn('選回來看的日子', () => parkSheet(p, true)))]));
  sheet(h('h2', {}, cp.title), h('p', { style: 'margin-top:6px' }, `你訂的標準做到 ${ok} / ${cp.criteria.length}，最近 7 天動了 ${p.activeDays} 天。`), ok < cp.criteria.length && h('p', { class: 'mu sm' }, '還沒全做到也沒關係，這是用來決定下一步的資訊。'),
    h('p', { class: 'hint' }, p.activeDays >= 3 ? '這週一直有在往前，可以繼續走。' : p.activeDays ? '有動，但不多。縮小範圍再試一次，也是一種往前。' : '這週都沒動。先停車也沒關係，把位子讓給下一個。'), box, form,
    ideas.length > 0 && h('details', { style: 'margin-top:16px' }, h('summary', {}, `這段時間想到的 ${ideas.length} 個靈感`), ideas.map(i => h('div', { class: 'li sm' }, h('span', { class: 'g' }, i.text), ...[['下一步就做', { after: null }], ['排最後', {}]].map(([t, body]) => link(t, async e => { const li = e.target.parentNode; await api('POST', `/ideas/${i.id}/to-step`, body).then(() => { li.querySelectorAll('button').forEach(x => x.remove()); li.append('加進小步了'); S.ideas = S.ideas.filter(x => x.id !== i.id); }, er => toast(er.message)); }))))));
}
function cpEditSheet(p) {
  const cp = p.checkpoint, t = field({ placeholder: '走到哪裡算過關' }, cp?.title), d = field({ type: 'date' }, cp?.due ?? addDays(S.today, 14)), c = field({ rows: 4 }, (cp?.criteria ?? []).map(x => x.t).join('\n'));
  sheet(h('h2', {}, cp ? '修改這一關' : '訂下一關'), lb('名稱', t), lb('檢查日', d), lb('怎樣算做到，一行一個', c), h('div', { class: 'acts', style: 'margin-top:16px' }, btn('存起來', () => t.value.trim() ? act('POST', `/projects/${p.id}/checkpoint`, { title: t.value.trim(), due: d.value || null, criteria: lines(c.value) }) : toast('寫一下名稱')), btn('取消', close, 'o')));
}

/* ---------- 停車場 ---------- */
function parkSheet(p, fromCheckpoint) {
  const d = field({ type: 'date' }, addDays(S.today, 30)), why = field({ placeholder: '停在哪、為什麼先停（選填）' });
  sheet(h('h2', {}, `「${p.name}」先停車`), h('p', { class: 'mu', style: 'margin-top:6px' }, '地圖和進度都會留著，開回來就接著走。'), lb('哪天回來看', d), lb('留句話給那天的自己', why), h('div', { class: 'acts', style: 'margin-top:16px' }, btn('停車', () => {
    if (!d.value) return toast('選一天回來看');
    act('POST', `/projects/${p.id}/${fromCheckpoint ? 'decide' : 'park'}`, { result: 'parked', review: d.value, note: why.value.trim() }, `停好了，${md(d.value)} 回來看`);
  }), btn('取消', close, 'o')));
}
async function activate(p) {
  const r = await api('POST', `/projects/${p.id}/activate`).catch(e => { toast(e.message); return null; });
  if (!r) return;
  if (r.ok) { toast(`「${p.name}」回到路上了`); return refresh(); }
  sheet(h('h2', {}, `路上已經有 ${S.maxActive} 個專案`), h('p', { class: 'mu', style: 'margin-top:6px' }, `要開「${p.name}」，先選一個停車。`), active().map(a => h('button', { class: 'choice', onclick: () => parkSheet(a) }, h('b', {}, `停「${a.name}」`), h('span', {}, `最近 7 天動了 ${a.activeDays} 天`))));
}
/** 記靈感：提到專案名字就直接排進去；沒提到就請 AI 在背景判斷，不用等。 */
async function saveIdea(text) {
  if (!text.trim()) return toast('先寫一下想到什麼');
  const i = await act('POST', '/ideas', { text: text.trim() });
  if (!i) return;
  if (i.projectId) return toast(`排進「${P(i.projectId).name}」了，過關時再看`);
  toast('記下了，先回去做手上的事');
  if (!S.projects.length) return;
  if (WEB) return moveIdea(i, true);      // 沒有 AI 可以判斷，就多問一句
  api('POST', `/ideas/${i.id}/sort`).then(async r => {
    if (!r.projectId) return;
    toast(`靈感排進「${P(r.projectId)?.name}」了`);
    S = await api('GET', '/state');
    if (page.v === 'park' && !document.getElementById('sheet')) render();
  }).catch(() => {});            // 分不出來就留在「新網站」，使用者可以自己改
}
function ideaSheet() {
  const t = field({ rows: 3, placeholder: '想到什麼先寫下來' });
  t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveIdea(t.value); } });
  sheet(h('h2', {}, '記下靈感，先回去做手上的事'), lb('靈感（按 Enter 記下）', t), h('p', { class: 'mu sm', style: 'margin-top:8px' }, '會自動排進相關的專案，過關時再拿出來看。' + (WEB ? '看不出是哪個專案時，會問你一句。' : '看不出是哪個專案時，會請你的 Claude 判斷。')), h('div', { class: 'acts', style: 'margin-top:16px' }, btn('記下', () => saveIdea(t.value))));
}
const dropIdea = i => link('放下', () => { if (confirm('刪掉這個靈感？')) act('DELETE', `/ideas/${i.id}`); });
function moveIdea(i, ask) {
  sheet(h('h2', {}, ask ? '記下了。這是哪個專案的？' : '這個靈感放哪裡？'), h('p', { class: 'mu', style: 'margin-top:6px' }, i.text), [[null, '新網站的想法'], ...S.projects.map(p => [p.id, p.name])].filter(([id]) => ask || id !== i.projectId).map(([id, name]) => h('button', { class: 'choice', onclick: () => act('PATCH', `/ideas/${i.id}`, { projectId: id }, ask ? '排好了，先回去做手上的事' : '換好了') }, h('b', {}, name))));
}
/** 靈感要排在哪：看它幫不幫得到這一關。AI 只標建議，按了才算。 */
function placeSheet(i) {
  const p = P(i.projectId), cp = p.checkpoint, todo = p.steps.filter(s => !s.doneDate);
  const put = (body, msg) => () => act('POST', `/ideas/${i.id}/to-step`, body, msg);
  const opt = (t, d, on) => h('button', { class: 'choice', onclick: on }, h('b', {}, t), h('span', {}, d));
  const o = {
    first: opt('下一步就做', '它直接幫到這一關', put({ after: null }, '排好了，這是下一步')),
    last: opt('排在最後面', '有幫助，但不急', put({}, '排在小步的最後面')),
    keep: opt('這一關先不做', '跟這一關無關，過關時再拿出來看', () => { close(); toast('先留著，過關時再看'); }),
  };
  const box = h('div', {}, todo.length ? [o.first, o.last, o.keep] : [o.first, o.keep]), say = h('p', { class: 'mu sm', role: 'status', style: 'margin:12px 0 4px' }, WEB ? '' : '你的 Claude 正在看該排哪裡，也可以直接選。');
  sheet(h('h2', {}, '做了它，會更接近過關嗎？'), h('p', { style: 'margin-top:6px' }, i.text),
    cp && h('p', { class: 'mu sm', style: 'margin-top:10px' }, `這一關：${cp.title}。還差：${cp.criteria.filter(c => !c.ok).map(c => c.t).join('、') || '都做到了'}`), say, box);
  if (WEB) return;
  api('POST', `/ideas/${i.id}/place`).then(r => {
    if (!box.isConnected) return;
    const s = todo.find(x => x.id === r.after), el = r.place === 'after' ? s && opt(`排在「${s.text}」後面`, '', put({ after: s.id }, '排好了')) : o[r.place] ?? o.first;
    if (!el) return say.replaceChildren('你自己選就好。');
    el.classList.add('on'); el.querySelector('b').append('（建議）'); el.querySelector('span').textContent = r.why; box.prepend(el);
    say.replaceChildren('Claude 的建議排在最上面，要不要照做由你決定。');
  }).catch(e => say.replaceChildren(e.message + ' 你也可以直接選。'));
}
/** 清單太長就先收起來。 */
const few = (list, n, row) => [list.slice(0, n).map(row), list.length > n && h('details', { style: 'margin-top:10px' }, h('summary', {}, `還有 ${list.length - n} 個`), list.slice(n).map(row))];
/** 確定要做：有位子就開始；路上滿了，自己選換掉哪個，或排第一個等。 */
function doIdeaSheet(i) {
  const name = field({ 'aria-label': '專案名稱' }, i.text), full = active().length >= S.maxActive;
  const start = async (body, msg) => {
    if (!name.value.trim()) return toast('寫一下名稱');
    const p = await act('POST', `/ideas/${i.id}/to-project`, { ...body, name: name.value.trim() }, msg);
    if (p) go('project', p.id);
  };
  const choice = (t, d, onclick) => h('button', { class: 'choice', onclick }, h('b', {}, t), h('span', {}, d));
  sheet(h('h2', {}, '把它變成專案'), lb('專案名稱', name),
    full ? [h('p', { style: 'margin-top:18px' }, `路上已經有 ${S.maxActive} 個專案了，要怎麼排？`),
      choice('先排隊，排第一個', '路上空出位子，下一個就是它', () => start({}, '排在第一個了')),
      active().slice().reverse().map(a => choice(`換掉「${a.name}」，現在就做`, `「${a.name}」先停車，${md(addDays(S.today, 30))} 再回來看，進度都會留著`, () => start({ swap: a.id }, `開始了，「${a.name}」先停車`)))]
      : [h('p', { class: 'mu', style: 'margin-top:14px' }, '先試 7 天：做一個小版本，拿給 1 個人看，再決定要不要繼續。'), h('div', { class: 'acts', style: 'margin-top:18px' }, btn('開始做', () => start({}, '開始試，7 天後決定要不要繼續')), btn('再想想', close, 'o'))]);
}
function renderPark(root) {
  const fresh = S.ideas.filter(i => !i.projectId).sort((a, b) => a.ready.localeCompare(b.ready)), groups = S.projects.map(p => [p, S.ideas.filter(i => i.projectId === p.id)]).filter(([, l]) => l.length);
  const li = (i, foot, ...acts) => h('div', { class: 'li' }, h('div', { class: 'g' }, i.text, foot && h('div', { class: 'mu sm' }, foot)), acts, link('換地方', () => moveIdea(i)), dropIdea(i));
  root.append(h('div', { class: 'head' }, h('h1', {}, '靈感'), btn('＋ 記靈感', ideaSheet, 'o')));
  root.append(h('div', { class: 'cols' },
    h('section', { class: 'card' }, h('h2', {}, '新網站的靈感'), h('p', { class: 'mu sm', style: 'margin-top:4px' }, '確定要做就開始，先試 7 天。還不確定，放 3 天再看。'), !fresh.length && h('p', { class: 'mu', style: 'margin-top:10px' }, '還沒有'),
      few(fresh, 5, i => li(i, i.ready > S.today ? `還不確定的話，${md(i.ready)} 再看` : `${md(i.created)} 想到的，還想做嗎？`, btn('確定要做', () => doIdeaSheet(i), i.ready > S.today ? 'o s' : 's')))),
    h('section', { class: 'card' }, h('h2', {}, '專案裡的靈感'), h('p', { class: 'mu sm', style: 'margin-top:4px' }, '過關的時候會拿出來，現在不用處理。'), !groups.length && h('p', { class: 'mu', style: 'margin-top:10px' }, '還沒有'),
      groups.map(([p, l]) => h('details', { style: 'margin-top:12px' }, h('summary', {}, `${p.name}，${l.length} 個`), l.map(i => li(i, '', link('變成小步', () => placeSheet(i)))))))));
}

/* ---------- 回顧、設定 ---------- */
function renderReview(root) {
  const ps = S.projects.filter(p => p.role !== 'parked' || p.recent.length);
  root.append(h('div', { class: 'head' }, h('h1', {}, '這 7 天，你推進了這些'), h('span', { class: 'mu' }, `${md(addDays(S.today, -6))} 到 ${md(S.today)}`)), h('div', { class: 'cols', style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))' }, ps.map(p => h('section', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, p.name), h('div', { class: 'dots' }, p.week.map(d => h('i', { class: d.count ? 'on' : '', title: md(d.date) })))),
    h('p', { style: 'margin:12px 0 8px' }, h('span', { class: 'big num' }, p.recent.length), ' 件，', p.checkpoint ? `往「${p.checkpoint.title}」走` : '還沒訂下一關'), p.recent.slice(0, 8).map(x => h('div', { class: 'li sm' }, h('span', { class: 'd num' }, md(x.date)), h('span', { class: 'g' }, x.text)))))));
}
function renderSet(root) {
  const out = h('div', { style: 'margin-top:12px' });
  const sync = btn('現在同步', async () => { sync.disabled = true; out.replaceChildren(h('p', { class: 'mu sm' }, '同步中')); try { const r = await api('POST', '/sync'); S = await api('GET', '/state'); out.replaceChildren(...r.map(x => h('p', { class: 'sm' + (x.ok ? '' : ' err') }, `${x.project}／${x.source}：${x.detail}`))); } catch (e) { out.replaceChildren(h('p', { class: 'err' }, e.message)); } sync.disabled = false; }, 'o');
  root.append(h('div', { class: 'head' }, h('h1', {}, '設定')), h('div', { class: 'cols' }, h('section', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, '專案'), btn('＋ 新增專案', addProjectSheet, 'o s')), S.projects.map(p => h('div', { class: 'li' }, h('div', { class: 'g' }, p.name, h('div', { class: 'mu sm' }, Object.keys(p.sources).length ? `自動讀取 ${Object.keys(p.sources).map(k => ({ git: 'Git', notion: 'Notion', ga4: 'GA4' })[k] ?? k).join('、')}` : '手動記錄')), link('修改', () => editProjectSheet(p))))),
    WEB ? h('section', { class: 'card' }, h('h2', {}, '線上試用版'), h('p', { style: 'margin:8px 0' }, '資料只存在你這個瀏覽器。換手機、清除瀏覽資料或用無痕模式，就看不到了。'), h('p', { class: 'mu sm', style: 'margin-bottom:16px' }, '想常常用的話，從瀏覽器選單「加到主畫面」，就會像 App 一樣。自動讀 Git、Notion 和接 AI，要裝電腦版才有。'),
      h('div', { class: 'acts' }, h('a', { class: 'btn o', href: 'https://github.com/shiki0akira/bubu', target: '_blank', rel: 'noopener' }, '看電腦版怎麼裝'), link('清掉全部資料', () => { if (confirm('清掉這個瀏覽器裡的所有專案和紀錄？不能復原。')) window.bubuReset(); })))
      : h('section', { class: 'card' }, h('h2', {}, '同步進度'), h('p', { class: 'mu sm', style: 'margin:6px 0 14px' }, `每 30 分鐘自動讀一次 commit、Notion 和流量。${S.lastSync ? `上次：${new Date(S.lastSync).toLocaleString('zh-TW', { hour12: false })}` : ''}`), sync, out)));
}
function addProjectSheet() {
  const n = field({ placeholder: '網站名稱' }), u = field({ placeholder: 'https://' }), f = field({ placeholder: '例如 C:/Users/me/my-site（選填）' }), w = field({ rows: 2, placeholder: '用你自己的話（選填）' });
  sheet(h('h2', {}, '新增專案'), h('p', { class: 'mu', style: 'margin-top:6px' }, active().length < S.maxActive ? '寫個名稱就能開始，其他之後再補。' : `路上已經有 ${S.maxActive} 個，新的會先放在停車場，一樣可以先規劃。`), lb('名稱', n), lb('為什麼想做它', w), lb('網址', u), !WEB && lb('專案資料夾，用來讀 commit 和計畫文件', f), h('div', { class: 'acts', style: 'margin-top:16px' }, btn('下一步：規劃地圖', async () => {
    if (!n.value.trim()) return toast('先寫名稱');
    const dir = f.value.trim().replaceAll('\\', '/');
    const p = await act('POST', '/projects', { name: n.value.trim(), url: u.value.trim(), sources: dir ? { git: { path: dir } } : {} });
    if (!p) return;
    if (w.value.trim()) await act('PATCH', `/projects/${p.id}`, { purpose: w.value.trim() });
    if (p.role === 'parked') toast(`路上滿了，先放在停車場`);
    go('plan', p.id);
  })));
}
function editProjectSheet(p) {
  const n = field({}, p.name), u = field({}, p.url), src = field({ rows: 8, spellcheck: 'false' }, JSON.stringify(p.sources, null, 2));
  sheet(h('h2', {}, '專案設定'), lb('名稱', n), lb('網址', u), !WEB && h('details', { style: 'margin-top:14px' }, h('summary', {}, '資料來源（進階，JSON）'), src), h('div', { class: 'acts', style: 'margin-top:16px' }, btn('存起來', () => { let s; try { s = JSON.parse(src.value || '{}'); } catch { return toast('資料來源的 JSON 格式不對'); } act('PATCH', `/projects/${p.id}`, { name: n.value.trim() || p.name, url: u.value.trim(), sources: s }, '存好了'); }),
    link('刪除專案', () => { if (confirm(`刪除「${p.name}」？地圖和紀錄都會刪掉，不能復原。`)) act('DELETE', `/projects/${p.id}`); })));
}

/* ---------- 切換 ---------- */
const VIEWS = { project: renderProject, today: renderToday, map: renderMap, park: renderPark, review: renderReview, set: renderSet, plan: renderPlan, proposal: renderProposal };
function go(v, id) {
  menu(false);
  if (page.v !== v || page.id !== id) { page = { v, id }; openStop = null; history.pushState(page, '', addr()); }
  render(); scrollTo(0, 0);
}
const addr = () => page.v === 'today' ? './' : `?v=${page.v}${page.id ? `&id=${page.id}` : ''}`;
// 瀏覽器和手機的「上一頁」回到剛才那一頁，不會整個關掉
addEventListener('popstate', e => { page = e.state?.v ? e.state : { v: 'today' }; openStop = null; render(); });
const menu = on => document.body.classList.toggle('menu', on);
/** 側欄：上面是每天會用的，中間照層級列專案，排隊的收起來。 */
let showQueue = false;
function renderSide() {
  const item = (v, text, n) => h('button', { class: 'nv' + (page.v === v ? ' on' : ''), 'aria-current': page.v === v ? 'page' : null, onclick: () => go(v) }, h('span', { class: 'one' }, text), n > 0 && h('span', { class: 'num mu sm' }, n));
  const proj = p => h('button', { class: 'nv' + (page.id === p.id ? ' on' : ''), onclick: () => go('project', p.id) }, h('span', { class: 'one' }, p.name), p.due.kind === 'due' && p.role !== 'parked' ? h('span', { class: 'tag doc' }, '該檢查') : p.proposal && h('span', { class: 'tag doc' }, '有提案'));
  const tier = (name, list) => list.length > 0 && [h('p', { class: 'tn' }, name), list.map(proj)];
  document.getElementById('nav').replaceChildren(...[item('today', '今天'), item('park', '靈感', S.ideas.length), item('map', '所有專案'),
    tier('主推', active().slice(0, 1)), tier('維持', active().slice(1)),
    S.queue.length > 0 && h('details', { open: showQueue, ontoggle: e => { showQueue = e.currentTarget.open; } }, h('summary', { class: 'tn' }, `排隊 ${S.queue.length}`), h('div', { class: 'ql' }, S.queue.map(q => proj(P(q.projectId))))),
    h('button', { class: 'nv mu', onclick: addProjectSheet }, '＋ 新增專案'), h('div', { class: 'end' }, item('review', '這 7 天'), item('set', '設定'))].flat(3).filter(Boolean));
}
function render() {
  close();
  if (!S) return;
  const p = page.id && P(page.id);
  if ((page.id && !p) || (page.v === 'proposal' && !p.proposal)) page = { v: 'map' };
  history.replaceState(page, '', addr());
  const root = document.getElementById('app'); root.replaceChildren();
  VIEWS[page.v](root, p);
  renderSide();
}
document.querySelectorAll('[data-idea]').forEach(b => b.addEventListener('click', () => { if (S) { menu(false); ideaSheet(); } }));
document.getElementById('burger').addEventListener('click', () => menu(true));
document.getElementById('shade').addEventListener('click', () => menu(false));
// 還沒安裝時，讓「裝成 App」按鈕出現
let install = null;
const installBtn = document.getElementById('install');
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; installBtn.classList.remove('hidden'); });
addEventListener('appinstalled', () => { installBtn.classList.add('hidden'); toast('裝好了，之後從開始選單打開「步步」'); });
installBtn.addEventListener('click', () => { install?.prompt(); install = null; installBtn.classList.add('hidden'); });
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (document.getElementById('sheet')) close(); else if (document.body.classList.contains('menu')) menu(false); }
  // 任何一頁按 N 都能記靈感
  if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && S && !document.getElementById('sheet') && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); ideaSheet(); }
});
// 回到視窗時更新；正在填東西就不要動它（選檔案關掉視窗也會觸發 focus）
const idle = () => !document.getElementById('sheet') && !['plan', 'proposal'].includes(page.v) && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName);
// 視窗開著不關，也要換得到新版：回到視窗時問一次，有新版而且沒在填東西就重新載入
const sw = navigator.serviceWorker;
let outdated = false;
if (sw?.controller) sw.addEventListener('controllerchange', () => { outdated = true; if (idle()) location.reload(); });
addEventListener('focus', () => {
  if (!idle()) return;
  if (outdated) return location.reload();
  sw?.getRegistration().then(r => r?.update()).catch(() => {});
  refresh().catch(() => {});
});
refresh().then(() => { if (qs.get('v') === 'idea') ideaSheet(); }).catch(() => {
  document.getElementById('app').replaceChildren(WEB ? h('section', { class: 'card' }, h('h2', {}, '打不開步步'), h('p', { style: 'margin:8px 0 16px' }, '可能是瀏覽器太舊，或無痕模式不讓網頁存資料。換一般模式再試一次。'), btn('再試一次', () => location.reload())) : h('section', { class: 'card' }, h('h2', {}, '步步還沒啟動'), h('p', { style: 'margin:8px 0 16px' }, '在終端機執行 ', h('code', {}, 'node bin/bubu.js start'), '，再回來按一次。'), btn('再試一次', () => location.reload())));
});
