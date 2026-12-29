// 高階動作：儀表板（HTTP）和 Claude（MCP）都走這一層，規則只寫一次。
import { Store } from './store/db.ts';
import { activeDays, activeProjects, canActivate, dueState, nextStage, nextStep, openCheckpoint, queue, routeIdea, suggest } from './core/rules.ts';
import { addDays, diffDays, last7, today } from './core/dates.ts';
import { COOL_DAYS, MAX_ACTIVE, STAGES, TRIAL_DAYS, type Criterion, type MapProposal, type Project } from './core/types.ts';

export class Bubu {
  store: Store;
  constructor(store: Store) { this.store = store; }

  /** 路上有專案，就一定有一個主推（停車或刪掉主推之後，由下一個補上）。 */
  private ensureMain() {
    const on = activeProjects(this.store.projects());
    if (on.length && on[0].role !== 'main') this.store.updateProject(on[0].id, { role: 'main' });
  }

  /** 儀表板要的全部資料。 */
  overview(t = today()) {
    this.ensureMain();
    const s = this.store.snapshot();
    const days = last7(t);
    const day = this.dayPlan(t);
    const proposals = this.store.proposals();
    const sug = suggest(s, t, day.items.find(x => !x.done)?.projectId ?? day.items[0]?.projectId);
    const projects = s.projects.map(p => {
      const cp = openCheckpoint(p.id, s.checkpoints);
      const mine = s.progress.filter(x => x.projectId === p.id);
      return {
        ...p,
        planDoc: undefined,       // 文件可能很長，畫面不需要
        hasPlanDoc: !!p.planDoc,
        map: s.checkpoints.filter(c => c.projectId === p.id && c.status !== 'parked'),
        proposal: proposals.find(x => x.projectId === p.id && x.kind === 'map')?.payload as MapProposal | undefined ?? null,
        stageName: STAGES[p.stage][0],
        checkpoint: cp ?? null,
        due: dueState(cp, t),
        nextStep: nextStep(p.id, s.steps) ?? null,
        steps: s.steps.filter(x => x.projectId === p.id),
        week: days.map(d => ({ date: d, count: mine.filter(x => x.date === d).length })),
        activeDays: activeDays(p.id, s.progress, t),
        recent: mine.filter(x => days.includes(x.date)).reverse(),
        history: s.checkpoints.filter(c => c.projectId === p.id && c.status !== 'open' && c.status !== 'retry' && c.status !== 'planned'),
        metrics: this.store.metrics(p.id).slice(-60),
      };
    });
    return {
      today: t,
      maxActive: MAX_ACTIVE,
      stages: STAGES,
      day,
      suggestion: sug && { projectId: sug.project.id, step: sug.step ?? null, reason: sug.reason },
      doneToday: s.progress.filter(x => x.date === t).length,
      projects,
      queue: queue(s, t, this.pinned()),
      ideas: this.store.ideas().map(i => ({ ...i, ready: addDays(i.created, COOL_DAYS) })),
      unconfirmed: s.progress.filter(x => !x.confirmed),
      lastSync: this.store.getKv('lastSync'),
      lastOpenGap: this.openGap(t),
    };
  }

  /** 距離上次打開隔了幾天（給「歡迎回來」用）。 */
  private openGap(t: string): number {
    const last = this.store.getKv('lastOpen');
    if (last !== t) { this.store.setKv('lastOpenPrev', last ?? t); this.store.setKv('lastOpen', t); }
    const prev = this.store.getKv('lastOpenPrev') ?? t;
    return diffDays(prev, t);
  }

  /** 今天選了哪些專案，照順序。base＝選的當下已經做完幾步，之後多做一步才算「今天這個做完了」。 */
  private picks(t: string): Array<{ id: string; base: number }> {
    const raw = this.store.getKv('pick'); if (!raw) return [];
    const p = JSON.parse(raw); if (p.date !== t) return [];
    const list: Array<{ id: string; base: number }> = p.items ?? [{ id: p.projectId, base: 0 }];
    const on = new Set(activeProjects(this.store.projects()).map(x => x.id));
    return list.filter(x => on.has(x.id));
  }
  private doneSteps(projectId: string, t: string) { return this.store.steps().filter(s => s.projectId === projectId && s.doneDate === t).length; }
  private savePicks(items: Array<{ id: string; base: number }>, t: string) { this.store.setKv('pick', JSON.stringify({ date: t, items })); }
  /** 今天要推哪幾個（可以不只一個）。 */
  setPicks(ids: string[], t = today()) {
    const old = this.picks(t);
    this.savePicks([...new Set(ids)].map(id => old.find(x => x.id === id) ?? { id, base: this.doneSteps(id, t) }), t);
  }
  /** 先做這個：排到今天的第一個；今天做完過的，就是再做一件。 */
  pick(projectId: string, t = today()) {
    this.savePicks([{ id: projectId, base: this.doneSteps(projectId, t) }, ...this.picks(t).filter(x => x.id !== projectId)], t);
  }
  dayPlan(t = today()) {
    const items = this.picks(t).map(x => ({ projectId: x.id, done: this.doneSteps(x.id, t) > x.base }));
    return { picked: items.length > 0, items, allDone: items.length > 0 && items.every(x => x.done) };
  }

  addProject(input: { name: string; url?: string; stage?: number; sources?: Project['sources'] }) {
    const role = canActivate(this.store.projects())
      ? (activeProjects(this.store.projects()).some(p => p.role === 'main') ? 'keep' : 'main')
      : 'parked';
    const p = this.store.addProject({ ...input, role });
    if (role === 'parked') this.store.updateProject(p.id, { review: addDays(today(), 14), parkNote: '地圖滿了，先停車' });
    return this.store.project(p.id)!;
  }

  private pinned(): string[] { return JSON.parse(this.store.getKv('queueFirst') ?? '[]'); }
  /** 把排隊中的專案排到最前面。 */
  queueFirst(projectId: string) { this.store.setKv('queueFirst', JSON.stringify([projectId, ...this.pinned().filter(x => x !== projectId)])); }

  /** 記靈感：沒指定專案就看內容提到誰，自動排進去。不會變成今天要做的事。 */
  addIdea(text: string, projectId: string | null = null) {
    return this.store.addIdea(text, projectId ?? routeIdea(text, this.store.projects()));
  }

  /** 靈感變成小步。after：排在哪一步後面，null＝下一步就做，沒給＝最後面。 */
  ideaToStep(ideaId: string, after?: string | null) {
    const i = this.store.idea(ideaId); if (!i?.projectId) throw new Error('這個靈感沒有掛在專案上');
    const projectId = i.projectId;
    return this.store.tx(() => {
      const ord = after === undefined ? undefined : this.store.ordAfter(projectId, after);
      const sid = this.store.upsertStep({ projectId, text: i.text, source: 'idea', sourceRef: ideaId, ord });
      this.store.deleteIdea(ideaId);
      return sid;
    });
  }

  /** 新網站的靈感變成專案：有位子就先試做 7 天，沒有就排第一個。swap：換掉路上的哪一個。 */
  tryIdea(ideaId: string, o: { name?: string; swap?: string } = {}) {
    const i = this.store.idea(ideaId); if (!i) throw new Error('找不到靈感');
    return this.store.tx(() => {
      if (o.swap) { this.park(o.swap, addDays(today(), 30), `先換「${o.name || i.text}」上來做`); this.ensureMain(); }
      const p = this.addProject({ name: o.name || i.text });
      if (p.role !== 'parked') this.startTrial(p.id); else this.queueFirst(p.id); // 說了確定要做，就排第一個
      if (p.name !== i.text) this.store.updateProject(p.id, { planDoc: i.text }); // 改了名字，原本寫的還留著給 AI 規劃用
      this.store.deleteIdea(ideaId);
      return this.store.project(p.id)!;
    });
  }
  /** 還沒有地圖的專案，先給一個 7 天的小檢查點：試了再決定要不要往前。 */
  private startTrial(projectId: string) {
    if (this.store.checkpoints().some(c => c.projectId === projectId)) return;
    this.setCheckpoint(projectId, `先試 ${TRIAL_DAYS} 天`, addDays(today(), TRIAL_DAYS), ['做出一個打得開的小版本', '拿給 1 個人看，記下他的反應']);
  }

  park(projectId: string, review: string, note = '') {
    this.store.updateProject(projectId, { role: 'parked', review, parkNote: note });
    const cp = openCheckpoint(projectId, this.store.checkpoints());
    if (cp) this.store.updateCheckpoint(cp.id, { status: 'parked' });
  }

  /** 開回地圖；位子滿了回傳 false，讓畫面請使用者先停一個。 */
  activate(projectId: string): boolean {
    if (!canActivate(this.store.projects())) return false;
    const hasMain = activeProjects(this.store.projects()).some(p => p.role === 'main');
    this.store.updateProject(projectId, { role: hasMain ? 'keep' : 'main', review: null, parkNote: '' });
    // 停車時正在走的那一關，回來就接著走
    const cps = this.store.checkpoints().filter(c => c.projectId === projectId);
    const last = cps.filter(c => c.status === 'parked').at(-1);
    if (last && !openCheckpoint(projectId, cps)) this.store.updateCheckpoint(last.id, { status: 'open' });
    this.store.setKv('queueFirst', JSON.stringify(this.pinned().filter(x => x !== projectId)));
    this.startTrial(projectId);
    return true;
  }

  setCheckpoint(projectId: string, title: string, due: string | null, criteria: string[]) {
    const old = openCheckpoint(projectId, this.store.checkpoints())?.criteria ?? [];
    const list: Criterion[] = (criteria.length ? criteria : [title]).map(t => ({ t, ok: !!old.find(o => o.t === t && o.ok) }));
    return this.store.setCheckpoint(projectId, title, due, list);
  }

  /** 檢查點三選一。 */
  decide(projectId: string, d: { result: 'passed'; nextTitle?: string; nextDue?: string | null; nextCriteria?: string[] }
    | { result: 'retry'; due: string } | { result: 'parked'; review: string; note?: string }) {
    const p = this.store.project(projectId); if (!p) throw new Error('找不到專案');
    const cp = openCheckpoint(projectId, this.store.checkpoints()); if (!cp) throw new Error('這個專案沒有進行中的檢查點');
    if (d.result === 'passed') {
      this.store.updateCheckpoint(cp.id, { status: 'passed' });
      this.store.addProgress({ projectId, date: today(), text: '過關：' + cp.title, source: 'milestone', sourceRef: cp.id });
      // 地圖上有下一個里程碑就直接走過去；沒有才用使用者新訂的
      const next = this.store.checkpoints().find(c => c.projectId === projectId && c.status === 'planned');
      this.store.clearAiSteps(projectId);
      if (next && !d.nextTitle) {
        this.store.updateCheckpoint(next.id, { status: 'open', started: today(), due: d.nextDue ?? next.due });
        this.store.updateProject(projectId, { stage: next.stage ?? p.stage });
      } else {
        this.store.updateProject(projectId, { stage: nextStage(p.stage) });
        if (d.nextTitle) this.setCheckpoint(projectId, d.nextTitle, d.nextDue ?? null, d.nextCriteria ?? []);
      }
    } else if (d.result === 'retry') {
      this.store.updateCheckpoint(cp.id, { status: 'retry', due: d.due });
    } else {
      this.park(projectId, d.review, d.note);
    }
  }

  /** 使用者同意（可能改過）的地圖，才真的存進去。 */
  applyMap(projectId: string, m: MapProposal) {
    const p = this.store.project(projectId); if (!p) throw new Error('找不到專案');
    const ahead = m.milestones.filter(x => !x.done);
    if (!ahead.length) throw new Error('地圖上至少要有一個還沒走到的里程碑');
    this.store.tx(() => {
      const all = this.store.checkpoints().filter(c => c.projectId === projectId);
      const passed = all.filter(c => c.status === 'passed');
      const oldOk = new Set(all.flatMap(c => c.criteria.filter(x => x.ok).map(x => x.t)));
      this.store.clearUnpassed(projectId);
      let ord = Math.max(0, ...passed.map(c => c.ord));
      // 已經有走過的紀錄就不再加 AI 說的「已完成」，避免重複
      const behind = passed.length ? [] : m.milestones.filter(x => x.done);
      for (const x of [...behind, ...ahead]) {
        this.store.insertCheckpoint({
          projectId, title: x.title, due: x.done ? null : x.due, basis: x.basis, stage: x.stage, ord: ++ord,
          criteria: (x.criteria.length ? x.criteria : [x.title]).map(t => ({ t, ok: x.done || oldOk.has(t) })),
          status: x.done ? 'passed' : x === ahead[0] ? 'open' : 'planned', started: x === ahead[0] ? today() : null,
        });
      }
      this.store.updateProject(projectId, { stage: ahead[0].stage, purpose: m.purpose || p.purpose });
      this.store.clearAiSteps(projectId);
      const did = new Set(this.store.steps().filter(x => x.projectId === projectId && x.doneDate).map(x => x.text));
      for (const s of m.steps.filter(x => !did.has(x.text)).reverse()) this.store.addStepFirst(projectId, s.text, s.note);
      this.store.deleteProposal(projectId, 'map');
    });
  }

  /** 檢查點的證據：AI 整理時用，也顯示在儀表板。 */
  evidence(projectId: string) {
    const p = this.store.project(projectId); if (!p) throw new Error('找不到專案');
    const cp = openCheckpoint(projectId, this.store.checkpoints());
    const since = cp ? addDays(today(), -30) : addDays(today(), -14);
    const prog = this.store.progress(since).filter(x => x.projectId === projectId);
    const metrics = this.store.metrics(projectId).filter(m => m.date >= since);
    return { project: p.name, stage: STAGES[p.stage][0], checkpoint: cp ?? null, progressCount: prog.length, progress: prog.map(x => `${x.date} ${x.text}（${x.source}）`), metrics };
  }

  /** 早上簡報（規則版；Claude 的 /步步 會在這上面再整理成人話）。 */
  brief(t = today()) {
    const o = this.overview(t);
    const y = addDays(t, -1);
    const s = this.store.snapshot();
    const yesterday = o.projects.map(p => ({ project: p.name, items: s.progress.filter(x => x.projectId === p.id && x.date === y).map(x => x.text) })).filter(x => x.items.length);
    const sp = o.suggestion && o.projects.find(p => p.id === o.suggestion!.projectId);
    const due = o.projects.filter(p => p.role !== 'parked' && p.checkpoint && (p.due.kind === 'due' || (p.due.kind === 'later' && p.due.days <= 7)))
      .map(p => ({ project: p.name, checkpoint: p.checkpoint!.title, inDays: p.due.kind === 'later' ? p.due.days : 0 }));
    const comeBack = o.projects.filter(p => p.role === 'parked' && p.review && p.review <= t).map(p => p.name);
    const lines: string[] = [];
    lines.push(yesterday.length ? '昨天推進了：' + yesterday.map(x => `${x.project}（${x.items.length} 步）`).join('、') : '昨天沒有紀錄，沒關係，今天從一小步開始。');
    if (sp) lines.push(`今天的一小步：${sp.name}${o.suggestion!.step ? '「' + o.suggestion!.step.text + '」' : '（還沒有下一步，先加一步）'}（${o.suggestion!.reason}）`);
    for (const d of due) lines.push(d.inDays === 0 ? `檢查日到了：${d.project}「${d.checkpoint}」` : `${d.inDays} 天後檢查：${d.project}「${d.checkpoint}」`);
    if (comeBack.length) lines.push('停車場該回來看的：' + comeBack.join('、'));
    if (o.ideas.length) lines.push(`記著 ${o.ideas.length} 個靈感，都排好了，今天先不用管。`);
    const brief = { date: t, yesterday, suggestion: sp ? { project: sp.name, step: o.suggestion!.step?.text ?? null, reason: o.suggestion!.reason } : null, due, comeBack, text: lines.join('\n') };
    this.store.setKv('brief:' + t, JSON.stringify(brief));
    return brief;
  }
}
