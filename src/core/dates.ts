export function ymd(d: Date): string {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
export function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(s: string, n: number): string {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
export function diffDays(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
}
export function today(now: Date = new Date()): string {
  return ymd(now);
}
/** 最近 7 天（含今天），由舊到新。用滾動的，週一不會歸零。 */
export function last7(t: string): string[] {
  return [6, 5, 4, 3, 2, 1, 0].map(i => addDays(t, -i));
}
