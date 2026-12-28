// Small DOM helpers shared by the shell and the games.

/** el('div', {class:'x', onclick: fn, style: '...'}, child, 'text', ...) — null/false children are skipped. */
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}

let toastTimer = null;
export function toast(text, ms = 2200) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { class: 'toast' }, text);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ms);
}

/**
 * Modal dialog. buttons: [{text, primary?, onclick?, keepOpen?}] — a button closes the dialog unless keepOpen.
 * Returns a close() function.
 */
export function dialog({ title, body, buttons = [{ text: '확인', primary: true }], column = false, dismissable = true }) {
  const close = () => dim.remove();
  const box = el('div', { class: 'dialog', role: 'dialog' },
    title ? el('h2', {}, title) : null,
    body ? (body instanceof Node ? body : el('p', {}, body)) : null,
    el('div', { class: column ? 'col' : 'row' }, ...buttons.map((b) => el('button', {
      class: 'btn' + (b.primary ? ' primary' : ''),
      onclick: () => { if (!b.keepOpen) close(); b.onclick?.(); },
    }, b.text))));
  const dim = el('div', { class: 'dim', onclick: (e) => { if (dismissable && e.target === dim) close(); } }, box);
  document.body.append(dim);
  return close;
}

/** node.replaceChildren(...) that skips null/false (replaceChildren itself would print "null"). */
export function setChildren(node, ...children) {
  node.replaceChildren(...children.flat().filter((c) => c != null && c !== false));
}
