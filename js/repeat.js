// 重复日程：每周固定几天的时间块（课、组会）。不另存一张「规则表」——每一次都是一个真的时间块，
// 带同一个 rid 和 rep = { days: [0-6，0 是周日], until: 'YYYY-MM-DD' | '', thru: 生成到哪天 }。
// 这样日历、同步、拖动都照常；只改 / 只删某一次也就是改 / 删那一个块。每次打开会把后面 8 周补出来，
// 只往 thru 之后补，所以删掉的某一次不会再长回来。id 由 rid + 日期拼成，两台设备各补一遍也不会重复。
import { get, upsert, remove } from './store.js';
import { uid, todayStr, addDays, parseDate } from './util.js';

const AHEAD = 56;
const cleanDays = (d) => [...new Set((Array.isArray(d) ? d : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
export const repDays = (b) => (b && b.rid && b.rep ? cleanDays(b.rep.days) : []);
const NAMES = ['日', '一', '二', '三', '四', '五', '六'];
export function repText(days) {
  const d = cleanDays(days); if (!d.length) return '';
  if (d.length === 7) return '每天'; if (d.join() === '1,2,3,4,5') return '工作日'; if (d.join() === '0,6') return '周末';
  return '每周' + [...d.filter((x) => x), ...d.filter((x) => !x)].map((x) => NAMES[x]).join('、');
}
const series = (rid, s = get()) => s.blocks.filter((b) => b.rid === rid).sort((a, b) => (a.date < b.date ? -1 : 1));
// 从 from 到 to（含）按 tpl 生成；已经有的那天跳过
function fill(tpl, rid, rep, from, to) {
  const have = new Set(series(rid).map((b) => b.date)); const made = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (have.has(d) || !rep.days.includes(parseDate(d).getDay())) continue;
    const b = { id: `${rid}-${d.replace(/-/g, '')}`, date: d, start: tpl.start, end: tpl.end, title: tpl.title, kind: tpl.kind, note: tpl.note || '', rid, rep };
    upsert('blocks', b); made.push(b);
  }
  return made;
}
const horizon = (rep, base = todayStr()) => { const h = addDays(base > todayStr() ? base : todayStr(), AHEAD); return rep.until && rep.until < h ? rep.until : h; };
// 把一个时间块变成重复的（或者改它的重复方式）：这一次保留，后面的重新生成。返回新生成的块
export function setRepeat(block, days, until = '') {
  days = cleanDays(days);
  if (block.rid) { // 原来就是重复的：后面的各次去掉，前面的留着、到此为止；这一次起算一个新的系列
    const all = series(block.rid);
    all.filter((b) => b.date > block.date).forEach((b) => remove('blocks', b.id));
    all.filter((b) => b.date < block.date).forEach((b) => upsert('blocks', { id: b.id, rep: { ...(b.rep || {}), until: addDays(block.date, -1) } }));
  }
  if (!days.length) { upsert('blocks', { ...block, rid: '', rep: null }); return []; }
  const rid = uid(); const rep = { days, until: until || '', thru: '' }; rep.thru = horizon(rep, block.date);
  upsert('blocks', { ...block, rid, rep });
  return fill(block, rid, rep, addDays(block.date, 1), rep.thru);
}
// 这一次和以后的都改成一样（标题 / 时间 / 类型 / 备注）
export function editFollowing(block) {
  series(block.rid).filter((b) => b.date >= block.date).forEach((b) => upsert('blocks', { id: b.id, title: block.title, start: block.start, end: block.end, kind: block.kind, note: block.note || '' }));
}
// 删掉这一次和以后的：前面的各次留着，系列到此为止。返回撤销函数
export function removeFollowing(block) {
  const all = series(block.rid); const gone = all.filter((b) => b.date >= block.date); const kept = all.filter((b) => b.date < block.date);
  const before = kept.map((b) => ({ id: b.id, rep: b.rep }));
  gone.forEach((b) => remove('blocks', b.id));
  kept.forEach((b) => upsert('blocks', { id: b.id, rep: { ...(b.rep || {}), until: addDays(block.date, -1) } }));
  return () => { gone.forEach((b) => upsert('blocks', b)); before.forEach((x) => upsert('blocks', x)); };
}
// 打开时补齐：每个系列从上次生成到的那天往后，补到 8 周以后
export function extendRepeats() {
  const s = get(); const today = todayStr(); const byRid = {};
  for (const b of s.blocks) if (b.rid && b.rep && Array.isArray(b.rep.days) && b.rep.days.length) (byRid[b.rid] = byRid[b.rid] || []).push(b);
  for (const [rid, list] of Object.entries(byRid)) {
    list.sort((a, b) => (a.date < b.date ? -1 : 1)); const tail = list[list.length - 1]; const rep = { ...tail.rep, days: cleanDays(tail.rep.days) };
    const thru = list.reduce((m, b) => (b.rep && b.rep.thru > m ? b.rep.thru : m), tail.date); const to = horizon(rep);
    if (!rep.days.length || thru >= to) continue;
    const next = { ...rep, thru: to };
    fill(tail, rid, next, addDays(thru > today ? thru : addDays(today, -1), 1), to);
    upsert('blocks', { id: tail.id, rep: next });
  }
}
