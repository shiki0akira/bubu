// 所有 API。本機服務和線上試用版（web/）共用，行為才會一樣。
import type { Bubu } from '../service.ts';
import { today } from '../core/dates.ts';
import type { Ask } from '../ai/claude.ts';
import { listDocs, mapSchema, proposeMap, proposeUnstuck, readDocs, sortIdea, suggestPlace } from '../ai/plan.ts';

type Handler = (body: any, params: string[]) => unknown | Promise<unknown>;

export function routes(b: Bubu, ask: Ask, sync: () => unknown): Array<[string, RegExp, Handler]> {
  const s = b.store;
  return [
    ['GET', /^\/api\/state$/, () => b.overview()],
    ['GET', /^\/api\/brief$/, () => { const raw = s.getKv('brief:' + today()); return raw ? JSON.parse(raw) : b.brief(); }],
    ['GET', /^\/api\/evidence\/([\w-]+)$/, (_, [pid]) => b.evidence(pid)],
    ['POST', /^\/api\/sync$/, () => sync()],
    ['POST', /^\/api\/brief$/, () => b.brief()],
    ['POST', /^\/api\/pick$/, (x) => { Array.isArray(x.projectIds) ? b.setPicks(x.projectIds.map(String)) : b.pick(req(x.projectId)); return true; }],
    ['POST', /^\/api\/projects$/, (x) => b.addProject({ name: req(x.name), url: x.url, stage: x.stage, sources: x.sources })],
    ['PATCH', /^\/api\/projects\/([\w-]+)$/, (x, [pid]) => { s.updateProject(pid, pick(x, ['name', 'url', 'stage', 'sources', 'role', 'purpose'])); return true; }],
    ['DELETE', /^\/api\/projects\/([\w-]+)$/, (_, [pid]) => { s.deleteProject(pid); return true; }],
    ['POST', /^\/api\/projects\/([\w-]+)\/park$/, (x, [pid]) => { b.park(pid, req(x.review), x.note ?? ''); return true; }],
    ['POST', /^\/api\/projects\/([\w-]+)\/activate$/, (_, [pid]) => ({ ok: b.activate(pid) })],
    ['POST', /^\/api\/projects\/([\w-]+)\/checkpoint$/, (x, [pid]) => b.setCheckpoint(pid, req(x.title), x.due ?? null, x.criteria ?? [])],
    ['POST', /^\/api\/projects\/([\w-]+)\/decide$/, (x, [pid]) => { b.decide(pid, x); return true; }],
    // AI 規劃：只產生提案，使用者按同意（/map）才存
    ['GET', /^\/api\/projects\/([\w-]+)\/docs$/, (_, [pid]) => listDocs(b, pid)],
    ['POST', /^\/api\/projects\/([\w-]+)\/plan$/, async (x, [pid]) => proposeMap(b, ask, pid, {
      docs: [...await readDocs(b, pid, x.files ?? []), ...(x.docs ?? []).map((d: any) => ({ name: String(d.name), text: String(d.text) }))], words: x.words, feedback: x.feedback })],
    ['POST', /^\/api\/projects\/([\w-]+)\/map$/, (x, [pid]) => { b.applyMap(pid, mapSchema.parse(x)); return true; }],
    ['DELETE', /^\/api\/projects\/([\w-]+)\/plan$/, (_, [pid]) => { s.deleteProposal(pid, 'map'); return true; }],
    ['POST', /^\/api\/projects\/([\w-]+)\/unstuck$/, (x, [pid]) => proposeUnstuck(b, ask, pid, { reason: req(x.reason), words: x.words })],
    ['POST', /^\/api\/projects\/([\w-]+)\/first-step$/, (x, [pid]) => { s.addStepFirst(pid, req(x.text), x.note ?? '', x.ai ? 'ai' : 'manual'); b.pick(pid); return true; }],
    ['PATCH', /^\/api\/checkpoints\/([\w-]+)$/, (x, [cid]) => { s.updateCheckpoint(cid, pick(x, ['criteria', 'due'])); return true; }],
    ['POST', /^\/api\/steps$/, (x) => s.upsertStep({ projectId: req(x.projectId), text: req(x.text), source: 'manual' })],
    ['POST', /^\/api\/steps\/([\w-]+)\/done$/, (_, [sid]) => s.completeStep(sid)],
    ['POST', /^\/api\/steps\/([\w-]+)\/undo$/, (_, [sid]) => { s.uncompleteStep(sid); return true; }],
    ['POST', /^\/api\/steps\/([\w-]+)\/first$/, (_, [sid]) => { s.moveStepFirst(sid); return true; }],
    ['DELETE', /^\/api\/steps\/([\w-]+)$/, (_, [sid]) => { s.deleteStep(sid); return true; }],
    ['POST', /^\/api\/progress$/, (x) => s.addProgress({ projectId: req(x.projectId), date: today(), text: req(x.text), source: 'manual' })],
    ['POST', /^\/api\/progress\/([\w-]+)\/confirm$/, (_, [id]) => { s.confirmProgress(id); return true; }],
    ['DELETE', /^\/api\/progress\/([\w-]+)$/, (_, [id]) => { s.deleteProgress(id); return true; }],
    ['POST', /^\/api\/ideas$/, (x) => b.addIdea(req(x.text), x.projectId || null)],
    ['POST', /^\/api\/ideas\/([\w-]+)\/sort$/, async (_, [iid]) => ({ projectId: await sortIdea(b, ask, iid) })],
    ['PATCH', /^\/api\/ideas\/([\w-]+)$/, (x, [iid]) => { s.moveIdea(iid, x.projectId || null); return true; }],
    ['POST', /^\/api\/projects\/([\w-]+)\/first$/, (_, [pid]) => { b.queueFirst(pid); return true; }],
    ['POST', /^\/api\/ideas\/([\w-]+)\/to-step$/, (x, [iid]) => { b.ideaToStep(iid, x?.after); return true; }],
    // 只給建議，要排哪裡由使用者按
    ['POST', /^\/api\/ideas\/([\w-]+)\/place$/, (_, [iid]) => suggestPlace(b, ask, iid)],
    ['POST', /^\/api\/ideas\/([\w-]+)\/to-project$/, (x, [iid]) => b.tryIdea(iid, { name: x?.name ? String(x.name).trim() : undefined, swap: x?.swap ? String(x.swap) : undefined })],
    ['DELETE', /^\/api\/ideas\/([\w-]+)$/, (_, [iid]) => { s.deleteIdea(iid); return true; }],
  ];
}

function req(v: unknown): any { if (v === undefined || v === null || v === '') throw new Error('少了必要的欄位'); return v; }
function pick(o: any, keys: string[]) { const r: any = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; }
