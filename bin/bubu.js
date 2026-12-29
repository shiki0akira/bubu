#!/usr/bin/env node
// 需要 Node 23.6 以上（直接執行 TypeScript、內建 SQLite）。
process.removeAllListeners('warning');
process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 23 || (major === 23 && minor < 6)) {
  console.error('步步需要 Node.js 23.6 以上，你現在是 ' + process.versions.node);
  process.exit(1);
}
await import('../src/cli.ts');
