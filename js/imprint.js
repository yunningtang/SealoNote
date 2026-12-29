// 时间印记：一根短线 = 15 分钟。还剩的是实心线，用掉 / 做完的变成小点。今天页、待办、侧栏卡片共用。
import { html } from '../vendor/preact.js';
import { stepsOf, clampMin } from './steps.js';

export function Imprint({ mins, used = 0, color, max = 24, live = false, title }) {
  const n = Math.max(1, Math.round(mins / 15)), cap = Math.min(n, max), u = Math.max(0, Math.min(cap, Math.round(used / 15)));
  const span = mins >= 60 ? `${(mins / 60).toFixed(mins % 60 ? 1 : 0)} 小时` : `${mins} 分钟`;
  return html`<span class=${'tq-ticks' + (live ? ' live' : '')} style=${color ? `--c:${color}` : ''} title=${title || `${span}，一根线 15 分钟`}>${Array.from({ length: cap }, (_, k) => html`<i key=${k} class=${k < u ? 'u' : ''}></i>`)}${n > cap && html`<em>+</em>`}</span>`;
}
// 一条待办估了多久：有步骤按步骤的分钟数加起来（做完的算用掉），没有步骤看有没有填专注时长
export function todoMins(t) {
  const st = stepsOf(t); if (st.length) { const all = st.reduce((n, x) => n + clampMin(x.minutes), 0); return { mins: all, used: st.filter((x) => x.done).reduce((n, x) => n + clampMin(x.minutes), 0) }; }
  return t && t.focusLen ? { mins: clampMin(t.focusLen), used: 0 } : null;
}
