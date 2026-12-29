// MCP server：讓 Claude 讀寫步步的資料。AI 用的是使用者自己的 Claude。
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { Store } from '../store/db.ts';
import { Bubu } from '../service.ts';
import { loadConfig } from '../store/paths.ts';
import { syncAll } from '../connectors/sync.ts';
import { today } from '../core/dates.ts';
import { facts, MAP_RULES, mapSchema, mapShape } from '../ai/plan.ts';

const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });

function findProject(b: Bubu, name: string) {
  const ps = b.store.projects();
  const p = ps.find(x => x.id === name) ?? ps.find(x => x.name === name) ?? ps.find(x => x.name.toLowerCase().includes(name.toLowerCase()));
  if (!p) throw new Error(`找不到專案「${name}」。現有：${ps.map(x => x.name).join('、')}`);
  return p;
}

export async function startMcp() {
  const b = new Bubu(new Store());
  const cfg = loadConfig();
  const server = new McpServer({ name: 'bubu', version: '0.1.0' });

  server.tool('bubu_overview', '所有專案的地圖：在第幾關、檢查點、最近 7 天推進、今天建議的一小步。先呼叫這個再做別的。', {}, async () => {
    const o = b.overview();
    return ok({
      today: o.today,
      suggestion: o.suggestion,
      projects: o.projects.map(p => ({ id: p.id, name: p.name, role: p.role, stage: p.stageName, checkpoint: p.checkpoint && { title: p.checkpoint.title, due: p.checkpoint.due, criteria: p.checkpoint.criteria }, activeDays7: p.activeDays, nextStep: p.nextStep?.text ?? null, recent: p.recent.slice(0, 8).map(x => `${x.date} ${x.text}（${x.source}）`), review: p.review })),
      ideas: o.ideas.map(i => ({ text: i.text, project: o.projects.find(p => p.id === i.projectId)?.name ?? null, created: i.created })),
      unconfirmed: o.unconfirmed.length,
    });
  });

  server.tool('bubu_brief', '產生今天的早上簡報（規則版的事實）。你可以把它改寫成溫和、簡短的中文，不要用分數或催促的語氣。', {}, async () => ok(b.brief()));

  server.tool('bubu_sync', '從 Notion、Git、GA 重新抓資料。', {}, async () => ok(await syncAll(b.store, cfg)));

  server.tool('bubu_log_progress', '記下一筆推進（例如這次對話裡完成的事）。AI 自己判斷的，confirmed 設 false，讓使用者確認。', {
    project: z.string().describe('專案名稱或 id'),
    text: z.string().describe('做了什麼，一句話，使用者看得懂的白話'),
    confirmed: z.boolean().default(false),
  }, async ({ project, text, confirmed }) => {
    const p = findProject(b, project);
    b.store.addProgress({ projectId: p.id, date: today(), text, source: 'claude', confirmed });
    return ok(`已記到「${p.name}」：${text}${confirmed ? '' : '（待使用者確認）'}`);
  });

  server.tool('bubu_park_idea', '把突然冒出來的點子停進停車場，不馬上做。能判斷屬於哪個專案就填，否則留空當新點子。', {
    text: z.string(), project: z.string().optional(),
  }, async ({ text, project }) => {
    const p = project ? findProject(b, project) : null;
    const i = b.addIdea(text, p?.id ?? null);
    const at = i.projectId && b.store.project(i.projectId);
    return ok(`已停進停車場${at ? `（${at.name}）` : '（新點子）'}：${text}`);
  });

  server.tool('bubu_add_step', '幫專案加一個下一步（15～30 分鐘做得完的大小）。', {
    project: z.string(), text: z.string(),
  }, async ({ project, text }) => {
    const p = findProject(b, project);
    b.store.upsertStep({ projectId: p.id, text, source: 'manual' });
    return ok(`已加到「${p.name}」的下一步：${text}`);
  });

  server.tool('bubu_plan_context', '規劃某個專案的地圖之前先呼叫：拿到初衷、進度、現在的地圖，以及規劃規則。', {
    project: z.string(),
  }, async ({ project }) => { const p = findProject(b, project); return ok(`${MAP_RULES}\n\n${facts(b, p.id)}\n\n上次的規劃文件：\n${p.planDoc.slice(0, 20_000) || '（沒有）'}`); });

  server.tool('bubu_propose_map', '把規劃好的地圖送進步步當「提案」。使用者要在步步的畫面上看過、修改、按同意才會生效。', {
    project: z.string(), ...mapShape,
  }, async ({ project, ...map }) => {
    const p = findProject(b, project);
    const m = mapSchema.parse(map);
    if (!m.milestones.some(x => !x.done)) throw new Error('至少要有一個還沒做到的里程碑');
    b.store.setProposal(p.id, 'map', m);
    return ok(`「${p.name}」的地圖提案已送出，請使用者到 http://localhost:${cfg.port} 看過再同意。`);
  });

  server.tool('bubu_checkpoint_evidence', '整理某個專案檢查點的證據（推進紀錄、GA 數字），給使用者做決定用。你只整理、提建議，不替使用者決定。', {
    project: z.string(),
  }, async ({ project }) => ok(b.evidence(findProject(b, project).id)));

  server.tool('bubu_decide_checkpoint', '使用者明確說出決定後才呼叫：過關（passed）、縮小範圍再試（retry）、停車（parked）。', {
    project: z.string(),
    result: z.enum(['passed', 'retry', 'parked']),
    nextTitle: z.string().optional().describe('過關時：下一個檢查點。地圖上已經有下一個里程碑就不用填'),
    nextDue: z.string().optional().describe('過關時：下一個檢查日 YYYY-MM-DD'),
    due: z.string().optional().describe('再試時：新的檢查日'),
    review: z.string().optional().describe('停車時：回顧日'),
    note: z.string().optional(),
  }, async (x) => {
    const p = findProject(b, x.project);
    if (x.result === 'passed') b.decide(p.id, { result: 'passed', nextTitle: x.nextTitle, nextDue: x.nextDue });
    else if (x.result === 'retry') b.decide(p.id, { result: 'retry', due: x.due ?? today() });
    else b.decide(p.id, { result: 'parked', review: x.review ?? today(), note: x.note });
    return ok(`「${p.name}」已記錄：${x.result}`);
  });

  await server.connect(new StdioServerTransport());
}
