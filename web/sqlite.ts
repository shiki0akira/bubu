// 讓 src/store/db.ts 在瀏覽器裡照跑：用 sql.js 假裝成 node:sqlite，資料存進 localStorage。
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';

const KEY = 'bubu-db';
let SQL: any;
export async function loadSql() { SQL = await initSqlJs({ locateFile: () => new URL('sql-wasm.wasm', document.baseURI).href }); }

function saved(): Uint8Array | undefined {
  const s = localStorage.getItem(KEY);
  return s ? Uint8Array.from(atob(s), c => c.charCodeAt(0)) : undefined;
}

export class DatabaseSync {
  db: any;
  constructor(_file: string) { this.db = new SQL.Database(saved()); }
  exec(sql: string) { this.db.exec(sql); }
  prepare(sql: string) {
    const rows = (p: any[]) => {
      const st = this.db.prepare(sql), out: any[] = [];
      try { st.bind(p); while (st.step()) out.push(st.getAsObject()); } finally { st.free(); }
      return out;
    };
    return {
      all: (...p: any[]) => rows(p),
      get: (...p: any[]) => rows(p)[0],
      run: (...p: any[]) => { this.db.run(sql, p); return { changes: this.db.getRowsModified() }; },
    };
  }
  close() { this.db.close(); }
  save() {
    const bytes: Uint8Array = this.db.export();
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    try { localStorage.setItem(KEY, btoa(s)); } catch { throw new Error('這個瀏覽器存不下資料，可能是無痕模式或空間滿了'); }
  }
  static clear() { localStorage.removeItem(KEY); }
}
