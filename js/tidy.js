// 「整理一下」：找出类似的和冲突的，每一条给一个能一键做掉的办法。全在本地算，不用 AI，所以结果是确定的。
// 四种：① 几条很像的待办 → 合并成一条；② 同一天两个同名时间块 → 留一个；
// ③ 同一天一条待办和一个同名时间块没连上 → 关联成同一件事；④ 两个时间块时间撞了 → 把后一个挪到空档
import { get, update, upsert, remove } from './store.js';
import { todayStr, timeToMin, minToTime, fmtShort } from './util.js';
import { stepsOf } from './steps.js';

const norm = (x) => String(x || '').toLowerCase().replace(/[\s「」"'“”，。,.!！?？:：、\-—_()（）]/g, '');
const alike = (a, b) => { if (!a || !b) return false; if (a === b) return true; const [s, l] = a.length <= b.length ? [a, b] : [b, a]; return s.length >= 3 && l.includes(s) && s.length / l.length >= 0.7; };
const day = (d) => (d === todayStr() ? '今天' : fmtShort(d));
const timed = (b) => b.start && b.end && b.kind !== 'check' && !b.pomo && timeToMin(b.end) > timeToMin(b.start);

export function findIssues(s = get()) {
  const today = todayStr(); const out = [];
  // ① 类似的待办（没做完的）
  const todos = s.todos.filter((t) => !t.done); const seen = new Set();
  for (const t of todos) {
    if (seen.has(t.id)) continue; const k = norm(t.title); if (!k) continue;
    const g = todos.filter((x) => x.id !== t.id && !seen.has(x.id) && alike(k, norm(x.title)));
    if (!g.length) continue; const all = [t, ...g]; all.forEach((x) => seen.add(x.id));
    // 留下信息最多的那条：有步骤 > 有日期 > 有备注
    const score = (x) => stepsOf(x).length * 4 + (x.due ? 2 : 0) + (x.time ? 1 : 0) + (x.note ? 1 : 0);
    const keep = [...all].sort((a, b) => score(b) - score(a))[0];
    out.push({ id: 'T' + all.map((x) => x.id).sort().join(), type: 'todos', title: `${all.length} 条很像的待办`, lines: all.map((x) => `${x.title}${x.due ? ' · ' + day(x.due) : ''}${x.id === keep.id ? '（留这条）' : ''}`), act: '合并成一条', keep: keep.id, drop: all.filter((x) => x.id !== keep.id).map((x) => x.id) });
  }
  const blocks = s.blocks.filter((b) => b.date >= today && timed(b)); const used = new Set();
  // ② 同一天同名的时间块
  for (const b of blocks) {
    if (used.has(b.id)) continue; const k = norm(b.title); if (!k) continue;
    const g = blocks.filter((x) => x.id !== b.id && !used.has(x.id) && x.date === b.date && norm(x.title) === k && (x.stepId || '') === (b.stepId || '') && timeToMin(x.start) < timeToMin(b.end) + 31 && timeToMin(b.start) < timeToMin(x.end) + 31); // 同名但隔得远的（午饭 / 晚饭、两场会）不算重复
    if (!g.length) continue; const all = [b, ...g].sort((x, y) => (x.todoId ? 0 : 1) - (y.todoId ? 0 : 1) || timeToMin(x.start) - timeToMin(y.start)); all.forEach((x) => used.add(x.id));
    out.push({ id: 'B' + all.map((x) => x.id).sort().join(), type: 'blocks', title: `${day(b.date)}有 ${all.length} 个「${b.title}」`, lines: all.map((x, i) => `${x.start}–${x.end}${i === 0 ? '（留这个）' : ''}`), act: '只留一个', drop: all.slice(1).map((x) => x.id) });
  }
  // ③ 待办和同名时间块没连上
  for (const b of blocks) {
    if (used.has(b.id) || b.todoId || b.rid) continue; const k = norm(b.title);
    const t = todos.find((x) => x.due === b.date && alike(k, norm(x.title)) && !s.blocks.some((y) => y.todoId === x.id && y.date === b.date));
    if (t) out.push({ id: 'L' + b.id + t.id, type: 'link', title: `${day(b.date)}「${b.title}」记了两遍`, lines: [`待办：${t.title}${t.time ? ' · ' + t.time : ''}`, `时间块：${b.start}–${b.end}`], act: '算成同一件事', block: b.id, todo: t.id });
  }
  // ④ 时间撞了
  const byDay = {}; for (const b of blocks) if (!used.has(b.id)) (byDay[b.date] = byDay[b.date] || []).push(b);
  for (const [d, list] of Object.entries(byDay)) {
    list.sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
    for (let i = 0; i < list.length - 1; i++) { const a = list[i], b = list[i + 1];
      if (timeToMin(b.start) < timeToMin(a.end)) out.push({ id: 'C' + a.id + b.id, type: 'clash', title: `${day(d)}有两段时间撞了`, lines: [`${a.start}–${a.end} ${a.title}`, `${b.start}–${b.end} ${b.title}`], act: `把「${String(b.title).slice(0, 10)}」挪到空档`, block: b.id, after: a.id }); }
  }
  return out.slice(0, 20);
}

// 给 AI 看的清单（短编号，省字数），和把 AI 分的组变成能一键做掉的条目
export function tidyList(s = get()) {
  const today = todayStr(); const map = {}; const list = [];
  s.todos.filter((t) => !t.done).slice(0, 90).forEach((t, i) => { const k = 't' + (i + 1); map[k] = { todo: t }; list.push({ k, title: t.title, date: t.due || '', time: t.time || '' }); });
  s.blocks.filter((b) => b.date >= today && timed(b)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, 60).forEach((b, i) => { const k = 'b' + (i + 1); map[k] = { block: b }; list.push({ k, title: b.title, date: b.date, time: `${b.start}–${b.end}` }); });
  return { list, map };
}
export function issuesFromGroups(groups, map, have = []) {
  const s = get(); const out = []; const seen = new Set(have.flatMap((it) => [it.keep, ...(it.drop || []), it.block, it.todo].filter(Boolean)));
  for (const g of groups || []) {
    const xs = g.ids.map((k) => map[k]).filter(Boolean); const ts = xs.filter((x) => x.todo).map((x) => x.todo).filter((t) => !seen.has(t.id)), bs = xs.filter((x) => x.block).map((x) => x.block).filter((b) => !seen.has(b.id));
    if (ts.length >= 2) {
      const score = (x) => stepsOf(x).length * 4 + (x.due ? 2 : 0) + (x.time ? 1 : 0) + (x.note ? 1 : 0); const keep = [...ts].sort((a, b) => score(b) - score(a))[0];
      ts.forEach((t) => seen.add(t.id));
      out.push({ id: 'AT' + ts.map((x) => x.id).sort().join(), type: 'todos', ai: true, why: g.why, title: `${ts.length} 条待办像是同一件事`, lines: ts.map((x) => `${x.title}${x.due ? ' · ' + day(x.due) : ''}${x.id === keep.id ? '（留这条）' : ''}`), act: '合并成一条', keep: keep.id, drop: ts.filter((x) => x.id !== keep.id).map((x) => x.id) });
    }
    // 一条待办 + 同一天一个没连上的时间块
    const t = ts[0] || xs.filter((x) => x.todo).map((x) => x.todo)[0];
    for (const b of bs) { if (!t || b.todoId || b.rid || (t.due && t.due !== b.date) || s.blocks.some((y) => y.todoId === t.id && y.date === b.date)) continue; seen.add(b.id);
      out.push({ id: 'AL' + b.id + t.id, type: 'link', ai: true, why: g.why, title: `${day(b.date)}「${b.title}」像是记了两遍`, lines: [`待办：${t.title}${t.time ? ' · ' + t.time : ''}`, `时间块：${b.start}–${b.end} ${b.title}`], act: '算成同一件事', block: b.id, todo: t.id }); break; }
  }
  return out;
}

// 做掉一条，返回 { text, undo }；数据已经变了（东西没了）就返回 null
export function fixIssue(it) {
  const s = get();
  if (it.type === 'todos') {
    const keep = s.todos.find((t) => t.id === it.keep); const drop = it.drop.map((id) => s.todos.find((t) => t.id === id)).filter(Boolean); if (!keep || !drop.length) return null;
    const before = { ...keep }; const moved = s.blocks.filter((b) => it.drop.includes(b.todoId)).map((b) => ({ id: b.id, todoId: b.todoId }));
    // 留下的那条缺什么，就从要删的里补：日期、时间、备注、标签
    const patch = { id: keep.id }; for (const x of drop) { if (!keep.due && !patch.due && x.due) { patch.due = x.due; if (x.time) patch.time = x.time; } if (!keep.note && !patch.note && x.note) patch.note = x.note; }
    const tags = [...new Set([...(keep.tags || []), ...drop.flatMap((x) => x.tags || [])])].slice(0, 6); if (tags.length !== (keep.tags || []).length) patch.tags = tags;
    upsert('todos', patch); moved.forEach((b) => upsert('blocks', { id: b.id, todoId: keep.id })); drop.forEach((x) => remove('todos', x.id));
    return { text: `合并了，留下「${keep.title}」`, undo: () => { drop.forEach((x) => upsert('todos', x)); upsert('todos', before); moved.forEach((b) => upsert('blocks', b)); } };
  }
  if (it.type === 'blocks') {
    const drop = it.drop.map((id) => s.blocks.find((b) => b.id === id)).filter(Boolean); if (!drop.length) return null;
    drop.forEach((b) => remove('blocks', b.id));
    return { text: `删掉了多出来的 ${drop.length} 个`, undo: () => drop.forEach((b) => upsert('blocks', b)) };
  }
  if (it.type === 'link') {
    const b = s.blocks.find((x) => x.id === it.block), t = s.todos.find((x) => x.id === it.todo); if (!b || !t) return null;
    const bt = t.time || ''; upsert('blocks', { id: b.id, todoId: t.id }); const bd = t.due || ''; upsert('todos', { id: t.id, time: b.start, due: b.date });
    return { text: '连上了，日历和待办是同一件事了', undo: () => { upsert('blocks', { id: b.id, todoId: '' }); upsert('todos', { id: t.id, time: bt, due: bd }); } };
  }
  if (it.type === 'clash') {
    const b = s.blocks.find((x) => x.id === it.block); if (!b) return null;
    const len = timeToMin(b.end) - timeToMin(b.start);
    const busy = s.blocks.filter((x) => x.date === b.date && x.id !== b.id && timed(x)).map((x) => [timeToMin(x.start), timeToMin(x.end)]).sort((x, y) => x[0] - y[0]);
    let at = timeToMin(b.start); for (const [x, y] of busy) { if (y <= at) continue; if (x >= at + len) break; at = Math.max(at, y); }
    if (at + len > 24 * 60) return { text: '这天后面没有放得下的空档了', undo: null };
    const was = [b.start, b.end]; const set = (st, en) => update((d) => { const y = d.blocks.find((z) => z.id === b.id); if (y) { y.start = st; y.end = en; y.updated = new Date().toISOString(); } });
    set(minToTime(at), minToTime(at + len));
    return { text: `挪到了 ${minToTime(at)}–${minToTime(at + len)}`, undo: () => set(was[0], was[1]) };
  }
  return null;
}
// 这句话是不是在让汤圆整理 / 查重 / 查冲突
export const wantsTidy = (text) => /^(帮我|请|汤圆)?[，,\s]*(整理|清理|检查|查)(一下|下)?(我的)?(日历|日程|待办|安排|时间线|计划)?[吧呗。.!！]?$/.test(text) || /(重复|类似|相似|一样的|冲突|撞了|撞车|重叠)/.test(text) && /(有没有|看看|看下|查|找|整理|清理|检查|合并|哪些|帮我)/.test(text) && text.length <= 40;
