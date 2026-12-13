// 弹层的退场：组件照常立刻卸载（焦点和键盘不用等），这里留一个不能点的副本淡出去
export function ghostOut(el) {
  if (!el || !document.body || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = el.cloneNode(true);
  const a = el.querySelectorAll('input,textarea,select'), b = g.querySelectorAll('input,textarea,select');
  a.forEach((x, i) => { if (!b[i]) return; if (x.type === 'checkbox' || x.type === 'radio') b[i].checked = x.checked; else b[i].value = x.value; });
  g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id')); g.removeAttribute('id');
  g.classList.add('leaving'); g.setAttribute('aria-hidden', 'true'); g.inert = true; g.style.visibility = 'visible';
  document.body.appendChild(g);
  setTimeout(() => g.remove(), 240);
}
