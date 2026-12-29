// GA4 連接器（選用）：用服務帳戶（唯讀）讀每天的瀏覽數。
// GA 只當檢查點的證據，不當每天的分數。金鑰檔內容不會被印出或存進資料庫。
import { readFile } from 'node:fs/promises';
import { createSign } from 'node:crypto';
import type { Store } from '../store/db.ts';
import type { Ga4Source, Project } from '../core/types.ts';

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

async function accessToken(keyFile: string, fetchImpl: typeof fetch): Promise<string> {
  const key = JSON.parse(await readFile(keyFile, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  if (!res.ok) throw new Error(`GA 授權失敗（${res.status}）`);
  return (await res.json() as any).access_token;
}

export async function syncGa4(store: Store, p: Project, src: Ga4Source, defaultKeyFile: string | undefined, fetchImpl: typeof fetch = fetch) {
  const keyFile = src.keyFile ?? defaultKeyFile;
  if (!keyFile) throw new Error('沒有設定 GA 服務帳戶金鑰檔');
  const token = await accessToken(keyFile, fetchImpl);
  const res = await fetchImpl(`https://analyticsdata.googleapis.com/v1beta/properties/${src.property}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ dateRanges: [{ startDate: '60daysAgo', endDate: 'today' }], dimensions: [{ name: 'date' }], metrics: [{ name: 'screenPageViews' }] }),
  });
  if (!res.ok) throw new Error(`GA 回應 ${res.status}`);
  const data: any = await res.json();
  let n = 0;
  for (const row of data.rows ?? []) {
    const d = row.dimensionValues[0].value as string; // YYYYMMDD
    store.setMetric({ projectId: p.id, date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, key: 'views', value: Number(row.metricValues[0].value) });
    n++;
  }
  return { days: n };
}
