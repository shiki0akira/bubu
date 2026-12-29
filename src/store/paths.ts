import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

/** 資料夾：預設 ~/.bubu，可用 BUBU_HOME 改（測試、開發用）。 */
export function bubuHome(): string {
  const dir = process.env.BUBU_HOME || join(homedir(), '.bubu');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * config.json：只放金鑰和本機設定，不放專案資料。
 * {
 *   "port": 4747,
 *   "briefHour": 8,
 *   "notion": { "my-workspace": "<內部整合金鑰>" },
 *   "ga4": { "keyFile": "C:/path/to/service-account.json" }
 * }
 */
export interface Config {
  port: number;
  briefHour: number;
  notion: Record<string, string>;
  ga4: { keyFile?: string };
  ai: { command: string; model: string };   // 用使用者自己電腦上的 Claude Code
}

export function loadConfig(): Config {
  const file = join(bubuHome(), 'config.json');
  const base: Config = { port: 4747, briefHour: 8, notion: {}, ga4: {}, ai: { command: 'claude', model: 'sonnet' } };
  if (!existsSync(file)) {
    writeFileSync(file, JSON.stringify(base, null, 2));
    return base;
  }
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  return { ...base, ...raw, notion: { ...(raw.notion || {}) }, ga4: { ...(raw.ga4 || {}) }, ai: { ...base.ai, ...(raw.ai || {}) } };
}
