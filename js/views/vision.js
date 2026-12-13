// 愿景：一整页的表格。长期目标、肯定句、生命之轮、愿景板四块排在同一张表里，格子直接点进去改。
// 数据还是 s.vision 里原来那四个数组，别的页面（总览、汤圆）照常读。
import { html, useEffect } from '../../vendor/preact.js';
import { useStore, update } from '../store.js';
import { Icon } from '../ui.js';
import { uid, todayStr, AREAS, pickFile, imageToDataUrl } from '../util.js';
import { ctxMenu } from '../ctx.js';
import { askPrompt } from '../confirm.js';
import { toast } from '../nav.js';

const DEFAULT_AREAS = ['学习成长', '事业', '创作', '健康', '关系', '财务', '玩乐', '精神'];
const COLS = ['A', 'B', 'C', 'D', 'E'];

// 回车 / 上下键在同一列里上下走，像表格一样
function cellKey(e) {
  if (e.isComposing) return;
  const dir = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!dir) return;
  if (e.key === 'Enter') e.preventDefault();
  const td = e.currentTarget.closest('td'); const col = td.dataset.col; let tr = td.parentElement;
  e.currentTarget.blur();
  for (;;) { tr = dir > 0 ? tr.nextElementSibling : tr.previousElementSibling; if (!tr) return; const next = tr.querySelector(`td[data-col="${col}"] input`); if (next) { next.focus(); next.select && next.select(); return; } }
}
// 一个格子：失焦或回车才写进去
function Cell({ col, span, value, onSave, placeholder, type = 'text', align, list, cls = '', ...rest }) {
  return html`<td data-col=${col} colspan=${span || 1} class=${'xl-c ' + cls}><input type=${type} value=${value == null ? '' : value} placeholder=${placeholder || ''} list=${list} style=${align ? 'text-align:' + align : ''} ...${rest}
    onKeyDown=${cellKey} onFocus=${(e) => e.target.select()} onBlur=${(e) => { const v = e.target.value; if (v !== String(value == null ? '' : value)) onSave(v, e.target); }} /></td>`;
}

export default function Vision() {
  const s = useStore(); const v = s.vision;
  const areas = v.areas.length ? v.areas : DEFAULT_AREAS.map((name) => ({ id: uid(), name, score: 5 }));
  useEffect(() => { if (!v.areas.length) update((d) => { d.vision.areas = areas; }); }, []);

  const edit = (key, id, patch) => update((d) => { const x = d.vision[key].find((y) => y.id === id); if (x) Object.assign(x, patch); });
  const del = (key, item) => { update((d) => { d.vision[key] = d.vision[key].filter((y) => y.id !== item.id); }); toast('已删除', { label: '撤销', onClick: () => update((d) => { d.vision[key].push(item); }) }); };
  const move = (key, id, dir) => update((d) => { const l = d.vision[key]; const i = l.findIndex((y) => y.id === id), j = i + dir; if (i < 0 || j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; });
  const rowMenu = (key, item, extra = []) => (e) => ctxMenu(e, [...extra, { label: '上移', icon: 'up', onClick: () => move(key, item.id, -1) }, { label: '下移', icon: 'down', onClick: () => move(key, item.id, 1) }, 'sep', { label: '删除这一行', icon: 'trash', danger: true, onClick: () => del(key, item) }]);
  const add = (key, make) => (val, el) => { const t = val.trim(); if (!t) return; update((d) => { d.vision[key].push({ id: uid(), ...make(t) }); }); el.value = ''; };
  const setImg = async (b) => { try { const f = await pickFile('image/*'); if (!f) return; const img = await imageToDataUrl(f, 1200); if (b) edit('board', b.id, { img }); else update((d) => { d.vision.board.push({ id: uid(), img, caption: '', text: '' }); }); } catch (x) { toast(x.message || '上传失败'); } };
  const imgLink = async (b) => { const u = await askPrompt('', b.img && !b.img.startsWith('data:') ? b.img : '', { title: '图片链接', placeholder: 'https://…' }); if (u != null) edit('board', b.id, { img: u.trim() }); };

  const avg = areas.length ? (areas.reduce((n, a) => n + a.score, 0) / areas.length).toFixed(1) : '0';
  const done = v.longterm.filter((g) => g.done).length;
  let n = 0; const num = () => html`<th class="xl-n">${++n}</th>`;
  const title = (label, sum) => html`<tr class="xl-sec">${num()}<td colspan="5"><b>${label}</b>${sum && html`<span>${sum}</span>`}</td></tr>`;
  const head = (...h) => html`<tr class="xl-hd">${num()}${h.map((x) => (Array.isArray(x) ? html`<td colspan=${x[1]}>${x[0]}</td>` : html`<td>${x}</td>`))}</tr>`;
  const gap = () => html`<tr class="xl-gap">${num()}<td colspan="5"></td></tr>`;

  return html`<div class="xl-wrap"><datalist id="xl-areas">${[...new Set([...AREAS, ...areas.map((a) => a.name)])].map((a) => html`<option value=${a}></option>`)}</datalist>
    <table class="xl">
      <colgroup><col style="width:44px" /><col style="width:56px" /><col /><col style="width:150px" /><col style="width:150px" /><col style="width:28%" /></colgroup>
      <thead><tr><th class="xl-n xl-corner"></th>${COLS.map((c) => html`<th>${c}</th>`)}</tr></thead>
      <tbody>
        ${title('长期目标', v.longterm.length ? `${done} / ${v.longterm.length} 完成` : '')}
        ${head('完成', '目标', '领域', '期限', '备注')}
        ${v.longterm.map((g) => html`<tr key=${g.id} class=${g.done ? 'xl-done' : ''} onContextMenu=${rowMenu('longterm', g)}>${num()}
          <td data-col="A" class="xl-ck"><button type="button" class=${g.done ? 'on' : ''} aria-label="完成" onClick=${() => edit('longterm', g.id, { done: !g.done })}><${Icon} name="check" size=${11} /></button></td>
          <${Cell} col="B" value=${g.title} onSave=${(t) => (t.trim() ? edit('longterm', g.id, { title: t.trim() }) : del('longterm', g))} />
          <${Cell} col="C" value=${g.area} list="xl-areas" onSave=${(t) => edit('longterm', g.id, { area: t.trim() })} />
          <${Cell} col="D" value=${g.by} placeholder="2027" onSave=${(t) => edit('longterm', g.id, { by: t.trim() })} />
          <${Cell} col="E" value=${g.note} onSave=${(t) => edit('longterm', g.id, { note: t.trim() })} /></tr>`)}
        <tr class="xl-new">${num()}<td data-col="A"></td><${Cell} col="B" span=${4} value="" placeholder="三年后的你，在做什么？" onSave=${add('longterm', (t) => ({ title: t, by: '', area: '', note: '', done: false }))} /></tr>
        ${gap()}
        ${title('肯定句', v.statements.length ? `${v.statements.length} 句` : '')}
        ${head('序号', ['肯定句', 3], '写于')}
        ${v.statements.map((st, i) => html`<tr key=${st.id} onContextMenu=${rowMenu('statements', st, [{ label: '复制文字', icon: 'copy', onClick: () => { navigator.clipboard && navigator.clipboard.writeText(st.text); toast('已复制'); } }, { label: '放到愿景板', icon: 'image', onClick: () => update((d) => { d.vision.board.push({ id: uid(), img: '', caption: '', text: st.text }); }) }, 'sep'])}>${num()}
          <td data-col="A" class="xl-i">${i + 1}</td>
          <${Cell} col="B" span=${3} value=${st.text} onSave=${(t) => (t.trim() ? edit('statements', st.id, { text: t.trim() }) : del('statements', st))} />
          <td data-col="E" class="xl-ro">${st.created || ''}</td></tr>`)}
        <tr class="xl-new">${num()}<td data-col="A"></td><${Cell} col="B" span=${4} value="" placeholder="我正在…" onSave=${add('statements', (t) => ({ text: t, created: todayStr() }))} /></tr>
        ${gap()}
        ${title('生命之轮', `平均 ${avg} / 10`)}
        ${head('序号', '领域', '分数', ['0 – 10', 2])}
        ${areas.map((a, i) => html`<tr key=${a.id} onContextMenu=${rowMenu('areas', a)}>${num()}
          <td data-col="A" class="xl-i">${i + 1}</td>
          <${Cell} col="B" value=${a.name} onSave=${(t) => (t.trim() ? edit('areas', a.id, { name: t.trim() }) : del('areas', a))} />
          <${Cell} col="C" type="number" min="0" max="10" step="1" align="right" value=${a.score} onSave=${(t) => edit('areas', a.id, { score: Math.max(0, Math.min(10, Math.round(+t) || 0)) })} />
          <td data-col="D" colspan="2" class="xl-bar" title="点一下改分数" onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); edit('areas', a.id, { score: Math.max(0, Math.min(10, Math.round((e.clientX - r.left - 8) / (r.width - 16) * 10))) }); }}><i style=${'width:' + a.score * 10 + '%'}></i></td></tr>`)}
        <tr class="xl-new">${num()}<td data-col="A"></td><${Cell} col="B" span=${4} value="" placeholder="新领域" onSave=${add('areas', (t) => ({ name: t, score: 5 }))} /></tr>
        ${gap()}
        ${title('愿景板', v.board.length ? `${v.board.length} 张` : '')}
        ${head('图', '说明', ['一句话', 3])}
        ${v.board.map((b) => html`<tr key=${b.id} class="xl-tall" onContextMenu=${rowMenu('board', b, [{ label: b.img ? '换一张图' : '上传图片', icon: 'upload', onClick: () => setImg(b) }, { label: '用图片链接', icon: 'link', onClick: () => imgLink(b) }, ...(b.img ? [{ label: '去掉图片', icon: 'x', onClick: () => edit('board', b.id, { img: '' }) }] : []), 'sep'])}>${num()}
          <td data-col="A" class="xl-img"><button type="button" title=${b.img ? '换一张图' : '上传图片'} onClick=${() => setImg(b)}>${b.img ? html`<img src=${b.img} alt="" loading="lazy" />` : html`<${Icon} name="image" size=${14} />`}</button></td>
          <${Cell} col="B" value=${b.caption} onSave=${(t) => edit('board', b.id, { caption: t.trim() })} />
          <${Cell} col="C" span=${3} value=${b.text} onSave=${(t) => edit('board', b.id, { text: t.trim() })} /></tr>`)}
        <tr class="xl-new">${num()}<td data-col="A" class="xl-img"><button type="button" title="上传图片" onClick=${() => setImg(null)}><${Icon} name="plus" size=${13} /></button></td><${Cell} col="B" span=${4} value="" placeholder="想去的地方、想成为的样子" onSave=${add('board', (t) => ({ img: '', caption: t, text: '' }))} /></tr>
      </tbody>
    </table></div>`;
}
