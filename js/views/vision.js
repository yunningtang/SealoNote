// 愿景：长期目标和肯定句各是一张可以直接改的表，愿景板是下面单独的一块图片墙。
// 数据还是 s.vision 里原来那四个数组，别的页面（总览、汤圆）照常读。
import { html, useState } from '../../vendor/preact.js';
import { useStore, update } from '../store.js';
import { Icon, Btn, Modal, Field, Empty } from '../ui.js';
import { uid, todayStr, AREAS, pickFile, imageToDataUrl } from '../util.js';
import { dragProps, dropProps } from '../dnd.js';
import { ctxMenu } from '../ctx.js';
import { askPrompt } from '../confirm.js';
import { toast } from '../nav.js';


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
  const [boardModal, setBoardModal] = useState(false); const [bf, setBf] = useState({ img: '', caption: '', text: '' });

  const edit = (key, id, patch) => update((d) => { const x = d.vision[key].find((y) => y.id === id); if (x) Object.assign(x, patch); });
  const del = (key, item) => { update((d) => { d.vision[key] = d.vision[key].filter((y) => y.id !== item.id); }); toast('已删除', { label: '撤销', onClick: () => update((d) => { d.vision[key].push(item); }) }); };
  const move = (key, id, dir) => update((d) => { const l = d.vision[key]; const i = l.findIndex((y) => y.id === id), j = i + dir; if (i < 0 || j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; });
  const rowMenu = (key, item, extra = []) => (e) => ctxMenu(e, [...extra, { label: '上移', icon: 'up', onClick: () => move(key, item.id, -1) }, { label: '下移', icon: 'down', onClick: () => move(key, item.id, 1) }, 'sep', { label: '删除这一行', icon: 'trash', danger: true, onClick: () => del(key, item) }]);
  const add = (key, make) => (val, el) => { const t = val.trim(); if (!t) return; update((d) => { d.vision[key].push({ id: uid(), ...make(t) }); }); el.value = ''; };
  // 类别：内置的几个 + 自己加过的；最后一项可以新建
  const cats = [...new Set([...AREAS, ...v.longterm.map((g) => g.area).filter(Boolean)])];
  const catMenu = (e, g) => ctxMenu(e, [...cats.map((c) => ({ label: c, icon: g.area === c ? 'check' : 'tag', onClick: () => edit('longterm', g.id, { area: c }) })), 'sep',
    { label: '新类别…', icon: 'plus', onClick: async () => { const n = await askPrompt('', '', { title: '新类别', placeholder: '比如：家庭' }); if (n && n.trim()) edit('longterm', g.id, { area: n.trim().slice(0, 12) }); } },
    ...(g.area ? [{ label: '不分类', icon: 'x', onClick: () => edit('longterm', g.id, { area: '' }) }] : [])]);
  const uploadBoard = async () => { try { const f = await pickFile('image/*'); if (!f) return; const img = await imageToDataUrl(f, 1200); setBf((x) => ({ ...x, img })); } catch (x) { toast(x.message || '上传失败'); } };
  const addBoard = () => { if (!bf.img.trim() && !bf.text.trim()) return; update((d) => { d.vision.board.unshift({ id: uid(), img: bf.img.trim(), caption: bf.caption.trim(), text: bf.text.trim() }); }); setBf({ img: '', caption: '', text: '' }); setBoardModal(false); };
  const done = v.longterm.filter((g) => g.done).length;

  return html`<div class="vz">
    <section>
      <h3 class="vz-h">长期目标${v.longterm.length > 0 && html`<small>${done} / ${v.longterm.length} 完成</small>`}</h3>
      <div class="xl-wrap"><table class="xl">
        <colgroup><col style="width:48px" /><col /><col style="width:130px" /><col style="width:130px" /><col style="width:28%" /></colgroup>
        <thead><tr><th>完成</th><th>目标</th><th>类别</th><th>期限</th><th>备注</th></tr></thead>
        <tbody>
          ${v.longterm.map((g) => html`<tr key=${g.id} class=${g.done ? 'xl-done' : ''} onContextMenu=${rowMenu('longterm', g)}>
            <td data-col="A" class="xl-ck"><button type="button" class=${g.done ? 'on' : ''} aria-label="完成" onClick=${() => edit('longterm', g.id, { done: !g.done })}><${Icon} name="check" size=${11} /></button></td>
            <${Cell} col="B" value=${g.title} onSave=${(t) => (t.trim() ? edit('longterm', g.id, { title: t.trim() }) : del('longterm', g))} />
            <td data-col="C" class="xl-pick"><button type="button" class=${g.area ? '' : 'ph'} onClick=${(e) => catMenu(e, g)}><span>${g.area || '选类别'}</span><${Icon} name="down" size=${12} /></button></td>
            <${Cell} col="D" value=${g.by} placeholder="2027" onSave=${(t) => edit('longterm', g.id, { by: t.trim() })} />
            <${Cell} col="E" value=${g.note} onSave=${(t) => edit('longterm', g.id, { note: t.trim() })} /></tr>`)}
          <tr class="xl-new"><td data-col="A"></td><${Cell} col="B" span=${4} value="" placeholder="三年后的你，在做什么？" onSave=${add('longterm', (t) => ({ title: t, by: '', area: '', note: '', done: false }))} /></tr>
        </tbody></table></div>
    </section>
    <section>
      <h3 class="vz-h">肯定句${v.statements.length > 0 && html`<small>${v.statements.length} 句</small>`}</h3>
      <div class="xl-wrap"><table class="xl">
        <colgroup><col style="width:48px" /><col /><col style="width:130px" /></colgroup>
        <thead><tr><th>序号</th><th>肯定句</th><th>写于</th></tr></thead>
        <tbody>
          ${v.statements.map((st, i) => html`<tr key=${st.id} onContextMenu=${rowMenu('statements', st, [{ label: '复制文字', icon: 'copy', onClick: () => { navigator.clipboard && navigator.clipboard.writeText(st.text); toast('已复制'); } }, { label: '放到愿景板', icon: 'image', onClick: () => update((d) => { d.vision.board.unshift({ id: uid(), img: '', caption: '', text: st.text }); }) }, 'sep'])}>
            <td data-col="A" class="xl-i">${i + 1}</td>
            <${Cell} col="B" value=${st.text} onSave=${(t) => (t.trim() ? edit('statements', st.id, { text: t.trim() }) : del('statements', st))} />
            <td data-col="C" class="xl-ro">${st.created || ''}</td></tr>`)}
          <tr class="xl-new"><td data-col="A"></td><${Cell} col="B" span=${2} value="" placeholder="我正在…" onSave=${add('statements', (t) => ({ text: t, created: todayStr() }))} /></tr>
        </tbody></table></div>
    </section>
    <section>
      <h3 class="vz-h">愿景板<span class="flex1"></span><${Btn} small icon="plus" onClick=${() => setBoardModal(true)}>添加<//></h3>
      ${v.board.length === 0 ? html`<${Empty} icon="image" text="把想去的地方、想成为的样子贴上来。" />` : html`<div class="board">${v.board.map((b) => html`<div class=${'bi ' + (b.img ? '' : 'txt')} key=${b.id} ...${dragProps('board', { id: b.id })} ...${dropProps('board', (d, { after }) => { if (d.id === b.id) return; update((dd) => { const l = dd.vision.board; const from = l.findIndex((x) => x.id === d.id); const [mv] = l.splice(from, 1); let to = l.findIndex((x) => x.id === b.id); if (after) to++; l.splice(to, 0, mv); }); }, { position: true })} onContextMenu=${(e) => ctxMenu(e, [b.img && { label: '打开图片', icon: 'external', onClick: () => window.open(b.img, '_blank', 'noopener') }, { label: '改说明', icon: 'edit', onClick: async () => { const v2 = await askPrompt('说明 / 文字', b.img ? b.caption : b.text, { title: '愿景板' }); if (v2 !== null) edit('board', b.id, b.img ? { caption: v2 } : { text: v2 }); } }, 'sep', { label: '删除', icon: 'trash', danger: true, onClick: () => del('board', b) }].filter(Boolean), '愿景板')}>
        ${b.img ? html`<img src=${b.img} alt=${b.caption} loading="lazy" />${b.caption && html`<div class="cap">${b.caption}</div>`}` : html`<span class="q">“</span>${b.text}<span class="q end">”</span>`}
        <button class="ibtn del" title="更多…" onClick=${(e) => e.currentTarget.parentElement.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: e.clientX, clientY: e.clientY }))}><${Icon} name="dots" size=${13} /></button>
      </div>`)}</div>`}
    </section>
    <${Modal} open=${boardModal} onClose=${() => setBoardModal(false)} title="添加到愿景板" foot=${html`<${Btn} kind="ghost" onClick=${() => setBoardModal(false)}>取消<//><${Btn} kind="primary" onClick=${addBoard}>添加<//>`}>
      <div class="form">
        <${Field} label="图片"><div class="row" style="gap:8px"><${Btn} small icon="image" onClick=${uploadBoard}>上传图片<//><input class="flex1" type="url" value=${bf.img.startsWith('data:') ? '' : bf.img} placeholder="或粘贴图片链接 https://…" onInput=${(e) => setBf({ ...bf, img: e.target.value })} /></div>${bf.img.startsWith('data:') && html`<img src=${bf.img} alt="" style="max-height:120px;border-radius:8px;margin-top:8px" />`}<//>
        <${Field} label="说明"><input type="text" value=${bf.caption} onInput=${(e) => setBf({ ...bf, caption: e.target.value })} /><//>
        <${Field} label="或者只写一句话（没有图片时显示为文字卡）"><input type="text" value=${bf.text} onInput=${(e) => setBf({ ...bf, text: e.target.value })} /><//>
      </div>
    <//>
  </div>`;
}
