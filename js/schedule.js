// 把一件待办（连同它的步骤）排进某一天的时间线：每一步一个时间块（todoId + stepId），按顺序往后排，避开已有的块。
// 时间块上的勾和步骤是同一个东西：在时间线上勾掉，待办里的那一步也完成。
import { get, update, upsert, remove } from './store.js';
import { uid, todayStr, timeToMin, minToTime } from './util.js';
import { stepsOf, clampMin } from './steps.js';

const busyOn = (s, date) => s.blocks.filter((b) => b.date === date && b.kind !== 'check' && !b.pomo && b.start && b.end).map((b) => [timeToMin(b.start), timeToMin(b.end)]).sort((a, b) => a[0] - b[0]);
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
// 从 cur 开始，第一段放得下 len 分钟的空档
function place(busy, cur, len, end = 23 * 60 + 45) {
  let s = cur;
  for (const [a, b] of busy) { if (b <= s) continue; if (a >= s + len) break; s = Math.max(s, b); }
  return s + len <= end ? s : -1;
}

// 还没排进 date 的那些部分：没做完的步骤；没有步骤就是这件事本身
export function unscheduledParts(t, date = todayStr(), s = get()) {
  const on = s.blocks.filter((b) => b.date === date && b.todoId === t.id);
  const steps = stepsOf(t).filter((x) => !x.done);
  if (steps.length) return steps.filter((x) => !on.some((b) => b.stepId === x.id)).map((x) => ({ title: x.title, stepId: x.id, len: clampMin(x.minutes) }));
  return on.length ? [] : [{ title: t.title, stepId: '', len: clampMin(t.focusLen || 60) }];
}
export const isScheduled = (t, date = todayStr(), s = get()) => unscheduledParts(t, date, s).length === 0;

// exact：时间是你自己写的——第一段从那个时间开始排（撞了就挪到后面的空档），待办的时间不改
// 一天里可以排事情的时间段（设置 → 汤圆 → 排日程），默认 09:00–22:00
export function dayHours(s = get()) {
  const st = s.settings || {}; const ok = (v) => /^\d{2}:\d{2}$/.test(v || '');
  const a = ok(st.dayStart) ? timeToMin(st.dayStart) : 9 * 60; let b = ok(st.dayEnd) ? timeToMin(st.dayEnd) : 22 * 60; if (b <= a + 60) b = Math.min(24 * 60 - 15, a + 60);
  return { a, b, text: `${minToTime(a)}–${minToTime(b)}` };
}
// 这一天还没排进时间线的待办（没做完、日期是这天）
export function unplanned(date = todayStr(), s = get()) { return s.todos.filter((t) => !t.done && t.due === date && unscheduledParts(t, date, s).length); }
// 一键排好这一天：自己写了时间的先按那个时间放；其余的按优先级（紧急的在前）依次放进空档，不超出作息时间。
// 返回排了几段、还有几件没排下，以及一个撤销函数
export function planDay(date = todayStr()) {
  const list = unplanned(date); const { b: end } = dayHours();
  const timed = list.filter((t) => t.time).sort((x, y) => x.time.localeCompare(y.time));
  const rest = list.filter((t) => !t.time).sort((x, y) => (x.priority ?? 2) - (y.priority ?? 2));
  let n = 0, left = 0; const ids = [], before = [];
  for (const [arr, exact] of [[timed, true], [rest, false]]) for (const t0 of arr) {
    const t = get().todos.find((x) => x.id === t0.id); if (!t) continue;
    before.push({ id: t.id, due: t.due || '', time: t.time || '' });
    const r = scheduleTodo(t, date, { exact, end }); n += r.n || 0; if (r.ids) ids.push(...r.ids); if (!r.n || r.left) left += 1;
  }
  return { n, left, total: list.length, undo: () => { ids.forEach((id) => remove('blocks', id)); before.forEach((x) => upsert('todos', x)); } };
}
export function scheduleTodo(t, date = todayStr(), { exact = false, end } = {}) {
  const s = get(); const parts = unscheduledParts(t, date, s); if (!parts.length) return { n: 0 };
  const today = todayStr();
  const earliest = date === today ? Math.max(end ? dayHours(s).a : 0, Math.ceil((nowMin() + 5) / 15) * 15) : dayHours(s).a;
  let cur = t.time && t.due === date ? Math.max(timeToMin(t.time), date === today ? earliest : 0) : earliest;
  const busy = busyOn(s, date); const made = [];
  for (const p of parts) {
    // exact（时间是你写的）：从那个时间开始找，撞了就往后挪到空档——同一时间只放一件事
    const at = place(busy, exact && !made.length && t.time ? timeToMin(t.time) : cur, p.len, exact || !end ? undefined : end); if (at < 0 || at + p.len > 24 * 60) break;
    made.push({ id: uid(), date, start: minToTime(at), end: minToTime(at + p.len), title: p.stepId ? p.title : t.title, kind: 'focus', note: p.stepId ? `「${t.title}」的一步` : '', todoId: t.id, stepId: p.stepId });
    busy.push([at, at + p.len]); busy.sort((a, b) => a[0] - b[0]); cur = at + p.len;
  }
  if (!made.length) return { n: 0, full: true };
  update((d) => {
    made.forEach((b) => d.blocks.push(b));
    const x = d.todos.find((y) => y.id === t.id); if (x) { x.due = date; if (!exact || !x.time) x.time = made[0].start; }
  });
  return { n: made.length, ids: made.map((b) => b.id), first: made[0].start, last: made[made.length - 1].end, left: parts.length - made.length };
}
