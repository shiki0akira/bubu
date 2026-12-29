// 步步的資料模型。所有日期都是 YYYY-MM-DD（使用者本地時間）。

export type Role = 'main' | 'keep' | 'parked';

export interface GitSource { path: string; backlog?: string }
export interface NotionSource {
  workspace: string;          // config.json 裡 notion 金鑰的名字
  database: string;           // 資料庫 id
  titleProp: string;          // 例：任務
  statusProp: string;         // 例：狀態
  doneValues: string[];       // 例：['完成']
  todoValues: string[];       // 例：['未開始', '進行中']（越後面越優先）
  dateProp?: string;          // 例：期間（太遠的未來任務不放進小步驟）
}
export interface Ga4Source { property: string; keyFile?: string }
export interface Sources { git?: GitSource; notion?: NotionSource; ga4?: Ga4Source }

export interface Project {
  id: string;
  name: string;
  url: string;
  color: string;
  role: Role;
  stage: number;              // 0..5，對應 STAGES
  sources: Sources;
  review: string | null;      // 停車時的回顧日
  parkNote: string;
  created: string;
  purpose: string;            // 初衷：為什麼想做（使用者自己的話）
  planDoc: string;            // 上次拿來規劃的文件內容，重新規劃和卡住時會用到
}

export interface Criterion { t: string; ok: boolean }
// 一張地圖 = 這個專案的檢查點照順序排：passed（走過）→ open/retry（現在）→ planned（之後）
export type CheckpointStatus = 'planned' | 'open' | 'passed' | 'retry' | 'parked';
export interface Checkpoint {
  id: string;
  projectId: string;
  title: string;
  due: string | null;
  criteria: Criterion[];
  status: CheckpointStatus;
  decidedAt: string | null;
  ord: number;
  basis: string;              // 依據：文件裡的哪一句，或空字串（AI 推測）
  stage: number | null;       // 大概在哪一帶（STAGES），只當背景
  started: string | null;     // 從哪天開始走這一關
}

export type ProgressSource = 'manual' | 'git' | 'notion' | 'claude' | 'milestone' | 'step';
export interface Progress {
  id: string;
  projectId: string;
  date: string;
  text: string;
  source: ProgressSource;
  sourceRef: string | null;   // 例：commit hash、Notion page id，用來避免重複
  confirmed: boolean;         // 自動抓的先標「待確認」，使用者可以刪掉
  created: number;
}

export type StepSource = 'manual' | 'backlog' | 'notion' | 'idea' | 'ai';
export interface Step {
  id: string;
  projectId: string;
  text: string;
  doneDate: string | null;
  source: StepSource;
  sourceRef: string | null;
  ord: number;
  note: string;               // 怎麼開始：第一個動作
}

export interface Idea {
  id: string;
  text: string;
  projectId: string | null;
  created: string;
}

export interface Metric { projectId: string; date: string; key: string; value: number }

export const STAGES: ReadonlyArray<readonly [string, string]> = [
  ['想清楚', '要做給誰、解決什麼'],
  ['製作', '做出第一個能用的版本'],
  ['上線', '有網址、別人打得開'],
  ['第一批人用', '找到真的會用的人'],
  ['推廣', '讓更多人知道'],
  ['變現與迭代', '賺到錢、照回饋改'],
];

export const MAX_ACTIVE = 3; // 1 主線 + 2 維持
export const TRIAL_DAYS = 7;  // 新點子先試做幾天，再決定要不要往前
export const COOL_DAYS = 3;   // 新網站的靈感放幾天，還想做再開始
export const COLORS = ['#6C5CE7', '#FF8A3D', '#FF6F91', '#22A861', '#2D9CDB', '#B07CFF'];

/** AI 提的地圖。先放在 proposals，使用者同意了才變成真的檢查點。 */
export interface MapMilestone { title: string; criteria: string[]; due: string | null; done: boolean; basis: string; stage: number }
export interface MapStep { text: string; note: string }
export interface MapProposal { summary: string; purpose: string; milestones: MapMilestone[]; steps: MapStep[]; questions: string[] }
export interface UnstuckProposal { reflect: string; question: string; options: Array<MapStep & { why: string }> }
export interface Proposal { id: string; projectId: string; kind: 'map' | 'unstuck'; payload: MapProposal | UnstuckProposal; created: number }
