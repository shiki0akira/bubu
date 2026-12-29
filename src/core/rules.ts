// 地圖規則：今天的一小步怎麼挑、能不能再開一個專案、檢查點怎麼決定。
// 純邏輯，不碰資料庫，方便測試。

import { MAX_ACTIVE, STAGES, type Checkpoint, type Progress, type Project, type Step } from './types.ts';
import { diffDays, last7 } from './dates.ts';

export interface Snapshot {
  projects: Project[];
  steps: Step[];
  progress: Progress[];
  checkpoints: Checkpoint[];
}

export function activeProjects(projects: Project[]): Project[] {
  return projects
    .filter(p => p.role !== 'parked')
    .sort((a, b) => (a.role === 'main' ? -1 : 0) - (b.role === 'main' ? -1 : 0));
}

export function nextStep(projectId: string, steps: Step[]): Step | undefined {
  return steps.filter(s => s.projectId === projectId && !s.doneDate).sort((a, b) => a.ord - b.ord)[0];
}

/** 最近 7 天有推進的天數（同一天多個 commit 只算一格）。 */
export function activeDays(projectId: string, progress: Progress[], t: string): number {
  const days = new Set(last7(t));
  return new Set(progress.filter(p => p.projectId === projectId && days.has(p.date)).map(p => p.date)).size;
}

export function progressOn(projectId: string, progress: Progress[], date: string): Progress[] {
  return progress.filter(p => p.projectId === projectId && p.date === date);
}

export interface Suggestion { project: Project; step: Step | undefined; reason: string }

/**
 * 今天的一小步：
 * 1. 使用者今天自己選過的專案優先
 * 2. 主線今天還沒推進、而且有下一步或正在走的關 → 主線
 * 3. 否則挑「有下一步、今天還沒推進、最近 7 天最少推進」的維持專案
 */
export function suggest(s: Snapshot, t: string, pickedId?: string | null): Suggestion | null {
  const list = activeProjects(s.projects);
  if (!list.length) return null;
  const picked = pickedId ? list.find(p => p.id === pickedId) : undefined;
  if (picked) return { project: picked, step: nextStep(picked.id, s.steps), reason: '你今天選的' };
  const main = list.find(p => p.role === 'main');
  // 主線還沒拆小步也先推它：畫面會從這一關的標準或 AI 提案帶出第一步
  if (main && !progressOn(main.id, s.progress, t).length && (nextStep(main.id, s.steps) || openCheckpoint(main.id, s.checkpoints))) {
    return { project: main, step: nextStep(main.id, s.steps), reason: '主線今天還沒推進' };
  }
  const withStep = list.filter(p => nextStep(p.id, s.steps));
  const rest = withStep
    .filter(p => !progressOn(p.id, s.progress, t).length)
    .sort((a, b) => activeDays(a.id, s.progress, t) - activeDays(b.id, s.progress, t));
  const p = rest[0] ?? withStep[0] ?? main ?? list[0];
  const days = activeDays(p.id, s.progress, t);
  return { project: p, step: nextStep(p.id, s.steps), reason: days === 0 ? '最近 7 天還沒推進' : `最近 7 天推進了 ${days} 天` };
}

/** 要開一個專案時，地圖上的位子夠不夠。 */
export function canActivate(projects: Project[]): boolean {
  return activeProjects(projects).length < MAX_ACTIVE;
}

export interface Queued { projectId: string; why: string }
/**
 * 排隊的專案誰先開：使用者排到最前的 → 到了回顧日的 → 已經走過關的（有進度的先往前）→ 最早放進來的。
 */
export function queue(s: Snapshot, t: string, pinned: string[] = []): Queued[] {
  const row = (p: Project) => {
    const pin = pinned.indexOf(p.id), passed = s.checkpoints.filter(c => c.projectId === p.id && c.status === 'passed').length;
    const back = !!p.review && p.review <= t;
    return { p, passed, rank: pin >= 0 ? 0 : back ? 1 : passed ? 2 : 3, pin,
      why: pin >= 0 ? '你排到前面的' : back ? '到了你訂的回來看日期' : passed ? `已經走過 ${passed} 關` : '照放進來的順序' };
  };
  return s.projects.filter(p => p.role === 'parked').map(row)
    .sort((a, b) => a.rank - b.rank || a.pin - b.pin || b.passed - a.passed || a.p.created.localeCompare(b.p.created))
    .map(x => ({ projectId: x.p.id, why: x.why }));
}

/** 靈感裡提到哪個專案的名字，就排進那個專案；名字長的先比，避免「Book」搶走「BookSwap」。 */
export function routeIdea(text: string, projects: Project[]): string | null {
  const low = text.toLowerCase();
  return [...projects].sort((a, b) => b.name.length - a.name.length).find(p => p.name.trim().length >= 2 && low.includes(p.name.trim().toLowerCase()))?.id ?? null;
}

export function openCheckpoint(projectId: string, checkpoints: Checkpoint[]): Checkpoint | undefined {
  return checkpoints.find(c => c.projectId === projectId && (c.status === 'open' || c.status === 'retry'));
}

export type DueState = { kind: 'none' } | { kind: 'due' } | { kind: 'later'; days: number };
export function dueState(c: Checkpoint | undefined, t: string): DueState {
  if (!c?.due) return { kind: 'none' };
  const n = diffDays(t, c.due);
  return n <= 0 ? { kind: 'due' } : { kind: 'later', days: n };
}

export function nextStage(stage: number): number {
  return Math.min(STAGES.length - 1, stage + 1);
}
