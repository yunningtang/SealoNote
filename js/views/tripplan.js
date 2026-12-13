// 探索页里的「规划旅行」：先说要求（去哪、什么时候、几个人），汤圆排出按天的行程，之后在对话里改。
// 行程存在 trips 里（kind: 'plan'），和足迹一起同步；有 AI 走 /api/agent 的 trip 模式，没有就手动一项项加。
import { html, useState, useEffect, useRef } from '../../vendor/preact.js';
import { get, upsert, removeUndo } from '../store.js';
import { Icon, IconBtn, Btn, Modal, DateInput } from '../ui.js';
import { uid, todayStr, addDays, parseDate, pad, WEEKDAY_SUN } from '../util.js';
import { aiEnabled, aiHeaders, recordUsage } from '../ai.js';
import { loginState } from '../sync.js';
import { searchPlace } from '../weather.js';
import { ctxMenu } from '../ctx.js';
import { askPrompt } from '../confirm.js';
import { linkedPage } from './notes.js';
import { go, toast } from '../nav.js';

const KIND_ICON = { sight: 'pin', food: 'heart', stay: 'home', move: 'send', other: 'star' };
const dayCount = (p) => { if (p.date && p.end && p.end >= p.date) return Math.min(21, Math.round((parseDate(p.end) - parseDate(p.date)) / 864e5) + 1); return Math.max(1, Math.min(21, (p.days || []).length || 3)); };
// 天数跟着日期走：多了的天如果是空的就去掉，不够就补空的
export function daysOf(p) { const n = dayCount(p); const d = (p.days || []).map((x) => ({ items: Array.isArray(x && x.items) ? x.items : [] })); while (d.length < n) d.push({ items: [] }); while (d.length > n && !d[d.length - 1].items.length) d.pop(); return d; }
const dayLabel = (p, i) => { if (!p.date) return ''; const s = addDays(p.date, i); const d = parseDate(s); return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAY_SUN[d.getDay()]}`; };
const whoText = (w) => { const a = (w && w.a) || 0, c = (w && w.c) || 0; return a + c ? `${a} 大${c ? ` ${c} 小` : ''}` : ''; };
export const planStops = (p) => daysOf(p).flatMap((d, i) => d.items.filter((x) => typeof x.lat === 'number' && typeof x.lng === 'number').map((x) => ({ id: 'stop:' + x.id, lat: x.lat, lng: x.lng, label: x.place || x.title, kind: x.kind === 'stay' ? 'live' : 'wish', day: i })));
const save = (p, patch) => upsert('trips', { id: p.id, ...patch });

// 问汤圆一次。成功返回 { reply, days, title }；失败抛出带中文说明的 Error
async function askTrip(p, text) {
  const now = new Date(); const days = daysOf(p);
  const hist = (p.chat || []).slice(-8).map((m) => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.role === 'bot' ? JSON.stringify({ reply: m.text }) : m.text }));
  const r = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json', ...aiHeaders() }, signal: AbortSignal.timeout(120000), body: JSON.stringify({ mode: 'trip', text, history: hist, context: { today: todayStr(), weekday: WEEKDAY_SUN[now.getDay()], now: `${pad(now.getHours())}:${pad(now.getMinutes())}`, where: p.where || p.place, from: p.from || '', start: p.date || '', end: p.end || '', nDays: days.length, who: whoText(p.who), brief: p.note || '', days: days.map((d, i) => ({ date: p.date ? addDays(p.date, i) : '', items: d.items.map((x) => ({ time: x.time, title: x.title, place: x.place })) })) } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `出错了（${r.status}）`);
  recordUsage(j);
  return { reply: j.reply || '', title: j.title || '', days: (j.days || []).map((d) => ({ items: (d.items || []).map((x) => ({ id: uid(), ...x })) })) };
}

/* ---------- 新建：先说要求 ---------- */
function Stepper({ label, sub, value, min = 0, onChange }) {
  return html`<div class="tp-step"><div><b>${label}</b><small>${sub}</small></div><div class="tp-step-c"><button type="button" disabled=${value <= min} onClick=${() => onChange(value - 1)} aria-label="减少"><${Icon} name="minus" size=${13} /></button><span>${value}</span><button type="button" disabled=${value >= 20} onClick=${() => onChange(value + 1)} aria-label="增加"><${Icon} name="plus" size=${13} /></button></div></div>`;
}
export function PlanModal({ open, onClose, onCreate, PlaceSearch }) {
  const blank = () => ({ brief: '', where: '', country: '', region: '', lat: null, lng: null, date: '', end: '', a: 2, c: 0 });
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank()); }, [open]);
  if (!open) return null;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const ok = f.where.trim() || f.brief.trim();
  const create = () => {
    if (!ok) return;
    const end = f.date && f.end && f.end >= f.date ? f.end : '';
    const p = { id: uid(), kind: 'plan', place: f.where.trim() || '新的旅行', where: f.where.trim(), region: f.region, country: f.country, lat: f.lat, lng: f.lng, date: f.date, end, note: f.brief.trim(), photos: [], rating: 0, tags: [], who: { a: f.a, c: f.c }, days: [], chat: [] };
    upsert('trips', p); onCreate(p);
  };
  return html`<${Modal} open=${open} onClose=${onClose} title="这趟旅行要注意什么？" foot=${html`<span class="flex1"></span><${Btn} kind="ghost" onClick=${onClose}>取消<//><${Btn} kind="primary" icon="sparkle" disabled=${!ok} onClick=${create}>开始规划<//>`}>
    <div class="tp-new">
      <textarea rows="3" autofocus maxlength="2000" value=${f.brief} placeholder="比如：带两个小孩，想去暖和的地方，不想太赶" onInput=${(e) => set('brief', e.target.value)}></textarea>
      <div class="tp-rows">
        <label class="tp-row"><b>去哪</b><${PlaceSearch} value=${f.where} hasCoords=${f.lat != null} onInput=${(v) => setF((x) => ({ ...x, where: v, lat: null, lng: null }))} onPick=${(r) => setF((x) => ({ ...x, where: r.name, region: r.region, country: r.country, lat: r.lat, lng: r.lng }))} /></label>
        <div class="tp-row"><b>什么时候</b><div class="tp-dates"><${DateInput} value=${f.date} placeholder="出发" onChange=${(v) => setF((x) => ({ ...x, date: v, end: x.end && v && x.end < v ? '' : x.end }))} /><span>–</span><${DateInput} value=${f.end} placeholder="返回" onChange=${(v) => set('end', v)} /></div></div>
        <div class="tp-row col"><b>几个人</b><div class="tp-who"><${Stepper} label="大人" sub="13 岁以上" value=${f.a} min=${1} onChange=${(v) => set('a', v)} /><${Stepper} label="小孩" sub="12 岁以下" value=${f.c} onChange=${(v) => set('c', v)} /></div></div>
      </div>
    </div>
  <//>`;
}

/* ---------- 一趟行程：按天的安排 + 和汤圆的对话 ---------- */
export function PlanPanel({ plan: p, autoAsk, onAsked, onBack, selStop, onSelStop }) {
  const [tab, setTab] = useState('plan');
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [undo, setUndo] = useState(null); // 汤圆上一次改之前的行程
  const [adding, setAdding] = useState(-1); const [addTxt, setAddTxt] = useState('');
  const chatEnd = useRef();
  const ai = aiEnabled(loginState());
  const days = daysOf(p); const chat = p.chat || [];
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
    } catch (e) { setErr(e && e.name === 'TimeoutError' ? '汤圆想得太久了，再发一次试试' : (e && e.message) || '出错了'); }
    setBusy(false);
  };
  // 刚建好：自动排第一版
  useEffect(() => { if (autoAsk && ai) { onAsked && onAsked(); send(p.note || `帮我排一下${p.where || '这趟旅行'}的行程`); } else if (autoAsk) onAsked && onAsked(); }, [autoAsk]);
  useEffect(() => { if (tab === 'chat' && chatEnd.current) chatEnd.current.scrollIntoView({ block: 'end' }); }, [tab, chat.length, busy]);

  const addItem = async (di) => {
    const raw = addTxt.trim(); setAddTxt(''); setAdding(-1); if (!raw) return;
    const m = raw.match(/^(\d{1,2})[:：](\d{2})\s+(.+)$/); const title = m ? m[3] : raw; const time = m && +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : null;
    const it = { id: uid(), time, title, place: '', lat: null, lng: null, note: '', kind: 'other' };
    setDays(days.map((d, i) => (i === di ? { items: [...d.items, it].sort((a, b) => (a.time || '99') < (b.time || '99') ? -1 : 1) } : d)));
    // 顺手找一下这个地方在哪，找到了就能在星球上看到
    try { const r = await searchPlace(title); if (r.length) { const cur = get().trips.find((x) => x.id === p.id); if (cur) save(p, { days: daysOf(cur).map((d) => ({ items: d.items.map((x) => (x.id === it.id ? { ...x, place: r[0].name, lat: r[0].lat, lng: r[0].lng } : x)) })) }); } } catch {}
  };
  const patchItem = (id, patch) => setDays(days.map((d) => ({ items: d.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) })));
  const delItem = (id) => setDays(days.map((d) => ({ items: d.items.filter((x) => x.id !== id) })));
  const itemMenu = (e, x) => ctxMenu(e, [
    { label: '改名字', icon: 'edit', onClick: async () => { const v = await askPrompt('', x.title, { title: '改名字' }); if (v && v.trim()) patchItem(x.id, { title: v.trim() }); } },
    { label: '改时间', icon: 'clock', onClick: async () => { const v = await askPrompt('', x.time || '', { title: '改时间', placeholder: '09:30，留空就是不定时间' }); if (v == null) return; const m = v.trim().match(/^(\d{1,2})[:：](\d{2})$/); patchItem(x.id, { time: m && +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : null }); } },
    'sep', { label: '删除', icon: 'trash', danger: true, onClick: () => delItem(x.id) },
  ]);
  const toNote = () => {
    const body = `${[p.where, p.date && `${p.date}${p.end ? ' – ' + p.end : ''}`, whoText(p.who)].filter(Boolean).join(' · ')}\n\n${p.note ? p.note + '\n\n' : ''}${days.map((d, i) => `## 第 ${i + 1} 天${dayLabel(p, i) ? ' · ' + dayLabel(p, i) : ''}\n\n${d.items.map((x) => `- ${x.time ? x.time + ' ' : ''}${x.title}${x.note ? '（' + x.note + '）' : ''}`).join('\n') || '- '}\n`).join('\n')}`;
    const n = linkedPage('trip:' + p.id, { title: p.place, nb: '旅行', color: '#c7873a', tags: ['旅行'], body }); go('notes/' + n.id);
  };
  const lastBot = [...chat].reverse().find((m) => m.role === 'bot');

  return html`<div class="tp card">
    <div class="tp-h">
      <${IconBtn} icon="left" title="返回" onClick=${onBack} />
      <input class="tp-title" value=${p.place} aria-label="行程名字" onChange=${(e) => save(p, { place: e.target.value.trim() || p.place })} />
      <${IconBtn} icon="note" title="存成笔记" onClick=${toNote} />
      <${IconBtn} icon="trash" title="删除行程" onClick=${() => { removeUndo('trips', p.id, p.place); onBack(); }} />
    </div>
    <div class="tp-chips">
      ${p.where && html`<span><${Icon} name="pin" size=${12} />${p.where}</span>`}
      <span class="tp-chip-d"><${DateInput} short value=${p.date} placeholder="出发" clearable=${false} onChange=${(v) => save(p, { date: v, end: p.end && p.end < v ? '' : p.end })} />–<${DateInput} short value=${p.end} placeholder="返回" onChange=${(v) => save(p, { end: v && p.date && v < p.date ? '' : v })} /></span>
      ${whoText(p.who) && html`<span>${whoText(p.who)}</span>`}
      <span class="tp-n">${days.length} 天</span>
    </div>
    <div class="seg tp-tabs" data-liquid="button"><span class="liq"></span><button type="button" class=${tab === 'plan' ? 'on' : ''} onClick=${() => setTab('plan')}>行程</button><button type="button" class=${tab === 'chat' ? 'on' : ''} onClick=${() => setTab('chat')}>对话${chat.length ? ` ${chat.length}` : ''}</button></div>

    ${tab === 'plan' ? html`<div class="tp-body">
      ${busy && empty && html`<div class="tp-wait"><span class="pl-busy"></span>汤圆在排行程…</div>`}
      ${days.map((d, i) => html`<section class="tp-day" key=${i}>
        <h4><b>第 ${i + 1} 天</b>${dayLabel(p, i) && html`<small>${dayLabel(p, i)}</small>`}</h4>
        ${d.items.map((x) => html`<div class=${'tp-it ' + (selStop === 'stop:' + x.id ? 'on' : '')} key=${x.id} onClick=${() => x.lat != null && onSelStop('stop:' + x.id)} onContextMenu=${(e) => itemMenu(e, x)}>
          <span class="tp-t">${x.time || ''}</span>
          <span class="tp-ic" data-kind=${x.kind}><${Icon} name=${KIND_ICON[x.kind] || 'star'} size=${13} /></span>
          <div class="tp-tx"><b>${x.title}</b>${(x.place || x.note) && html`<small>${[x.place, x.note].filter(Boolean).join(' · ')}</small>`}</div>
          <button type="button" class="tp-x" title="删除" onClick=${(e) => { e.stopPropagation(); delItem(x.id); }}><${Icon} name="x" size=${12} /></button>
        </div>`)}
        ${adding === i ? html`<input class="tp-add-in" autofocus value=${addTxt} placeholder="09:30 逛老城区（时间可以不写）" onInput=${(e) => setAddTxt(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) addItem(i); else if (e.key === 'Escape') { setAdding(-1); setAddTxt(''); } }} onBlur=${() => addItem(i)} />`
          : html`<button type="button" class="tp-add" onClick=${() => { setAdding(i); setAddTxt(''); }}><${Icon} name="plus" size=${12} />添加</button>`}
      </section>`)}
    </div>` : html`<div class="tp-body tp-chat">
      ${chat.length === 0 && !busy && html`<p class="tp-hint">${ai ? '说说想怎么玩，或者让汤圆改行程。' : '登录并配置 AI 后，可以让汤圆排行程。'}</p>`}
      ${chat.map((m, i) => html`<div class=${'tp-msg ' + m.role} key=${i}>${m.text}</div>`)}
      ${busy && html`<div class="tp-msg bot wait"><span class="pl-busy"></span></div>`}
      <div ref=${chatEnd}></div>
    </div>`}

    ${tab === 'plan' && lastBot && !busy && html`<div class="tp-last"><p>${lastBot.text}</p>${undo && lastBot.changed && html`<button type="button" onClick=${() => { setDays(undo); setUndo(null); toast('已恢复成修改前的行程'); }}>撤销这次修改</button>`}</div>`}
    ${err && html`<div class="tp-err">${err}</div>`}
    <form class="tp-form" onSubmit=${(e) => { e.preventDefault(); send(txt); }}>
      <input value=${txt} disabled=${!ai || busy} placeholder=${ai ? (empty ? '想怎么玩？比如：先河内再去上海，节奏慢一点' : '让汤圆改：第三天轻松一点') : '登录并配置 AI 后可用'} onInput=${(e) => setTxt(e.target.value)} />
      <button type="submit" class="tp-send" disabled=${!ai || busy || !txt.trim()} title="发送"><${Icon} name="send" size=${14} /></button>
    </form>
  </div>`;
}
