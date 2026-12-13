// 愿景：长期目标和肯定句各是一张可以直接改的表，愿景板各是一张可以直接改的表。
// 数据还是 s.vision 里原来那四个数组，别的页面（总览、汤圆）照常读。
import { html } from '../../vendor/preact.js';
import { useStore, update } from '../store.js';
import { Icon, Tag } from '../ui.js';
import { tagColor } from '../util.js';
import { uid, todayStr, AREAS, pickFile, imageToDataUrl } from '../util.js';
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

  const edit = (key, id, patch) => update((d) => { const x = d.vision[key].find((y) => y.id === id); if (x) Object.assign(x, patch); });
  const del = (key, item) => { update((d) => { d.vision[key] = d.vision[key].filter((y) => y.id !== item.id); }); toast('已删除', { label: '撤销', onClick: () => update((d) => { d.vision[key].push(item); }) }); };
  const move = (key, id, dir) => update((d) => { const l = d.vision[key]; const i = l.findIndex((y) => y.id === id), j = i + dir; if (i < 0 || j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; });
  const rowMenu = (key, item, extra = []) => (e) => ctxMenu(e, [...extra, { label: '上移', icon: 'up', onClick: () => move(key, item.id, -1) }, { label: '下移', icon: 'down', onClick: () => move(key, item.id, 1) }, 'sep', { label: '删除这一行', icon: 'trash', danger: true, onClick: () => del(key, item) }]);
  const add = (key, make) => (val, el) => { const t = val.trim(); if (!t) return; update((d) => { d.vision[key].push({ id: uid(), ...make(t) }); }); el.value = ''; };
  // 类别：内置的几个 + 自己加过的；最后一项可以新建
  const cats = [...new Set([...AREAS, ...v.longterm.map((g) => g.area).filter(Boolean)])];
  const catMenu = (e, g) => ctxMenu(e, [...cats.map((c) => ({ label: c, icon: g.area === c ? 'check' : 'tag', color: tagColor(c)[0], onClick: () => edit('longterm', g.id, { area: c }) })), 'sep',
    { label: '新类别…', icon: 'plus', onClick: async () => { const n = await askPrompt('', '', { title: '新类别', placeholder: '比如：家庭' }); if (n && n.trim()) edit('longterm', g.id, { area: n.trim().slice(0, 12) }); } },
    ...(g.area ? [{ label: '不分类', icon: 'x', onClick: () => edit('longterm', g.id, { area: '' }) }] : [])]);
  const setImg = async (b) => { try { const f = await pickFile('image/*'); if (!f) return; const img = await imageToDataUrl(f, 1200); if (b) edit('board', b.id, { img }); else update((d) => { d.vision.board.push({ id: uid(), img, caption: '', text: '' }); }); } catch (x) { toast(x.message || '上传失败'); } };
  const imgLink = async (b) => { const u = await askPrompt('', b.img && !b.img.startsWith('data:') ? b.img : '', { title: '图片链接', placeholder: 'https://…' }); if (u != null) edit('board', b.id, { img: u.trim() }); };
  const done = v.longterm.filter((g) => g.done).length;
  // 长期目标按类别排在一起（类别的先后跟菜单里一样，没分类的放最后），同一类里保持原来的先后
  const goals = v.longterm.map((g, i) => [g, i]).sort((a, b) => { const ca = a[0].area ? cats.indexOf(a[0].area) : 999, cb = b[0].area ? cats.indexOf(b[0].area) : 999; return ca - cb || a[1] - b[1]; }).map((x) => x[0]);
  const addBtn = (e) => { const inp = e.currentTarget.closest('section').querySelector('.xl-new input'); if (inp) { inp.scrollIntoView({ block: 'nearest' }); inp.focus(); } };
  const plus = html`<span class="flex1"></span><button type="button" class="vz-add" onClick=${addBtn}><${Icon} name="plus" size=${13} />添加</button>`;

  return html`<div class="vz">
    <section>
      <h3 class="vz-h">长期目标${v.longterm.length > 0 && html`<small>${done} / ${v.longterm.length} 完成</small>`}${plus}</h3>
      <div class="xl-wrap"><table class="xl">
        <colgroup><col style="width:48px" /><col style="width:48px" /><col /><col style="width:130px" /><col style="width:130px" /><col style="width:26%" /></colgroup>
        <thead><tr><th>序号</th><th>完成</th><th>目标</th><th>类别</th><th>期限</th><th>备注</th></tr></thead>
        <tbody>
          ${goals.map((g, gi) => html`<tr key=${g.id} class=${(g.done ? 'xl-done ' : '') + (gi > 0 && goals[gi - 1].area !== g.area ? 'xl-brk' : '')} onContextMenu=${rowMenu('longterm', g)}>
            <td class="xl-i">${gi + 1}</td>
            <td data-col="A" class="xl-ck"><button type="button" class=${g.done ? 'on' : ''} aria-label="完成" onClick=${() => edit('longterm', g.id, { done: !g.done })}><${Icon} name="check" size=${11} /></button></td>
            <${Cell} col="B" value=${g.title} onSave=${(t) => (t.trim() ? edit('longterm', g.id, { title: t.trim() }) : del('longterm', g))} />
            <td data-col="C" class="xl-pick"><button type="button" class=${g.area ? '' : 'ph'} onClick=${(e) => catMenu(e, g)}>${g.area ? html`<${Tag} onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); catMenu(e, g); }}>${g.area}<//>` : html`<span>选类别</span>`}<${Icon} name="down" size=${12} /></button></td>
            <${Cell} col="D" value=${g.by} placeholder="2027" onSave=${(t) => edit('longterm', g.id, { by: t.trim() })} />
            <${Cell} col="E" value=${g.note} onSave=${(t) => edit('longterm', g.id, { note: t.trim() })} /></tr>`)}
          <tr class="xl-new"><td class="xl-i">${goals.length + 1}</td><td data-col="A"></td><${Cell} col="B" span=${4} value="" placeholder="三年后的你，在做什么？" onSave=${add('longterm', (t) => ({ title: t, by: '', area: '', note: '', done: false }))} /></tr>
        </tbody></table></div>
    </section>
    <section>
      <h3 class="vz-h">肯定句${v.statements.length > 0 && html`<small>${v.statements.length} 句</small>`}${plus}</h3>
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
      <h3 class="vz-h">愿景板${v.board.length > 0 && html`<small>${v.board.length} 张</small>`}${plus}</h3>
      <div class="xl-wrap"><table class="xl">
        <colgroup><col style="width:72px" /><col style="width:32%" /><col /></colgroup>
        <thead><tr><th>图</th><th>说明</th><th>一句话</th></tr></thead>
        <tbody>
          ${v.board.map((b) => html`<tr key=${b.id} class="xl-tall" onContextMenu=${rowMenu('board', b, [b.img && { label: '打开图片', icon: 'external', onClick: () => window.open(b.img, '_blank', 'noopener') }, { label: b.img ? '换一张图' : '上传图片', icon: 'upload', onClick: () => setImg(b) }, { label: '用图片链接', icon: 'link', onClick: () => imgLink(b) }, ...(b.img ? [{ label: '去掉图片', icon: 'x', onClick: () => edit('board', b.id, { img: '' }) }] : []), 'sep'].filter(Boolean))}>
            <td data-col="A" class="xl-img"><button type="button" title=${b.img ? '换一张图' : '上传图片'} onClick=${() => setImg(b)}>${b.img ? html`<img src=${b.img} alt="" loading="lazy" />` : html`<${Icon} name="image" size=${15} />`}</button></td>
            <${Cell} col="B" value=${b.caption} onSave=${(t) => edit('board', b.id, { caption: t.trim() })} />
            <${Cell} col="C" value=${b.text} onSave=${(t) => edit('board', b.id, { text: t.trim() })} /></tr>`)}
          <tr class="xl-new"><td data-col="A" class="xl-img"><button type="button" title="上传图片" onClick=${() => setImg(null)}><${Icon} name="plus" size=${13} /></button></td><${Cell} col="B" span=${2} value="" placeholder="想去的地方、想成为的样子" onSave=${add('board', (t) => ({ img: '', caption: t, text: '' }))} /></tr>
        </tbody></table></div>
    </section>
  </div>`;
}
