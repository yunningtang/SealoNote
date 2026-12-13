// 探索页里的「规划旅行」：左边是对话和行程，右边是星球。
// 先说一句想怎么玩，汤圆回话、排出按天的行程；之后在对话里改，也可以自己一项项加。
// 一趟行程存在 trips 里（kind: 'plan'），和足迹一起同步；有 AI 走 /api/agent 的 trip 模式，没有就手动排。
import { html, useState, useEffect, useRef } from '../../vendor/preact.js';
import { get, upsert, removeUndo } from '../store.js';
import { Icon, IconBtn, Btn, Modal, Field, DateInput, Select } from '../ui.js';
import { uid, todayStr, addDays, parseDate, pad, monthKey, shiftMonth, WEEKDAY_SUN } from '../util.js';
import { aiEnabled, aiHeaders, recordUsage } from '../ai.js';
import { loginState } from '../sync.js';
import { searchPlace } from '../weather.js';
import { ctxMenu } from '../ctx.js';
import { askPrompt } from '../confirm.js';
import { linkedPage } from './notes.js';
import { go, toast } from '../nav.js';

// ---- 路线：两点间的直线距离、大概怎么走、一天里怎么排最顺 ----
const located = (x) => typeof x.lat === 'number' && typeof x.lng === 'number';
export const kmBetween = (a, b) => { const R = 6371, r = Math.PI / 180, dy = (b.lat - a.lat) * r, dx = (b.lng - a.lng) * r; const h = Math.sin(dy / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dx / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const kmText = (k) => (k < 1 ? `${Math.max(50, Math.round(k * 20) * 50)} 米` : k < 10 ? `${k.toFixed(1)} 公里` : `${Math.round(k)} 公里`);
const durText = (min) => (min < 60 ? `${Math.max(1, Math.round(min))} 分钟` : `${(min / 60).toFixed(min < 600 ? 1 : 0).replace(/\.0$/, '')} 小时`);
// 直线距离估出来的，只是个大概：近的走路，城里坐车，远的城际，再远就飞
export const legOf = (a, b) => {
  const k = kmBetween(a, b); if (k < 0.05) return null;
  if (k <= 1.5) return { k, mode: 'walk', icon: 'user', text: `步行约 ${durText(k * 1.3 / 4.8 * 60)}` };
  if (k <= 40) return { k, mode: 'drive', icon: 'send', text: `车程约 ${durText(k * 1.4 / 28 * 60 + 5)}` };
  if (k <= 500) return { k, mode: 'drive', icon: 'send', text: `车 / 火车约 ${durText(k * 1.25 / 75 * 60)}` };
  return { k, mode: 'fly', icon: 'send', text: `飞行约 ${durText(k / 780 * 60 + 40)}` };
};
const dayKm = (items) => { const pts = items.filter(located); let t = 0; for (let i = 1; i < pts.length; i++) t += kmBetween(pts[i - 1], pts[i]); return t; };
const gmaps = (pts) => `https://www.google.com/maps/dir/${pts.map((x) => x.lat.toFixed(5) + ',' + x.lng.toFixed(5)).join('/')}`;
// 一天里有坐标的那几项重新排顺序：第一项当起点不动，最后一项是住宿的话也不动，中间用最近邻 + 2-opt 找最短的走法。
// 时间按原来的先后重新发给新顺序，没坐标的项留在原位。返回 null 表示没什么可优化的。
export function optimizeDay(items) {
  const idx = items.map((x, i) => (located(x) ? i : -1)).filter((i) => i >= 0); if (idx.length < 4) return null;
  const pts = idx.map((i) => items[i]); const n = pts.length; const fixEnd = pts[n - 1].kind === 'stay' || pts[n - 1].kind === 'move';
  const len = (o) => { let t = 0; for (let i = 1; i < o.length; i++) t += kmBetween(pts[o[i - 1]], pts[o[i]]); return t; };
  const before = len(pts.map((_, i) => i));
  const mid = []; for (let i = 1; i < (fixEnd ? n - 1 : n); i++) mid.push(i);
  let order = [0]; const left = new Set(mid);
  while (left.size) { const cur = order[order.length - 1]; let best = -1, bd = Infinity; left.forEach((j) => { const d = kmBetween(pts[cur], pts[j]); if (d < bd) { bd = d; best = j; } }); order.push(best); left.delete(best); }
  if (fixEnd) order.push(n - 1);
  const hi = fixEnd ? order.length - 2 : order.length - 1;
  for (let improved = true, guard = 0; improved && guard < 50; guard++) { improved = false;
    for (let i = 1; i < hi; i++) for (let j = i + 1; j <= hi; j++) { const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)]; if (len(cand) < len(order) - 1e-6) { order = cand; improved = true; } } }
  const after = len(order); if (before - after < Math.max(0.3, before * 0.05)) return null;
  const times = pts.map((x) => x.time).filter(Boolean).sort(); const withTime = pts.map((x) => !!x.time);
  const out = [...items]; let ti = 0;
  order.forEach((o, k) => { out[idx[k]] = { ...pts[o], time: withTime[k] ? times[ti++] || null : null }; });
  return { items: out, saved: before - after };
}
const KIND_ICON = { sight: 'pin', food: 'heart', stay: 'home', move: 'send', other: 'star' };
const dayCount = (p) => { if (p.date && p.end && p.end >= p.date) return Math.min(21, Math.round((parseDate(p.end) - parseDate(p.date)) / 864e5) + 1); return Math.max(1, Math.min(21, (p.days || []).length || 3)); };
// 天数跟着日期走：多了的天如果是空的就去掉，不够就补空的
export function daysOf(p) { const n = dayCount(p); const d = (p.days || []).map((x) => ({ items: Array.isArray(x && x.items) ? x.items : [] })); while (d.length < n) d.push({ items: [] }); while (d.length > n && !d[d.length - 1].items.length) d.pop(); return d; }
const md = (s) => { const d = parseDate(s); return `${d.getMonth() + 1}月${d.getDate()}日`; };
const dayLabel = (p, i) => { if (!p.date) return ''; const s = addDays(p.date, i); return `${md(s)} ${WEEKDAY_SUN[parseDate(s).getDay()]}`; };
export const rangeText = (a, b) => (a ? `${md(a)}${b && b !== a ? ' – ' + md(b) : ''}` : '');
const whoN = (w) => ((w && w.a) || 0) + ((w && w.c) || 0) + ((w && w.i) || 0);
export const whoText = (w) => (whoN(w) ? `${whoN(w)} 人` : '');
const whoLong = (w) => [w && w.a ? `${w.a} 个大人` : '', w && w.c ? `${w.c} 个小孩` : '', w && w.i ? `${w.i} 个婴儿` : '', w && w.p ? `${w.p} 只宠物` : ''].filter(Boolean).join('、');
export const planStops = (p) => daysOf(p).flatMap((d, i) => d.items.filter((x) => typeof x.lat === 'number' && typeof x.lng === 'number').map((x) => ({ id: 'stop:' + x.id, lat: x.lat, lng: x.lng, label: x.place || x.title, kind: x.kind === 'stay' ? 'live' : 'wish', day: i })));
const save = (p, patch) => upsert('trips', { id: p.id, ...patch });
export const newPlan = (f = {}) => { const p = { id: uid(), kind: 'plan', place: (f.where || '').trim() || '新的旅行', where: (f.where || '').trim(), region: f.region || '', country: f.country || '', lat: f.lat ?? null, lng: f.lng ?? null, date: f.date || '', end: f.date && f.end && f.end >= f.date ? f.end : '', note: (f.brief || '').trim(), budget: '', photos: [], rating: 0, tags: [], who: f.who || { a: 2, c: 0, i: 0, p: 0 }, days: [], chat: [], ideas: [], bookings: [] }; upsert('trips', p); return p; };

// 问汤圆一次。成功返回 { reply, days, title }；失败抛出带中文说明的 Error
async function askTrip(p, text) {
  const now = new Date(); const days = daysOf(p);
  const hist = (p.chat || []).slice(-8).map((m) => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.role === 'bot' ? JSON.stringify({ reply: m.text }) : m.text }));
  const brief = [p.note, p.budget && `预算：${p.budget}`].filter(Boolean).join('\n');
  const r = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json', ...aiHeaders() }, signal: AbortSignal.timeout(120000), body: JSON.stringify({ mode: 'trip', text, history: hist, context: { today: todayStr(), weekday: WEEKDAY_SUN[now.getDay()], now: `${pad(now.getHours())}:${pad(now.getMinutes())}`, where: p.where || '', start: p.date || '', end: p.end || '', nDays: days.length, who: whoLong(p.who), brief, days: days.map((d, i) => ({ date: p.date ? addDays(p.date, i) : '', items: d.items.map((x) => ({ time: x.time, title: x.title, place: x.place })) })) } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `出错了（${r.status}）`);
  recordUsage(j);
  return { reply: j.reply || '', title: j.title || '', days: (j.days || []).map((d) => ({ items: (d.items || []).map((x) => ({ id: uid(), ...x })) })) };
}

/* ---------- 小弹窗：日期范围、几个人 ---------- */
export function RangeModal({ open, start, end, onClose, onSave }) {
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [ym, setYm] = useState(monthKey());
  useEffect(() => { if (open) { setA(start || ''); setB(end || ''); setYm((start || todayStr()).slice(0, 7)); } }, [open]);
  if (!open) return null;
  const pick = (d) => { if (!a || b || d < a) { setA(d); setB(''); } else setB(d); };
  const month = (key) => {
    const [y, m] = key.split('-').map(Number); const first = new Date(y, m - 1, 1).getDay(); const n = new Date(y, m, 0).getDate();
    const cells = [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => `${key}-${pad(i + 1)}`)];
    return html`<div class="rg-m"><h5>${y} 年 ${m} 月</h5><div class="rg-w">${'日一二三四五六'.split('').map((w) => html`<span>${w}</span>`)}</div>
      <div class="rg-g">${cells.map((d, i) => d ? html`<button type="button" key=${d} class=${(d === a || d === b ? 'edge ' : '') + (a && b && d > a && d < b ? 'in ' : '') + (d === todayStr() ? 'today' : '')} onClick=${() => pick(d)}>${+d.slice(8)}</button>` : html`<i key=${'e' + i}></i>`)}</div></div>`;
  };
  return html`<${Modal} open=${open} onClose=${onClose} wide title="什么时候" foot=${html`<span class="rg-sum">${a ? rangeText(a, b) : ''}</span><span class="flex1"></span><${Btn} kind="ghost" onClick=${() => { setA(''); setB(''); }}>清空<//><${Btn} kind="primary" class="tv-dark" onClick=${() => { onSave(a, b); onClose(); }}>确定<//>`}>
    <div class="rg"><button type="button" class="rg-nav l" title="上个月" onClick=${() => setYm(shiftMonth(ym, -1))}><${Icon} name="left" size=${15} /></button>${month(ym)}${month(shiftMonth(ym, 1))}<button type="button" class="rg-nav r" title="下个月" onClick=${() => setYm(shiftMonth(ym, 1))}><${Icon} name="right" size=${15} /></button></div>
  <//>`;
}
function Stepper({ label, sub, value, min = 0, onChange }) {
  return html`<div class="tp-step"><div><b>${label}</b><small>${sub}</small></div><div class="tp-step-c"><button type="button" disabled=${value <= min} onClick=${() => onChange(value - 1)} aria-label="减少"><${Icon} name="minus" size=${13} /></button><span>${value}</span><button type="button" disabled=${value >= 20} onClick=${() => onChange(value + 1)} aria-label="增加"><${Icon} name="plus" size=${13} /></button></div></div>`;
}
export function WhoModal({ open, who, onClose, onSave }) {
  const [w, setW] = useState({ a: 2, c: 0, i: 0, p: 0 });
  useEffect(() => { if (open) setW({ a: 2, c: 0, i: 0, p: 0, ...(who || {}) }); }, [open]);
  if (!open) return null;
  const set = (k) => (v) => setW((x) => ({ ...x, [k]: v }));
  return html`<${Modal} open=${open} onClose=${onClose} title="几个人" foot=${html`<span class="rg-sum">${whoText(w)}</span><span class="flex1"></span><${Btn} kind="primary" class="tv-dark" onClick=${() => { onSave(w); onClose(); }}>确定<//>`}>
    <div class="tp-who-m"><${Stepper} label="大人" sub="13 岁以上" value=${w.a} min=${1} onChange=${set('a')} /><${Stepper} label="小孩" sub="2–12 岁" value=${w.c} onChange=${set('c')} /><${Stepper} label="婴儿" sub="2 岁以下" value=${w.i} onChange=${set('i')} /><${Stepper} label="宠物" sub="带着一起去" value=${w.p} onChange=${set('p')} /></div>
  <//>`;
}

/* ---------- 新建：先说要求 ---------- */
export function PlanModal({ open, onClose, onCreate, PlaceSearch }) {
  const blank = () => ({ brief: '', where: '', country: '', region: '', lat: null, lng: null, date: '', end: '', who: { a: 2, c: 0, i: 0, p: 0 } });
  const [f, setF] = useState(blank); const [sub, setSub] = useState('');
  useEffect(() => { if (open) { setF(blank()); setSub(''); } }, [open]);
  if (!open) return null;
  const ok = f.where.trim() || f.brief.trim();
  return html`<${Modal} open=${open} onClose=${() => !sub && onClose()} title="这趟旅行要注意什么？" foot=${html`<span class="flex1"></span><${Btn} kind="primary" class="tv-dark" disabled=${!ok} onClick=${() => ok && onCreate(newPlan(f))}>创建行程<//>`}>
    <div class="tp-new">
      <textarea rows="3" maxlength="2000" value=${f.brief} placeholder="比如：带两个小孩，想去暖和的地方，不想太赶" onInput=${(e) => setF((x) => ({ ...x, brief: e.target.value }))}></textarea>
      <div class="tp-rows">
        <label class="tp-row"><b>去哪</b><${PlaceSearch} value=${f.where} hasCoords=${f.lat != null} onInput=${(v) => setF((x) => ({ ...x, where: v, lat: null, lng: null }))} onPick=${(r) => setF((x) => ({ ...x, where: r.name, region: r.region, country: r.country, lat: r.lat, lng: r.lng }))} /></label>
        <button type="button" class="tp-row" onClick=${() => setSub('when')}><b>什么时候</b><span class=${f.date ? '' : 'ph'}>${f.date ? rangeText(f.date, f.end) : '选日期'}</span></button>
        <button type="button" class="tp-row" onClick=${() => setSub('who')}><b>几个人</b><span>${whoText(f.who)}</span></button>
      </div>
    </div>
    <${RangeModal} open=${sub === 'when'} start=${f.date} end=${f.end} onClose=${() => setSub('')} onSave=${(a, b) => setF((x) => ({ ...x, date: a, end: b }))} />
    <${WhoModal} open=${sub === 'who'} who=${f.who} onClose=${() => setSub('')} onSave=${(w) => setF((x) => ({ ...x, who: w }))} />
  <//>`;
}

/* ---------- 输入框（首页和行程里共用） ---------- */
export function Composer({ value, onInput, onSend, busy, disabled, placeholder, big }) {
  return html`<form class=${'tv-form ' + (big ? 'big' : '')} onSubmit=${(e) => { e.preventDefault(); onSend(); }}>
    <textarea rows=${big ? 2 : 1} value=${value} disabled=${disabled || busy} placeholder=${placeholder} onInput=${(e) => onInput(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); onSend(); } }}></textarea>
    <button type="submit" class="tv-send" disabled=${disabled || busy || !value.trim()} title="发送">${busy ? html`<span class="pl-busy"></span>` : html`<${Icon} name="send" size=${15} />`}</button>
  </form>`;
}

const BOOK_KINDS = [{ v: 'flight', label: '机票' }, { v: 'stay', label: '住宿' }, { v: 'train', label: '火车 / 车票' }, { v: 'ticket', label: '门票' }, { v: 'other', label: '其他' }];
function BookingModal({ open, onClose, onSave }) {
  const [f, setF] = useState({}); useEffect(() => { if (open) setF({ kind: 'flight', title: '', date: '', code: '', note: '' }); }, [open]);
  if (!open) return null; const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  return html`<${Modal} open=${open} onClose=${onClose} title="添加预订" foot=${html`<span class="flex1"></span><${Btn} kind="ghost" onClick=${onClose}>取消<//><${Btn} kind="primary" class="tv-dark" disabled=${!(f.title || '').trim()} onClick=${() => { if ((f.title || '').trim()) { onSave({ id: uid(), ...f, title: f.title.trim() }); onClose(); } }}>保存<//>`}>
    <div class="form">
      <div class="grid2"><${Field} label="类型"><${Select} value=${f.kind} options=${BOOK_KINDS} onChange=${(v) => set('kind', v)} /><//><${Field} label="日期"><${DateInput} value=${f.date} onChange=${(v) => set('date', v)} /><//></div>
      <${Field} label="名称"><input type="text" value=${f.title} placeholder="多伦多 → 河内 / 某某酒店" onInput=${(e) => set('title', e.target.value)} /><//>
      <${Field} label="确认号"><input type="text" value=${f.code} onInput=${(e) => set('code', e.target.value)} /><//>
      <${Field} label="备注"><textarea rows="2" value=${f.note} onInput=${(e) => set('note', e.target.value)}></textarea><//>
    </div>
  <//>`;
}

/* ---------- 一趟行程 ---------- */
const TABS = [['plan', '行程'], ['ideas', '想法'], ['book', '预订'], ['cal', '日历'], ['chat', '对话'], ['media', '照片']];
export function PlanView({ plan: p, autoAsk, onAsked, onBack, selStop, onSelStop, dayFocus, onDayFocus }) {
  const [tab, setTab] = useState(autoAsk ? 'chat' : (p.days || []).some((d) => d.items && d.items.length) ? 'plan' : (p.chat || []).length ? 'chat' : 'plan');
  const [txt, setTxt] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [undo, setUndo] = useState(null); // 汤圆上一次改之前的行程
  const [adding, setAdding] = useState(-1); const [addTxt, setAddTxt] = useState('');
  const [shut, setShut] = useState({}); const [pop, setPop] = useState(''); const [idea, setIdea] = useState('');
  const chatEnd = useRef();
  const ai = aiEnabled(loginState());
  const days = daysOf(p); const chat = p.chat || []; const ideas = p.ideas || []; const books = p.bookings || []; const photos = Array.isArray(p.photos) ? p.photos : [];
  const empty = !days.some((d) => d.items.length);
  const setDays = (next) => save(p, { days: next });

  const send = async (text) => {
    const t = (text || '').trim(); if (!t || busy) return;
    setErr(''); setTxt(''); setBusy(true);
    const mine = [...chat, { role: 'user', text: t, at: Date.now() }]; save(p, { chat: mine });
    try {
      const cur = get().trips.find((x) => x.id === p.id) || p;
      const r = await askTrip({ ...cur, chat }, t);
      const patch = { chat: [...mine, { role: 'bot', text: r.reply || (r.days.length ? '排好了。' : ''), at: Date.now(), changed: r.days.length > 0 }].slice(-40) };
      if (r.days.length) { setUndo(daysOf(cur)); patch.days = r.days; const first = r.days.flatMap((d) => d.items).find((x) => x.lat != null); if (first && cur.lat == null) { patch.lat = first.lat; patch.lng = first.lng; } }
      if (r.title && (!cur.place || cur.place === '新的旅行' || cur.place === cur.where)) patch.place = r.title;
      save(p, patch);
      if (r.days.length) setTab('plan');
    } catch (e) { setErr(e && e.name === 'TimeoutError' ? '汤圆想得太久了，再发一次试试' : (e && e.message) || '出错了'); }
    setBusy(false);
  };
  // 刚建好：把第一句话发出去
  useEffect(() => { if (!autoAsk) return; onAsked && onAsked(); if (ai) send(p.note || `帮我排一下${p.where || '这趟旅行'}的行程`); }, [autoAsk]);
  useEffect(() => { if (tab === 'chat' && chatEnd.current) chatEnd.current.scrollIntoView({ block: 'nearest' }); }, [tab, chat.length, busy]);

  const addItem = async (di, raw0) => {
    const raw = (raw0 == null ? addTxt : raw0).trim(); setAddTxt(''); setAdding(-1); if (!raw) return;
    const m = raw.match(/^(\d{1,2})[:：](\d{2})\s+(.+)$/); const title = m ? m[3] : raw; const time = m && +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : null;
    const it = { id: uid(), time, title, place: '', lat: null, lng: null, note: '', kind: 'other' };
    const cur0 = get().trips.find((x) => x.id === p.id) || p;
    save(p, { days: daysOf(cur0).map((d, i) => (i === di ? { items: [...d.items, it].sort((a, b) => (a.time || '99') < (b.time || '99') ? -1 : 1) } : d)) });
    // 顺手找一下这个地方在哪，找到了就能在星球上看到
    try { const r = await searchPlace(title); if (r.length) { const cur = get().trips.find((x) => x.id === p.id); if (cur) save(p, { days: daysOf(cur).map((d) => ({ items: d.items.map((x) => (x.id === it.id ? { ...x, place: r[0].name, lat: r[0].lat, lng: r[0].lng } : x)) })) }); } } catch {}
  };
  const patchItem = (id, patch) => setDays(days.map((d) => ({ items: d.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) })));
  const delItem = (id) => setDays(days.map((d) => ({ items: d.items.filter((x) => x.id !== id) })));
  const moveItem = (id, dir) => setDays(days.map((d) => { const i = d.items.findIndex((x) => x.id === id), j = i + dir; if (i < 0 || j < 0 || j >= d.items.length) return d; const it = [...d.items]; const a = it[i], b = it[j]; it[i] = { ...b, time: a.time }; it[j] = { ...a, time: b.time }; return { items: it }; }));
  const moveToDay = (id, to) => { const x = days.flatMap((d) => d.items).find((y) => y.id === id); if (!x) return; setDays(days.map((d, i) => { const rest = d.items.filter((y) => y.id !== id); return { items: i === to ? [...rest, x].sort((a, b) => (a.time || '99') < (b.time || '99') ? -1 : 1) : rest }; })); };
  const optimize = (which) => {
    const prev = days; let saved = 0;
    const next = days.map((d, i) => { if (which != null && which !== i) return d; const r = optimizeDay(d.items); if (!r) return d; saved += r.saved; return { items: r.items }; });
    if (!saved) { toast(which == null ? '现在的顺序已经挺顺了' : '这一天的顺序已经挺顺了'); return; }
    setDays(next); toast(`重新排了顺序，少走约 ${kmText(saved)}`, { label: '撤销', onClick: () => setDays(prev) });
  };
  const dayMenu = (e, i) => { e.stopPropagation(); const pts = days[i].items.filter(located); ctxMenu(e, [
    { label: dayFocus === i ? '地图上看全部' : '地图上只看这一天', icon: 'pin', onClick: () => onDayFocus && onDayFocus(dayFocus === i ? null : i) },
    { label: '把这一天排顺一点', icon: 'refresh', onClick: () => optimize(i) },
    pts.length > 1 && { label: '在 Google 地图里看路线', icon: 'globe', onClick: () => window.open(gmaps(pts), '_blank', 'noopener') },
  ].filter(Boolean)); };
  const totalKm = days.reduce((t, d) => t + dayKm(d.items), 0);
  const itemMenu = (e, x) => ctxMenu(e, [
    { label: '上移', icon: 'up', onClick: () => moveItem(x.id, -1) }, { label: '下移', icon: 'down', onClick: () => moveItem(x.id, 1) },
    ...(days.length > 1 ? [{ label: '挪到另一天', icon: 'calendar', onClick: (ev) => setTimeout(() => ctxMenu(e, days.map((_, i) => ({ label: `第 ${i + 1} 天`, icon: 'calendar', onClick: () => moveToDay(x.id, i) }))), 0) }] : []), 'sep',
    { label: '改名字', icon: 'edit', onClick: async () => { const v = await askPrompt('', x.title, { title: '改名字' }); if (v && v.trim()) patchItem(x.id, { title: v.trim() }); } },
    { label: '改时间', icon: 'clock', onClick: async () => { const v = await askPrompt('', x.time || '', { title: '改时间', placeholder: '09:30，留空就是不定时间' }); if (v == null) return; const m = v.trim().match(/^(\d{1,2})[:：](\d{2})$/); patchItem(x.id, { time: m && +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : null }); } },
    'sep', { label: '删除', icon: 'trash', danger: true, onClick: () => delItem(x.id) },
  ]);
  const toNote = () => {
    const body = `${[p.where, rangeText(p.date, p.end), whoLong(p.who), p.budget && '预算 ' + p.budget].filter(Boolean).join(' · ')}\n\n${p.note ? p.note + '\n\n' : ''}${days.map((d, i) => `## 第 ${i + 1} 天${dayLabel(p, i) ? ' · ' + dayLabel(p, i) : ''}\n\n${d.items.map((x) => `- ${x.time ? x.time + ' ' : ''}${x.title}${x.note ? '（' + x.note + '）' : ''}`).join('\n') || '- '}\n`).join('\n')}${books.length ? `\n## 预订\n\n${books.map((b) => `- ${b.title}${b.date ? ' · ' + b.date : ''}${b.code ? ' · ' + b.code : ''}`).join('\n')}\n` : ''}`;
    const n = linkedPage('trip:' + p.id, { title: p.place, nb: '旅行', color: '#c7873a', tags: ['旅行'], body }); go('notes/' + n.id);
  };
  const editText = async (key, title, placeholder) => { const v = await askPrompt('', p[key] || '', { title, placeholder }); if (v != null) save(p, { [key]: v.trim() }); };
  const lastBot = [...chat].reverse().find((m) => m.role === 'bot');
  const composer = html`<${Composer} value=${txt} onInput=${setTxt} onSend=${() => send(txt)} busy=${busy} disabled=${!ai} placeholder=${ai ? (empty ? '想怎么玩？比如：先河内再去上海，节奏慢一点' : '让汤圆改：第三天轻松一点') : '登录并配置 AI 后可以问汤圆'} />`;

  // 日历：把出发到返回这段日子画出来
  const calendar = () => {
    if (!p.date) return html`<div class="tv-empty"><${Icon} name="calendar" size=${26} /><b>先选日期</b><${Btn} class="tv-dark" kind="primary" onClick=${() => setPop('when')}>选日期<//></div>`;
    const last = addDays(p.date, days.length - 1); const months = []; for (let k = p.date.slice(0, 7); k <= last.slice(0, 7) && months.length < 4; k = shiftMonth(k, 1)) months.push(k);
    return months.map((key) => { const [y, m] = key.split('-').map(Number); const first = new Date(y, m - 1, 1).getDay(); const n = new Date(y, m, 0).getDate();
      const cells = [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => `${key}-${pad(i + 1)}`)];
      return html`<div class="tv-cal" key=${key}><h5>${y} 年 ${m} 月</h5><div class="rg-w">${'日一二三四五六'.split('').map((w) => html`<span>${w}</span>`)}</div>
        <div class="tv-cal-g">${cells.map((d, i) => { if (!d) return html`<i key=${'e' + i}></i>`; const di = d >= p.date && d <= last ? Math.round((parseDate(d) - parseDate(p.date)) / 864e5) : -1; const its = di >= 0 ? days[di].items : [];
          return html`<button type="button" key=${d} class=${di >= 0 ? 'on' : ''} disabled=${di < 0} onClick=${() => { setShut((s) => ({ ...s, [di]: false })); setTab('plan'); }}><em>${+d.slice(8)}</em>${its.slice(0, 2).map((x) => html`<span>${x.title}</span>`)}${its.length > 2 && html`<span class="more">+${its.length - 2}</span>`}</button>`; })}</div></div>`; });
  };

  return html`<div class="tv">
    <div class="tv-bar"><${IconBtn} icon="left" title="返回" onClick=${onBack} /><span class="flex1"></span><${Btn} small icon="note" onClick=${toNote}>存成笔记<//><${IconBtn} icon="trash" title="删除行程" onClick=${() => { removeUndo('trips', p.id, p.place); onBack(); }} /></div>
    <input class="tv-title" value=${p.place} aria-label="行程名字" onChange=${(e) => save(p, { place: e.target.value.trim() || p.place })} />
    <div class="tv-chips">
      <button type="button" class=${p.where ? 'set' : ''} onClick=${() => editText('where', '去哪', '越南、中国')}>${p.where || '去哪'}</button>
      <button type="button" class=${p.date ? 'set' : ''} onClick=${() => setPop('when')}>${p.date ? rangeText(p.date, p.end) : '什么时候'}</button>
      <button type="button" class=${whoN(p.who) ? 'set' : ''} onClick=${() => setPop('who')}>${whoText(p.who) || '几个人'}</button>
      <button type="button" class=${p.budget ? 'set' : ''} onClick=${() => editText('budget', '预算', '比如：两个人 2 万人民币')}>${p.budget || '预算'}</button>
      <button type="button" class=${p.note ? 'set' : ''} title=${p.note || ''} onClick=${() => editText('note', '偏好', '比如：不想太赶，喜欢吃，少走路')}>偏好</button>
    </div>
    <div class="tv-tabs" role="tablist">${TABS.map(([v, n]) => html`<button type="button" role="tab" aria-selected=${String(tab === v)} class=${tab === v ? 'on' : ''} onClick=${() => setTab(v)}>${n}</button>`)}</div>

    <div class="tv-body">
      ${tab === 'plan' && html`
        <h3 class="tv-sec">行程<small>${days.length} 天${totalKm >= 1 ? ` · 全程约 ${kmText(totalKm)}` : ''}</small>${days.some((d) => d.items.filter(located).length >= 4) && html`<span class="flex1"></span><button type="button" class="tv-opt" title="每天里的地点重新排顺序，少走回头路；每天的第一项和住宿不动" onClick=${() => optimize(null)}><${Icon} name="refresh" size=${13} />优化路线</button>`}</h3>
        ${empty && !busy && html`<div class="tv-start"><b>开始安排行程</b><p>${ai ? '在下面告诉汤圆想怎么玩，或者自己一项项加。' : '在每一天下面点「添加」，把想去的地方放进去。'}</p></div>`}
        ${busy && empty && html`<div class="tp-wait"><span class="pl-busy"></span>汤圆在排行程…</div>`}
        ${days.map((d, i) => html`<section class=${'tv-day ' + (shut[i] ? 'shut' : '')} key=${i}>
          <button type="button" class="tv-day-h" aria-expanded=${String(!shut[i])} onClick=${() => setShut((s) => ({ ...s, [i]: !s[i] }))}><${Icon} name="down" size=${15} /><b>第 ${i + 1} 天</b>${dayLabel(p, i) && html`<small>${dayLabel(p, i)}</small>`}${shut[i] && d.items.length > 0 && html`<small>${d.items.length} 项</small>`}<span class="flex1"></span>${dayKm(d.items) >= 1 && html`<small class="km">${kmText(dayKm(d.items))}</small>`}<span class=${'tv-day-m ' + (dayFocus === i ? 'on' : '')} role="button" tabindex="0" title="这一天" onClick=${(e) => dayMenu(e, i)}><${Icon} name=${dayFocus === i ? 'pin' : 'dots'} size=${14} /></span></button>
          ${!shut[i] && html`<div class="tv-day-b">
            ${d.items.map((x, xi) => { const prev = located(x) ? [...d.items.slice(0, xi)].reverse().find(located) : null; const leg = prev && legOf(prev, x); return html`${leg && html`<a class="tp-leg" data-mode=${leg.mode} href=${gmaps([prev, x])} target="_blank" rel="noopener" title="在 Google 地图里看这一段"><i></i>${kmText(leg.k)} · ${leg.text}</a>`}<div class=${'tp-it ' + (selStop === 'stop:' + x.id ? 'on' : '')} key=${x.id} onClick=${() => x.lat != null && onSelStop('stop:' + x.id)} onContextMenu=${(e) => itemMenu(e, x)}>
              <span class="tp-t">${x.time || ''}</span>
              <span class="tp-ic" data-kind=${x.kind}><${Icon} name=${KIND_ICON[x.kind] || 'star'} size=${13} /></span>
              <div class="tp-tx"><b>${x.title}</b>${(x.place || x.note) && html`<small>${[x.place, x.note].filter(Boolean).join(' · ')}</small>`}</div>
              <button type="button" class="tp-x" title="删除" onClick=${(e) => { e.stopPropagation(); delItem(x.id); }}><${Icon} name="x" size=${12} /></button>
            </div>`; })}
            ${adding === i ? html`<input class="tp-add-in" autofocus value=${addTxt} placeholder="09:30 逛老城区（时间可以不写）" onInput=${(e) => setAddTxt(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) addItem(i); else if (e.key === 'Escape') { setAdding(-1); setAddTxt(''); } }} onBlur=${() => addItem(i)} />`
              : html`<button type="button" class="tp-add" onClick=${() => { setAdding(i); setAddTxt(''); }}><${Icon} name="plus" size=${13} />添加</button>`}
          </div>`}
        </section>`)}
        ${lastBot && !busy && html`<div class="tp-last"><p>${lastBot.text}</p>${undo && lastBot.changed && html`<button type="button" onClick=${() => { setDays(undo); setUndo(null); toast('已恢复成修改前的行程'); }}>撤销这次修改</button>`}</div>`}`}

      ${tab === 'chat' && html`<div class="tv-chat">
        ${chat.length === 0 && !busy && html`<div class="tv-empty"><${Icon} name="chat" size=${26} /><b>${ai ? '说说想怎么玩' : '登录并配置 AI 后，可以让汤圆排行程'}</b></div>`}
        ${chat.map((m, i) => html`<div class=${'tv-msg ' + m.role} key=${i}><span class="tv-av"><${Icon} name=${m.role === 'bot' ? 'sparkle' : 'pen'} size=${14} /></span><div>${m.text}</div></div>`)}
        ${busy && html`<div class="tv-msg bot"><span class="tv-av"><${Icon} name="sparkle" size=${14} /></span><div class="tp-wait"><span class="pl-busy"></span>汤圆在想…</div></div>`}
        ${!busy && lastBot && empty && ai && html`<div class="tv-cta"><div><b>${p.where ? `看起来你要去${p.where}。` : '想好了就开始排。'}</b><small>让汤圆按现在聊到的排一版行程。</small></div><${Btn} icon="calendar" onClick=${() => send('就按现在说的，直接帮我排一版行程')}>排行程<//></div>`}
        <div ref=${chatEnd}></div>
      </div>`}

      ${tab === 'ideas' && html`
        <form class="tv-inline" onSubmit=${(e) => { e.preventDefault(); const t = idea.trim(); if (!t) return; save(p, { ideas: [...ideas, { id: uid(), text: t }] }); setIdea(''); }}><input value=${idea} placeholder="想去的地方、想吃的东西，先记在这" onInput=${(e) => setIdea(e.target.value)} /><button type="submit" class="btn primary tv-dark" disabled=${!idea.trim()}>记下</button></form>
        ${ideas.length === 0 ? html`<div class="tv-empty"><${Icon} name="star" size=${26} /><b>还没有想法</b></div>` : html`<div class="tv-list">${ideas.map((x) => html`<div class="tv-row" key=${x.id}><${Icon} name="star" size=${14} /><span>${x.text}</span>
          <button type="button" class="tv-mini" onClick=${(e) => ctxMenu(e, days.map((_, i) => ({ label: `第 ${i + 1} 天`, icon: 'calendar', onClick: () => { addItem(i, x.text); save(p, { ideas: ideas.filter((y) => y.id !== x.id) }); } })))}>排进行程</button>
          <button type="button" class="tp-x show" title="删除" onClick=${() => save(p, { ideas: ideas.filter((y) => y.id !== x.id) })}><${Icon} name="x" size=${12} /></button></div>`)}</div>`}`}

      ${tab === 'book' && (books.length === 0 ? html`<div class="tv-empty"><${Icon} name="receipt" size=${26} /><b>所有预订放在一处</b><p>机票、住宿、车票的确认号记在这，出发时不用翻邮箱。</p><${Btn} kind="primary" class="tv-dark" icon="plus" onClick=${() => setPop('book')}>添加预订<//></div>`
        : html`<div class="tv-list">${[...books].sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1).map((b) => html`<div class="tv-row book" key=${b.id}><span class="tp-ic" data-kind=${b.kind === 'stay' ? 'stay' : 'move'}><${Icon} name=${b.kind === 'stay' ? 'home' : b.kind === 'ticket' ? 'tag' : 'send'} size=${13} /></span><div class="tp-tx"><b>${b.title}</b><small>${[(BOOK_KINDS.find((k) => k.v === b.kind) || {}).label, b.date && md(b.date), b.code && '确认号 ' + b.code, b.note].filter(Boolean).join(' · ')}</small></div><button type="button" class="tp-x show" title="删除" onClick=${() => save(p, { bookings: books.filter((y) => y.id !== b.id) })}><${Icon} name="x" size=${12} /></button></div>`)}</div><${Btn} icon="plus" onClick=${() => setPop('book')}>添加预订<//>`)}

      ${tab === 'cal' && calendar()}

      ${tab === 'media' && html`${photos.length === 0 ? html`<div class="tv-empty"><${Icon} name="image" size=${26} /><b>还没有照片</b></div>` : html`<div class="tv-photos">${photos.map((u, i) => html`<div key=${i}><a href=${u} target="_blank" rel="noopener"><img src=${u} alt="" loading="lazy" /></a><button type="button" title="删除" onClick=${() => save(p, { photos: photos.filter((_, j) => j !== i) })}><${Icon} name="x" size=${12} /></button></div>`)}</div>`}
        <${Btn} icon="plus" onClick=${async () => { const v = await askPrompt('', '', { title: '添加照片', placeholder: '贴一个图片链接 https://…' }); if (v && /^https?:\/\//.test(v.trim())) save(p, { photos: [...photos, v.trim()] }); else if (v && v.trim()) toast('要以 http 开头的图片链接'); }}>添加照片<//>`}
    </div>
    ${err && html`<div class="tp-err">${err}</div>`}
    ${(tab === 'plan' || tab === 'chat') && composer}
    <${RangeModal} open=${pop === 'when'} start=${p.date} end=${p.end} onClose=${() => setPop('')} onSave=${(a, b) => save(p, { date: a, end: b })} />
    <${WhoModal} open=${pop === 'who'} who=${p.who} onClose=${() => setPop('')} onSave=${(w) => save(p, { who: w })} />
    <${BookingModal} open=${pop === 'book'} onClose=${() => setPop('')} onSave=${(b) => save(p, { bookings: [...books, b] })} />
  </div>`;
}
