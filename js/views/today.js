// 「今天」：左边是这天要做的事，右边是几天的日历。把左边的待办拖到右边某天某个时间，就排进去了。
// 侧栏「今天」打开这里；#/today?d=2026-11-20 直接看那天。
import { html, useState, useMemo, useEffect, useRef } from '../../vendor/preact.js';
import { useStore, upsert, remove, get } from '../store.js';
import { Icon, IconBtn, Btn, Seg, Collapse, Empty, Fab } from '../ui.js';
import { useFlick } from '../touch.js';
import { uid, todayStr, addDays, parseDate, WEEKDAY, sortBy, lsGet, lsSet, timeToMin, pad, PRIORITY, allKinds, kindColor, kindOf } from '../util.js';
import { onDay, isDropped } from '../remind.js';
import { TodoItem, TodoModal, QuickAdd, moveOverdueToday, todoMenu } from './todos.js';
import { Timeline, BlockModal, blockMenuItems } from './planner.js';
import { ctxMenu } from '../ctx.js';
import { askPrompt } from '../confirm.js';
import { dragProps, dropProps } from '../dnd.js';
import { scheduleTodo, unplanned, planDay, missedBlocks, replanMissed } from '../schedule.js';
import { toast } from '../nav.js';

const HOUR_H = 52;
const wd = (d) => WEEKDAY[(parseDate(d).getDay() + 6) % 7];
const dayLabel = (d) => { const t = todayStr(); return d === t ? '今天' : d === addDays(t, 1) ? '明天' : d === addDays(t, -1) ? '昨天' : `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`; };

function Section({ title, n, open, onToggle, act, children }) {
  return html`<div class="td-sec">
    <div class="td-sec-h"><button type="button" class="td-sec-t" onClick=${onToggle}><${Icon} name="right" size=${11} class=${open ? 'rot' : ''} />${title}<span>${n}</span></button>${act}</div>
    <${Collapse} open=${open}>${children}<//>
  </div>`;
}

// 一条可以拖进日历的待办；time：已经排进日历的那一段时间
function Row({ t, onEdit, time, onUnplan, day }) {
  // 写了时间但还没在日历上：一键按那个时间排进去
  const at = !time && !t.done && day && t.time && t.due === day;
  return html`<div class="td-row" key=${t.id} ...${dragProps('todo', { id: t.id })} title="拖到日历里排时间">
    <${TodoItem} t=${t} compact onEdit=${onEdit} />
    ${at && html`<button type="button" class="td-put" title=${`从 ${t.time} 开始找空档放进日历`} onClick=${() => scheduleTodo(t, day, { exact: true })}><${Icon} name="calendar" size=${11} />排进日历</button>`}
    ${time && html`<span class="td-when"><${Icon} name="calendar" size=${10} />${time}${onUnplan && html`<button type="button" title="从日历上拿掉（待办还在）" onClick=${onUnplan}><${Icon} name="x" size=${10} /></button>`}</span>`}
  </div>`;
}

const shiftMonth = (d, k) => { const x = parseDate(d); const t = new Date(x.getFullYear(), x.getMonth() + k, 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-01`; };
// 一整个月：每天一格，格子里是那天的时间块（带时间）和还没做完的待办；点一格 = 左边看那天，双击 = 打开那天的时间线；
// 把左边的待办拖到某一格 = 改到那天
const norm = (x) => String(x || '').replace(/\s+/g, '').toLowerCase();
function MonthGrid({ s, from, day, today, onPick, onOpenDay, onBlock, onTodo, onNewBlock }) {
  const first = from.slice(0, 7) + '-01'; const fd = parseDate(first);
  const start = addDays(first, -((fd.getDay() + 6) % 7));
  const last = new Date(fd.getFullYear(), fd.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil(((fd.getDay() + 6) % 7 + last) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const MAX = 4;
  const items = useMemo(() => { const m = {}; for (const d of cells) m[d] = []; for (const b of s.blocks) { if (b.pomo || !m[b.date]) continue; m[b.date].push({ k: 'b', b, t: b.start || '' }); } for (const t of s.todos) { if (t.done || !t.due) continue; for (const d of cells) if (onDay(t, d) && !m[d].some((x) => x.k === 'b' && (x.b.todoId === t.id || norm(x.b.title) === norm(t.title)))) m[d].push({ k: 't', t, tm: t.time || '99:99' }); } for (const d of cells) m[d].sort((a, b) => (a.k === 'b' ? a.t : a.tm) < (b.k === 'b' ? b.t : b.tm) ? -1 : 1); return m; }, [s.blocks, s.todos, from]);
  // 和「计划 → 月时间线」同一套格子（周一…周日、左上角日期、今天蓝色圆点、彩色时间块条），只多了待办（空心圈）和「左边看哪天」的选中
  const mins = (b) => Math.max(0, timeToMin(b.end) - timeToMin(b.start));
  const lbl = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日 ${wd(d)}`;
  // 格子空白处右键：在这天加东西；条目上右键：改它
  const cellMenu = (e, d) => { onPick(d); const free = s.todos.filter((t) => !t.done && !t.due).slice(0, 8); ctxMenu(e, [
    { label: '加一个时间块', icon: 'plus', onClick: () => onNewBlock(d) },
    { label: '加一件待办', icon: 'checksq', onClick: async () => { const v = await askPrompt('', '', { title: `${lbl(d)}的待办`, placeholder: '要做什么' }); if (v && v.trim()) upsert('todos', { id: uid(), title: v.trim(), done: false, priority: 2, due: d, time: '', tags: [], area: '', note: '', created: todayStr(), steps: [] }); } },
    free.length > 0 && { label: '把没排日期的待办放到这天', icon: 'calendar', sub: free.map((t) => ({ label: t.title, onClick: () => upsert('todos', { id: t.id, due: d }) })) },
    d >= today && unplanned(d, s).length > 0 && { label: '一键排好这天', icon: 'sparkle', onClick: () => { const r = planDay(d); toast(r.n ? `排进了 ${r.n} 段${r.left ? `，还有 ${r.left} 件排不下` : ''}` : '这天剩下的时间排不下了', r.n ? { label: '撤销', onClick: r.undo } : undefined); } },
    'sep',
    { label: '打开这天的时间线', icon: 'clock', onClick: () => onOpenDay(d) },
  ], lbl(d)); };
  const evMenu = (e, x) => { e.stopPropagation(); if (x.k === 'b') ctxMenu(e, blockMenuItems(x.b, { onEdit: onBlock }), `${x.b.start}–${x.b.end || ''} ${x.b.title || ''}`); else ctxMenu(e, todoMenu(x.t, onTodo), x.t.title); };
  // 格子里只放日期和小圆点（时间块是实心的类型色，待办是空心圈）；选中哪天，下面列哪天的安排
  const sel = items[day] ? day : (items[today] ? today : first); const list = items[sel] || [];
  const dur = (b) => { const m = mins(b); return m >= 60 ? `${(m / 60).toFixed(m % 60 ? 1 : 0)} 小时` : `${m} 分钟`; };
  const selTot = list.reduce((n, x) => n + (x.k === 'b' && x.b.end ? mins(x.b) : 0), 0);
  return html`<div class="tq">
    <div class="tq-wk">${WEEKDAY.map((w, i) => html`<span key=${w} class=${i >= 5 ? 'wkend' : ''}>${w.replace('周', '')}</span>`)}</div>
    <div class="tq-grid">${cells.map((d, i) => { const l = items[d] || []; const out = d.slice(0, 7) !== first.slice(0, 7);
      return html`<button type="button" key=${d} class=${'mv-cell tq-cell' + (out ? ' out' : '') + (d === today ? ' today' : '') + (d === sel ? ' sel' : '') + (i % 7 >= 5 ? ' wkend' : '') + (d < today ? ' past' : '')} title=${l.length ? `${lbl(d)} · ${l.length} 项` : lbl(d)} onClick=${() => onPick(d)} onDblClick=${() => onOpenDay(d)} onContextMenu=${(e) => cellMenu(e, d)} ...${dropProps(['todo'], (x) => { const t = get().todos.find((y) => y.id === x.id); if (t) upsert('todos', { id: t.id, due: d, ...(t.dueEnd ? { dueEnd: '' } : {}) }); onPick(d); })}>
        <span class="tq-n">${Number(d.slice(8))}</span>
        <span class="tq-dots">${l.slice(0, l.length > 4 ? 3 : 4).map((x) => x.k === 'b' ? html`<i key=${x.b.id} style=${`--c:${kindColor(x.b.kind || 'focus')}`}></i>` : html`<i key=${x.t.id} class="o"></i>`)}${l.length > 4 && html`<em>+${l.length - 3}</em>`}</span>
      </button>`; })}</div>
    <div class="tq-day">
      <div class="tq-dh"><span>${wd(sel)} · ${Number(sel.slice(5, 7))}月${Number(sel.slice(8))}日${sel === today ? ' · 今天' : ''}</span>${selTot > 0 && html`<small>已排 ${(selTot / 60).toFixed(selTot % 60 ? 1 : 0)} 小时</small>`}<span class="flex1"></span><button type="button" title="加一个时间块" onClick=${() => onNewBlock(sel)}><${Icon} name="plus" size=${14} /></button><button type="button" title="更多" onClick=${(e) => cellMenu(e, sel)}><${Icon} name="dots" size=${14} /></button></div>
      ${list.length ? html`<div class="tq-list">${list.map((x) => { if (x.k === 'b') { const b = x.b; const m = b.end ? mins(b) : 0; const n = Math.max(1, Math.round(m / 15)); const cap = Math.min(n, 24);
          // 时间印记：一根短线 = 15 分钟。今天的：过去的部分淡掉，正在进行的那一段会一点点被「用掉」
          const nd = new Date(), nowM = nd.getHours() * 60 + nd.getMinutes(); const used = sel < today ? cap : sel > today || !b.end ? 0 : Math.max(0, Math.min(cap, Math.floor((nowM - timeToMin(b.start)) / 15))); const live = sel === today && b.end && nowM >= timeToMin(b.start) && nowM < timeToMin(b.end);
          return html`<button type="button" key=${b.id} class=${'tq-row' + (live ? ' live' : '') + (used >= cap && m ? ' spent' : '')} style=${`--c:${kindColor(b.kind || 'focus')}`} onClick=${() => onBlock(b)} onContextMenu=${(e) => evMenu(e, x)}>
            <span class="tq-l"><b>${b.start || ''}</b><small>${m ? (m % 60 ? (m / 60).toFixed(1) : m / 60) + 'h' : '—'}</small></span>
            <span class="tq-b"><b>${b.title || '（未命名）'}</b><span class="tq-im">${m > 0 && html`<span class="tq-ticks" title=${`${dur(b)}，一根线 15 分钟`}>${Array.from({ length: cap }, (_, k) => html`<i key=${k} class=${k < used ? 'u' : ''}></i>`)}${n > cap && html`<em>+</em>`}</span>`}<small>${kindOf(b.kind || 'focus').name}${b.rid ? ' · 重复' : ''}${live ? ' · 进行中' : ''}</small></span></span>
          </button>`; }
        const t = x.t; return html`<button type="button" key=${t.id} class="tq-row todo" onClick=${() => onTodo(t)} onContextMenu=${(e) => evMenu(e, x)}>
            <span class="tq-l"><b>${t.time || '—'}</b><small>待办</small></span>
            <span class="tq-b"><b>${t.title}</b><span class="tq-im"><i class="tq-o"></i><small>${t.time ? '待完成' : '待完成 · 还没排时间'}</small></span></span>
          </button>`; })}</div>`
        : html`<div class="tq-empty">这天还没有安排。<button type="button" onClick=${() => onNewBlock(sel)}>加一个时间块</button></div>`}
    </div>
  </div>`;
}

export default function TodayView({ route } = {}) {
  const s = useStore();
  const today = todayStr();
  const q = route && route.query && /^\d{4}-\d\d-\d\d$/.test(route.query.d || '') ? route.query.d : '';
  const [day, setDay] = useState(q || today); // 左边列表看的是哪天
  const [nPick, setN] = useState(() => { const v = lsGet('td.days', '3'); return v === 'month' ? 'month' : Number(v) || 3; }); // 右边显示几天，或者 'month' 一整个月
  const [from, setFrom] = useState(q || today); // 右边从哪天开始
  const [open, setOpen] = useState(() => { try { return { late: true, todo: true, cal: true, done: false, inbox: false, ...JSON.parse(lsGet('td.open', '{}')) }; } catch { return { late: true, todo: true, cal: true, done: false, inbox: false }; } });
  const tog = (k) => { const v = { ...open, [k]: !open[k] }; setOpen(v); lsSet('td.open', JSON.stringify(v)); };
  const [tEdit, setTEdit] = useState(null);
  const headRef = useRef();
  useFlick(headRef, (dir) => setDay((d) => addDays(d, dir)), []);
  // 从侧栏「+ → 时间块」过来：直接打开新建，开始时间取下一个半点
  useEffect(() => { if (!(route && route.query && route.query.new)) return; const d = new Date(), m = Math.min(23 * 60 + 30, Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 30) * 30); setBlk({ date: today, start: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, kind: '' }); history.replaceState(null, '', '#/today'); }, [route && route.query && route.query.new]);
  const [blk, setBlk] = useState(null); // { block } | { date, start, kind }

  // 左边：这天的待办分成「没排时间 / 已在日历上 / 做完了」，今天再加上「逾期」和「收件箱（没日期）」
  const L = useMemo(() => {
    const on = s.todos.filter((t) => onDay(t, day));
    const planned = new Map(); // todoId → 'HH:MM–HH:MM'
    for (const b of sortBy(s.blocks.filter((b) => b.date === day && b.todoId && b.start && b.end), 'start')) if (!planned.has(b.todoId)) planned.set(b.todoId, `${b.start}–${b.end}`);
    const open_ = sortBy(on.filter((t) => !t.done), 'priority', 'time');
    return {
      todo: open_.filter((t) => !planned.has(t.id)),
      cal: open_.filter((t) => planned.has(t.id)).sort((a, b) => (planned.get(a.id) < planned.get(b.id) ? -1 : 1)),
      done: on.filter((t) => t.done && !isDropped(t)),
      late: day === today ? sortBy(s.todos.filter((t) => !t.done && t.due && (t.dueEnd || t.due) < today), 'due', 'priority') : [],
      inbox: sortBy(s.todos.filter((t) => !t.done && !t.due), 'priority', '-created'),
      planned,
    };
  }, [s.todos, s.blocks, day, today]);
  // 一句话：这天排了多少时间、还剩几件没排
  const sumLine = useMemo(() => {
    const mins = s.blocks.filter((b) => b.date === day && !b.pomo && b.kind !== 'check' && b.start && b.end).reduce((n, b) => n + Math.max(0, timeToMin(b.end) - timeToMin(b.start)), 0);
    const h = mins / 60; const parts = [mins ? `已排 ${h % 1 ? h.toFixed(1) : h} 小时` : '日历上还空着'];
    if (L.todo.length) parts.push(`${L.todo.length} 件还没排`); else if (L.cal.length) parts.push('待办都排好了');
    if (L.done.length) parts.push(`做完 ${L.done.length} 件`);
    return parts.join(' · ');
  }, [s.blocks, day, L]);
  // 时间分配（手机上在时间线下面一张卡）：按时间块的类型加起来
  const alloc = useMemo(() => { const m = {}; let tot = 0; for (const b of s.blocks) { if (b.date !== day || b.pomo || b.kind === 'check' || !b.start || !b.end) continue; const v = Math.max(0, timeToMin(b.end) - timeToMin(b.start)); m[b.kind || ''] = (m[b.kind || ''] || 0) + v; tot += v; } return { tot, list: allKinds().filter((k) => m[k.v]).map((k) => ({ ...k, min: m[k.v] })) }; }, [s.blocks, day]);
  // 手机顶上的一周日期条（周一开始）
  const wk0 = addDays(day, -((parseDate(day).getDay() + 6) % 7)); const week = Array.from({ length: 7 }, (_, i) => addDays(wk0, i));
  const unplan = (t) => { const ids = get().blocks.filter((b) => b.date === day && b.todoId === t.id).map((b) => b.id); ids.forEach((id) => remove('blocks', id)); upsert('todos', { id: t.id, time: '' }); };

  // 右边：n 天，每天一条时间线，共用左边的小时刻度
  // 手机上最多 3 天，再多每列就挤得看不清了
  const [narrow, setNarrow] = useState(() => typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches);
  useEffect(() => { if (typeof matchMedia !== 'function') return; const m = matchMedia('(max-width: 700px)'); const h = () => setNarrow(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, []);
  const isMonth = !narrow && nPick === 'month';
  const n = narrow ? 1 : isMonth ? 1 : nPick; // 手机：照设计稿只看一天，上面用一周的日期条换天
  const days = Array.from({ length: n }, (_, i) => addDays(narrow ? day : from, i));
  const byDay = useMemo(() => { const m = {}; for (const d of days) m[d] = sortBy(s.blocks.filter((b) => b.date === d && !b.pomo), 'start'); return m; }, [s.blocks, from, n, day, narrow]);
  const counts = useMemo(() => { const m = {}; for (const d of [...days, ...(narrow ? Array.from({ length: 7 }, (_, i) => addDays(addDays(day, -((parseDate(day).getDay() + 6) % 7)), i)) : [])]) m[d] = s.todos.filter((t) => !t.done && onDay(t, d)).length; return m; }, [s.todos, from, n]);
  // 每天还没排进日历的待办（日历顶上那一行，可以直接往下拖）
  const loose = useMemo(() => { const m = {}; for (const d of days) { const on = new Set(s.blocks.filter((b) => b.date === d && b.todoId).map((b) => b.todoId)); m[d] = sortBy(s.todos.filter((t) => !t.done && onDay(t, d) && !on.has(t.id)), 'priority', 'time'); } return m; }, [s.todos, s.blocks, from, n, day, narrow]);
  const scRef = useRef();
  useEffect(() => { const el = scRef.current; if (!el) return; const now = new Date(); el.scrollTop = Math.max(0, ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_H - el.clientHeight * 0.3); }, []);
  const setDays = (v) => { setN(v); lsSet('td.days', String(v)); if (v === 'month') setFrom(day); };
  const ym = parseDate(from);

  const goDay = (k) => { if (isMonth) { setFrom(shiftMonth(from, k)); return; } const d = addDays(day, k * (n > 1 ? n : 1)); setDay(d); setFrom(n > 1 ? addDays(from, k * n) : d); };
  const goToday = () => { setDay(today); setFrom(today); };
  return html`<div class="td-page">
  ${!narrow && html`<div class="page-h">
    <div class="desc"><b class="td-ph-day">${wd(day)}，${Number(day.slice(5, 7))}月${Number(day.slice(8))}日</b>${day === today && html`<span class="td-ph-today">今天</span>`}<span class="td-ph-sum">${sumLine}</span></div>
    <div class="acts">
      <${IconBtn} icon="left" title=${isMonth ? '上个月' : n > 1 ? `往前 ${n} 天` : '前一天'} onClick=${() => goDay(-1)} />
      <${Btn} small kind="ghost" disabled=${day === today && (isMonth ? from.slice(0, 7) === today.slice(0, 7) : from === today)} onClick=${goToday}>今天<//>
      <${IconBtn} icon="right" title=${isMonth ? '下个月' : n > 1 ? `往后 ${n} 天` : '后一天'} onClick=${() => goDay(1)} />
      <${Seg} value=${isMonth ? 'month' : n} onChange=${setDays} options=${[{ v: 1, label: '1 天' }, { v: 3, label: '3 天' }, { v: 5, label: '5 天' }, { v: 7, label: '7 天' }, { v: 'month', label: '月' }]} />
      <${Btn} small kind="primary" icon="plus" onClick=${() => setBlk({ date: day, start: '09:00', kind: '' })}>时间块<//>
    </div>
  </div>`}
  <div class="td" style=${`--cols:${n}`}>
    <section class="td-list card" data-unplan="1">
      <div class="td-head" ref=${headRef}>
        ${narrow && html`<div class="tdm-title"><h2>${dayLabel(day)}</h2>${day !== today && html`<button type="button" class="tdm-now" onClick=${() => { setDay(today); setFrom(today); }}>回到今天</button>`}<span>${Number(day.slice(5, 7))}月${Number(day.slice(8))}日 ${wd(day)}</span></div>`}
        ${narrow && html`<div class="tdm-week">
          <button type="button" class="tdm-arr" aria-label="上一周" onClick=${() => setDay(addDays(day, -7))}><${Icon} name="left" size=${15} /></button>
          ${week.map((d) => html`<button type="button" key=${d} class=${'tdm-d' + (d === day ? ' on' : '') + (d === today ? ' today' : '')} aria-current=${d === day ? 'date' : undefined} onClick=${() => setDay(d)}><small>${wd(d).slice(1)}</small><b>${Number(d.slice(8))}</b>${counts[d] > 0 && d !== day && html`<i></i>`}</button>`)}
          <button type="button" class="tdm-arr" aria-label="下一周" onClick=${() => setDay(addDays(day, 7))}><${Icon} name="right" size=${15} /></button>
        </div>`}
        <div class="card-h td-ch"><h3>当天待办</h3><span class="muted small">${L.done.length}/${L.todo.length + L.cal.length + L.done.length}</span></div>
        <div class="td-date">
          <${IconBtn} icon="left" size=${13} title="前一天" onClick=${() => setDay(addDays(day, -1))} />
          <span>${wd(day)}，${Number(day.slice(5, 7))}月${Number(day.slice(8))}日</span>
          <${IconBtn} icon="right" size=${13} title="后一天" onClick=${() => setDay(addDays(day, 1))} />
          ${day !== today && html`<button type="button" class="td-back" onClick=${() => setDay(today)}>回到今天</button>`}
        </div>
      </div>
      <div class="td-sum">${sumLine}</div>
      <${QuickAdd} key=${day} defaults=${{ due: day }} placeholder=${`给${dayLabel(day)}加一件事…（回车）`} />
      <div class="td-scroll">
        ${day === today && missedBlocks(s).length > 0 && html`<div class="tl-sync td-missed"><${Icon} name="clock" size=${13} /><span>${missedBlocks(s).length} 段已经过了点，还没做完</span><button type="button" onClick=${() => { const r = replanMissed(); toast(r.n ? `挪到了后面，${r.first} 开始${r.left ? `；还有 ${r.left} 段今天放不下` : ''}` : '今天后面没有空档了', r.n ? { label: '撤销', onClick: r.undo } : undefined); }}>顺延到后面</button></div>`}
        ${L.late.length > 0 && html`<${Section} title="逾期" n=${L.late.length} open=${open.late} onToggle=${() => tog('late')} act=${html`<button type="button" class="td-act" onClick=${() => moveOverdueToday(L.late)}>全部挪到今天</button>`}>
          ${L.late.map((t) => html`<${Row} key=${t.id} t=${t} onEdit=${setTEdit} />`)}
        <//>`}
        <${Section} title="待办" n=${L.todo.length} open=${open.todo} onToggle=${() => tog('todo')} act=${day >= today && unplanned(day, s).length > 0 && html`<button type="button" class="td-act" title="写了时间的按那个时间放，其余的按优先级放进空档" onClick=${() => { const r = planDay(day); toast(r.n ? `排进了 ${r.n} 段${r.left ? `，还有 ${r.left} 件排不下` : ''}` : '这天剩下的时间排不下了', r.n ? { label: '撤销', onClick: r.undo } : undefined); }}>一键排好</button>`}>
          ${L.todo.length ? L.todo.map((t) => html`<${Row} key=${t.id} t=${t} day=${day} onEdit=${setTEdit} />`) : html`<p class="td-empty">${L.cal.length || L.done.length ? '都排好了 ✓' : '这天还没有待办'}</p>`}
        <//>
        ${L.cal.length > 0 && html`<${Section} title="已在日历上" n=${L.cal.length} open=${open.cal} onToggle=${() => tog('cal')}>
          ${L.cal.map((t) => html`<${Row} key=${t.id} t=${t} onEdit=${setTEdit} time=${L.planned.get(t.id)} onUnplan=${() => unplan(t)} />`)}
        <//>`}
        ${L.done.length > 0 && html`<${Section} title="已完成" n=${L.done.length} open=${open.done} onToggle=${() => tog('done')}>
          ${L.done.map((t) => html`<${Row} key=${t.id} t=${t} onEdit=${setTEdit} />`)}
        <//>`}
        ${L.inbox.length > 0 && html`<${Section} title="收件箱 · 没定日期" n=${L.inbox.length} open=${open.inbox} onToggle=${() => tog('inbox')}>
          ${L.inbox.map((t) => html`<${Row} key=${t.id} t=${t} onEdit=${setTEdit} />`)}
        <//>`}
        
      </div>
    </section>

    <section class="td-cal card">
      <div class="td-cal-h"><h3>${isMonth ? `${ym.getFullYear()}年${ym.getMonth() + 1}月` : '时间线'}</h3>${!isMonth && html`<span class="muted small">${ym.getFullYear()}年${ym.getMonth() + 1}月</span>`}</div>
      ${isMonth ? html`<${MonthGrid} s=${s} from=${from} day=${day} today=${today} onPick=${setDay} onOpenDay=${(d) => { setDays(1); setFrom(d); setDay(d); }} onBlock=${(b) => setBlk({ block: b })} onTodo=${setTEdit} onNewBlock=${(d) => setBlk({ date: d, start: '09:00', kind: '' })} />` : html`<div class="td-cols">
      <div class="td-days">
        <span class="td-gut"></span>
        ${days.map((d) => html`<button type="button" key=${d} class=${'td-day' + (d === today ? ' today' : '') + (d === day ? ' sel' : '')} title="在左边看这天的待办" onClick=${() => setDay(d)}>
          <small>${wd(d)}</small><b>${Number(d.slice(8))}</b>${counts[d] > 0 && html`<i>${counts[d]}</i>`}
        </button>`)}
      </div>
      <div class="td-allday">
        <span class="td-gut">待排</span>
        ${days.map((d) => { const list = loose[d] || []; return html`<div key=${d} class="td-ad">${list.slice(0, 3).map((t) => html`<div class="td-chip" style=${`--pc:${(PRIORITY[t.priority] || PRIORITY[2]).color}`} key=${t.id} ...${dragProps('todo', { id: t.id })} title=${`${t.title}${t.time ? ' · ' + t.time : ''}（拖到下面排时间）`} onClick=${() => setTEdit(t)}>${t.title}</div>`)}${list.length > 3 && html`<button type="button" class="td-more" onClick=${() => setDay(d)}>还有 ${list.length - 3} 件</button>`}</div>`; })}
      </div>
      <div class="td-body" ref=${scRef}>
        <div class="td-grid">
          <div class="td-gut">${Array.from({ length: 24 }, (_, h) => html`<div style=${`height:${HOUR_H}px`}><span>${h ? pad(h) + ':00' : ''}</span></div>`)}</div>
          ${days.map((d) => html`<div key=${d} class=${'td-col' + (d === today ? ' today' : '')}>
            <${Timeline} date=${d} blocks=${byDay[d]} hourH=${HOUR_H} onEdit=${(b) => setBlk({ block: b })} onCreate=${(start, kind) => setBlk({ date: d, start, kind: kind || '' })} />
          </div>`)}
        </div>
      </div>
      </div>`}
    </section>
    ${narrow && html`<section class="tdm-alloc" aria-label="时间分配">
      <b>时间分配</b>
      <div class="tdm-bar">${alloc.list.map((k) => html`<i key=${k.v} style=${`flex:${k.min};background:${k.color}`} title=${`${k.name} ${(k.min / 60).toFixed(1)} 小时`}></i>`)}</div>
      ${alloc.tot ? html`<div class="tdm-leg">${alloc.list.map((k) => html`<span key=${k.v}><i style=${`background:${k.color}`}></i>${k.name}<em>${(k.min / 60).toFixed(1)}h</em></span>`)}</div>` : html`<span class="tdm-none">还没有时间块。</span>`}
    </section>`}
    ${narrow && html`<${Fab} label="时间块" onClick=${() => { const d = new Date(), m = Math.min(23 * 60 + 30, Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 30) * 30); setBlk({ date: day, start: day === today ? `${pad(Math.floor(m / 60))}:${pad(m % 60)}` : '09:00', kind: '' }); }} />`}
    <${TodoModal} open=${!!tEdit} todo=${tEdit} onClose=${() => setTEdit(null)} />
    <${BlockModal} open=${!!blk} block=${blk && blk.block} date=${blk && (blk.date || (blk.block && blk.block.date))} start=${(blk && blk.start) || '09:00'} kind=${(blk && blk.kind) || ''} onClose=${() => setBlk(null)} />
  </div>
  </div>`;
}
