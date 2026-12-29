// 叫使用者電腦上的 Claude Code 做一次規劃。不用 API 金鑰，用的是使用者自己的 Claude 帳號。
// 關掉所有工具：文件裡就算藏了指令，Claude 也只能回文字，碰不到檔案和網路。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import type { Config } from '../store/paths.ts';

export class AiError extends Error {}
export type Ask = (system: string, prompt: string, schema: object) => Promise<unknown>;

/** 從 Claude Code 對話裡啟動服務時，不要把那個對話的設定帶給新的 Claude。 */
function cleanEnv(): NodeJS.ProcessEnv {
  if (!process.env.CLAUDECODE) return process.env;
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k)));
}

export function parseResult(stdout: string): unknown {
  let r: any;
  try { r = JSON.parse(stdout); } catch { throw new AiError('Claude 沒有回傳可以讀的結果，再試一次看看。'); }
  if (r.is_error) {
    if (/not logged in|\/login|authentication/i.test(String(r.result))) throw new AiError('Claude 還沒登入。在終端機執行 claude auth login，登入後再按一次。');
    throw new AiError('Claude 回報：' + String(r.result ?? '沒有說明').slice(0, 200));
  }
  if (!r.structured_output) throw new AiError('Claude 沒有照格式回答，再試一次看看。');
  return r.structured_output;
}

export function askClaude(cfg: Config, timeoutMs = 240_000): Ask {
  return (system, prompt, schema) => new Promise((resolve, reject) => {
    const child = spawn(cfg.ai.command, ['-p', '--model', cfg.ai.model, '--effort', 'low', '--output-format', 'json', '--json-schema', JSON.stringify(schema),
      '--system-prompt', system, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'],
    { cwd: tmpdir(), env: cleanEnv(), windowsHide: true, timeout: timeoutMs });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', d => { out += d; });
    child.stderr.resume();
    child.on('error', (e: NodeJS.ErrnoException) => reject(new AiError(e.code === 'ENOENT' ? '找不到 Claude Code。先安裝，或在 config.json 的 ai.command 填它的位置。' : e.message)));
    child.on('close', (_code, signal) => {
      if (signal) return reject(new AiError('Claude 想太久了，先停下來。文件短一點再試一次。'));
      try { resolve(parseResult(out)); } catch (e) { reject(e); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });
}
