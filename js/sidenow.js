// 侧栏底部的小卡片：现在正在进行的时间块，或者今天的下一段。一眼知道「现在该干什么」，点一下去今天页。
import { html, useEffect, useState } from '../vendor/preact.js';
import { update } from './store.js';
import { Icon } from './ui.js';
import { todayStr, timeToMin, kindOf, pad } from './util.js';
import { ctxMenu } from './ctx.js';

export function SideNow({ s }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(id); }, []);
  if (s.settings.sideNow === false) return null;
  const today = todayStr(); const d = new Date(); const now = d.getHours() * 60 + d.getMinutes();
  const list = s.blocks.filter((b) => b.date === today && !b.pomo && b.kind !== 'check' && b.start && b.end).sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
  const cur = list.find((b) => timeToMin(b.start) <= now && now < timeToMin(b.end)); const next = list.find((b) => timeToMin(b.start) > now);
  const b = cur || next; if (!b) return null;
  const left = s.todos.filter((t) => !t.done && t.due && t.due <= today).length;
  const k = kindOf(b.kind || 'focus'); const mins = cur ? timeToMin(b.end) - now : timeToMin(b.start) - now;
  const span = (m) => (m >= 60 ? `${Math.floor(m / 60)} 小时${m % 60 ? ` ${m % 60} 分` : ''}` : `${m} 分钟`);
  const pct = cur ? Math.min(100, Math.max(0, (now - timeToMin(b.start)) / Math.max(1, timeToMin(b.end) - timeToMin(b.start)) * 100)) : 0;
  return html`<a class=${'side-now nl ' + (cur ? 'on' : '')} href="#/today" style=${`--c:${k.color}`} title="去今天页" onContextMenu=${(e) => ctxMenu(e, [{ label: '不在侧栏显示这张卡片', icon: 'x', hint: '设置 → 总览里可以再打开', onClick: () => update((x) => { x.settings.sideNow = false; }) }], '正在做的事')}>
    <span class="sn-top"><i class="sn-bar"></i><span class="sn-b"><b>${b.title || '（未命名）'}</b><small>${b.start}–${b.end} · ${k.name}</small></span><${Icon} name="external" size=${13} /></span>
    ${cur && html`<span class="sn-prog"><i style=${`width:${pct.toFixed(1)}%`}></i></span>`}
    <span class="sn-foot"><span class="sn-st"><i></i>${cur ? `进行中 · 还剩 ${span(mins)}` : `${span(mins)}后开始`}</span>${left > 0 && html`<span class="sn-n">${left} 件待办</span>`}</span>
  </a>`;
}
