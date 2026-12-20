/* Quiet UI · 自绘滚动条（共享滚动区）。规则与取舍见 references/scrollbars.md，样式见 scroll-area.css。
   滚动始终由浏览器完成：本模块只读取 scrollTop 与尺寸，画一条不占宽度的细条，从不用 transform 模拟滚动。

   const area = mountScrollArea(root, { axis: 'y' });   // root 是 .scroll-area 外壳，内含 .scroll-area__viewport
   const page = mountScrollArea(null, { page: true });  // 整页滚动
   area.setMarks([{ el, current, tag }], { onSelect: i => {} });  // 搜索命中（仅产品自己的搜索）
   area.setLandmarks([{ el, title, detail, tag }]);                 // 地标刻度
   mountScrollArea(root, { group: row => row.closest('[data-group]')?.dataset.group }); // 拖动时的分组气泡
   area.destroy();                                                   // 卸载时调用 */

const areas = new Set();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const touchOnly = matchMedia('(hover: none) and (pointer: coarse)');
let frame = 0, lastTime = 0, shared;

/* 实测而非按平台猜：经典滚动条占宽度，覆盖式滚动条宽度为 0。 */
function measureScrollbars() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:-200px;left:-200px;width:100px;height:100px;overflow:scroll;' +
    'scrollbar-width:auto;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  const classic = probe.offsetWidth - probe.clientWidth > 0;
  probe.remove();
  const mode = classic ? 'classic' : 'overlay';
  if (document.documentElement.dataset.scrollbars !== mode) document.documentElement.dataset.scrollbars = mode;
  for (const area of areas) area.refresh();
}

function install() {
  const controller = new AbortController(), on = { signal: controller.signal };
  addEventListener('resize', measureScrollbars, on);
  addEventListener('focus', measureScrollbars, on);
  // 吸底横向条随外层滚动改变吸附状态，外层滚动时也要唤醒。
  document.addEventListener('scroll', () => { for (const a of areas) if (a.sticky && a.visible) return wake(); },
    { ...on, capture: true, passive: true });
  const card = Object.assign(document.createElement('div'), { className: 'scroll-area__card', hidden: true });
  const bubble = Object.assign(document.createElement('div'), { className: 'scroll-area__bubble', hidden: true });
  for (const el of [card, bubble]) { el.setAttribute('aria-hidden', 'true'); document.body.append(el); }
  shared = { controller, card, bubble, bubbleTimer: 0 };
  measureScrollbars();
}

function wake() { if (!frame) { lastTime = 0; frame = requestAnimationFrame(tick); } }

/* 全页只有一个循环：读位置、写 transform；没有缓动、拖动或翻页时停下，等滚动或尺寸变化再唤醒。 */
function tick(now) {
  const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
  lastTime = now;
  frame = 0;
  let busy = false;
  for (const area of areas) if (area.visible && area.update(dt, now)) busy = true;
  if (busy) frame = requestAnimationFrame(tick);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ms = (style, name, fallback) => parseFloat(style.getPropertyValue(name)) || fallback;

/* 命中前后取约 30 / 44 个字符，按词边界截断（中文按 Intl.Segmenter 分词），截断处补省略号。 */
function snippet(text, start, end, before = 30, after = 44) {
  let a = Math.max(0, start - before), b = Math.min(text.length, end + after);
  const marks = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].map(s => s.index).concat(text.length)
    : [...text.matchAll(/\s+/g)].map(m => m.index + m[0].length).concat(0, text.length);
  if (a > 0) a = Math.min(start, ...marks.filter(i => i >= a));
  if (b < text.length) b = Math.max(end, ...marks.filter(i => i <= b));
  return [(a > 0 ? '…' : '') + text.slice(a, start).trimStart(), text.slice(start, end),
    text.slice(end, b).trimEnd() + (b < text.length ? '…' : '')];
}

function matchContext(el) {
  const block = el.closest('p,li,td,th,dd,dt,blockquote,pre,figcaption,h1,h2,h3,h4,h5,h6') ?? el.parentElement;
  const range = document.createRange();
  range.setStart(block, 0);
  range.setEndBefore(el);
  const start = range.toString().length, text = block.textContent;
  return snippet(text, start, start + el.textContent.length);
}

export function mountScrollArea(root, options = {}) {
  const page = !!options.page;
  const viewport = page ? document.scrollingElement : root.querySelector(':scope > .scroll-area__viewport');
  const axis = page ? 'y' : options.axis ?? root.dataset.axis ?? 'y', y = axis === 'y';
  // 触屏无悬停：保留原生指示器（CSS 同时兜底）。
  if (touchOnly.matches || !viewport) return { viewport, setMarks() {}, setLandmarks() {}, refresh() {}, destroy() {} };
  if (!shared) install();
  if (page) document.documentElement.setAttribute('data-scroll-page', '');
  else root.dataset.axis = axis;

  const bar = document.createElement('div');
  bar.className = 'scroll-area__bar';
  bar.dataset.axis = axis;
  bar.hidden = true;
  bar.setAttribute('aria-hidden', 'true');
  if (page) bar.dataset.page = '';
  bar.innerHTML = '<div class="scroll-area__track"></div><div class="scroll-area__thumb"></div>';
  const thumb = bar.lastElementChild;
  (page ? document.body : root).append(bar);

  const controller = new AbortController(), on = { signal: controller.signal };
  const state = { len: 0, drawn: 0, pos: -1, drag: null, anim: null, hover: false, timer: 0,
    marks: [], ticks: [], onSelect: null, current: -1, label: '' };
  let cfg, dir = 1;
  const area = { visible: true, sticky: !y, update, refresh };

  function readConfig() {
    const s = getComputedStyle(bar);
    cfg = { inset: ms(s, '--scrollbar-inset', 3), min: ms(s, '--scrollbar-min', 32), cap: ms(s, '--scrollbar-cap', 1),
      linger: ms(s, '--scrollbar-linger', 800), page: ms(s, '--motion-scroll-page', 260), jump: ms(s, '--motion-scroll-jump', 420) };
    dir = !y && getComputedStyle(viewport).direction === 'rtl' ? -1 : 1;
  }

  function geometry() {
    const client = y ? viewport.clientHeight : viewport.clientWidth;
    const size = y ? viewport.scrollHeight : viewport.scrollWidth;
    return { client, size, max: Math.max(0, size - client), pos: Math.abs(y ? viewport.scrollTop : viewport.scrollLeft),
      track: (y ? bar.clientHeight : bar.clientWidth) - 2 * cfg.inset };
  }

  function setPos(p) {
    const max = (y ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth);
    p = clamp(p, 0, Math.max(0, max));
    viewport.scrollTo({ [y ? 'top' : 'left']: p * dir, behavior: 'instant' });
  }

  function animateTo(target, duration) {
    const from = geometry().pos;
    if (reduced.matches || duration <= 0) { state.anim = null; setPos(target); return; }
    state.anim = { from, target, duration, start: 0 };
    wake();
  }

  function contentY(el) {
    const r = el.getBoundingClientRect();
    const top = page ? 0 : viewport.getBoundingClientRect().top + viewport.clientTop;
    return r.top - top + viewport.scrollTop;
  }

  /* 显示期：位置在变、指针在热区上或正在拖动；全部结束后再停留 --scrollbar-linger。 */
  function poke() {
    bar.dataset.active = '';
    clearTimeout(state.timer);
    if (!state.hover && !state.drag) state.timer = setTimeout(() => delete bar.dataset.active, cfg.linger);
  }

  function update(dt, now) {
    if (state.anim) {
      const a = state.anim;
      a.start ||= now;
      const t = Math.min(1, (now - a.start) / a.duration);
      setPos(a.from + (a.target - a.from) * (1 - (1 - t) ** 3));
      if (t >= 1) state.anim = null;
    }
    let g = geometry();
    const scrollable = g.max > 1;
    if (bar.hidden === scrollable) {
      bar.hidden = !scrollable;
      if (scrollable) { state.len = 0; g = geometry(); layoutMarks(g); }
    }
    if (!scrollable) return false;
    const share = g.client / g.size * g.track;
    const target = Math.min(g.track, Math.max(cfg.min, Math.min(share, cfg.cap * g.track)));
    // 长度因内容或规则变化时缓动；滚动只平移。
    if (!state.len || reduced.matches || Math.abs(target - state.len) < 0.25) state.len = target;
    else state.len += (target - state.len) * (1 - Math.exp(-14 * dt));
    const len = Math.round(state.len * 2) / 2;
    if (len !== state.drawn) { thumb.style[y ? 'height' : 'width'] = len + 'px'; state.drawn = len; }
    const offset = cfg.inset + (g.max ? g.pos / g.max : 0) * (g.track - state.len);
    thumb.style.transform = y ? `translate3d(0,${offset}px,0)` : `translate3d(${offset * dir}px,0,0)`;
    if (g.pos !== state.pos) { if (state.pos >= 0) poke(); state.pos = g.pos; }
    if (!y) {
      const vb = viewport.getBoundingClientRect(), bb = bar.getBoundingClientRect();
      bar.toggleAttribute('data-stuck', vb.bottom - bb.bottom > 1);
    }
    if (state.ticks.length) {
      let current = -1;
      state.ticks.forEach((t, i) => { if (t.y <= g.pos + 0.3 * g.client) current = i; });
      if (current !== state.current) {
        state.ticks[state.current]?.node.removeAttribute('data-current');
        state.ticks[current]?.node.setAttribute('data-current', '');
        state.current = current;
      }
    }
    if (state.drag && options.group) showBubble();
    return state.len !== target || !!state.anim || !!state.drag;
  }

  function refresh() { readConfig(); layoutMarks(); wake(); }

  /* ——— 拖动与翻页 ——— */
  thumb.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    state.anim = null;
    const g = geometry();
    state.drag = { start: y ? e.clientY : e.clientX, from: g.pos, ratio: g.max / Math.max(1, g.track - state.len) };
    thumb.setPointerCapture(e.pointerId);
    bar.dataset.dragging = '';
    poke();
    wake();
  }, on);
  thumb.addEventListener('pointermove', e => {
    const d = state.drag;
    if (d) setPos(d.from + ((y ? e.clientY : e.clientX) - d.start) * d.ratio * dir);
  }, on);
  const endDrag = () => {
    if (!state.drag) return;
    state.drag = null;
    delete bar.dataset.dragging;
    hideBubble();
    poke();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) thumb.addEventListener(type, endDrag, on);

  bar.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !(e.target === bar || e.target.classList.contains('scroll-area__track'))) return;
    e.preventDefault();
    const g = geometry(), r = thumb.getBoundingClientRect(), p = y ? e.clientY : e.clientX;
    const before = y ? p < r.top : dir > 0 ? p < r.left : p > r.right;
    animateTo(g.pos + (before ? -0.9 : 0.9) * g.client, cfg.page);
  }, on);
  // 用户自己动手滚动时，立即让出控制。
  const stopAnim = e => { if (!bar.contains(e.target)) state.anim = null; };
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) (page ? window : viewport).addEventListener(type, stopAnim, { ...on, passive: true });

  /* ——— 悬停：热区加宽、刻度展开、卡片 ——— */
  bar.addEventListener('pointerenter', e => {
    if (e.pointerType === 'touch') return;
    state.hover = true;
    bar.dataset.hover = '';
    poke();
  }, on);
  bar.addEventListener('pointerleave', () => {
    state.hover = false;
    delete bar.dataset.hover;
    shared.card.hidden = true;
    for (const t of state.ticks) t.node.style.width = '';
    poke();
  }, on);
  bar.addEventListener('pointermove', e => {
    if (!y || reduced.matches || !state.ticks.length) return;
    for (const t of state.ticks) {
      const r = t.node.getBoundingClientRect(), k = Math.max(0, 1 - Math.abs(e.clientY - (r.top + r.height / 2)) / 100);
      t.node.style.width = Math.max(8, 6 + 20 * k ** 1.6) + 'px';
    }
  }, on);
  bar.addEventListener('pointerover', e => {
    const node = e.target.closest('.scroll-area__mark, .scroll-area__tick');
    if (node) showCard(node);
  }, on);
  bar.addEventListener('pointerout', e => {
    if (e.target.closest('.scroll-area__mark, .scroll-area__tick') && !e.relatedTarget?.closest?.('.scroll-area__mark, .scroll-area__tick')) shared.card.hidden = true;
  }, on);
  bar.addEventListener('click', e => {
    const node = e.target.closest('.scroll-area__mark, .scroll-area__tick');
    if (!node) return;
    const i = +node.dataset.index;
    if (node.classList.contains('scroll-area__mark')) {
      animateTo(contentY(state.marks[i].el) - 0.35 * viewport.clientHeight, cfg.jump);
      state.onSelect?.(i);
    } else animateTo(contentY(state.ticks[i].el) - 24, cfg.jump);
  }, on);

  function showCard(node) {
    const card = shared.card, item = (node.classList.contains('scroll-area__mark') ? state.marks : state.ticks)[+node.dataset.index];
    const parts = [];
    if (item.title !== undefined) {
      parts.push(Object.assign(document.createElement('strong'), { textContent: item.title }));
      if (item.detail) parts.push(Object.assign(document.createElement('p'), { textContent: item.detail }));
    } else {
      const [before, match, after] = matchContext(item.el), p = document.createElement('p');
      p.append(before, Object.assign(document.createElement('mark'), { textContent: match }), after);
      parts.push(p);
    }
    if (item.tag) parts.push(Object.assign(document.createElement('small'), { textContent: item.tag }));
    card.replaceChildren(...parts);
    card.hidden = false;
    const a = node.getBoundingClientRect(), b = bar.getBoundingClientRect();
    card.style.left = Math.max(8, b.right - 44 - card.offsetWidth) + 'px';
    card.style.top = clamp(a.top + a.height / 2 - card.offsetHeight / 2, 8, innerHeight - card.offsetHeight - 8) + 'px';
  }

  function showBubble() {
    const { bubble } = shared, vb = page ? { left: 0, width: innerWidth } : viewport.getBoundingClientRect();
    const t = thumb.getBoundingClientRect(), cy = t.top + t.height / 2;
    const row = document.elementFromPoint(vb.left + vb.width / 2, cy);
    const label = row && viewport.contains(row) ? options.group(row) ?? '' : state.label;
    if (!label) return;
    if (label !== state.label || bubble.hidden) { bubble.textContent = state.label = label; }
    clearTimeout(shared.bubbleTimer);
    bubble.removeAttribute('data-leaving');
    bubble.hidden = false;
    bubble.style.left = (bar.getBoundingClientRect().left - 4 - bubble.offsetWidth) + 'px';
    bubble.style.top = cy + 'px';
  }

  function hideBubble() {
    const { bubble } = shared;
    if (bubble.hidden) return;
    bubble.setAttribute('data-leaving', '');
    shared.bubbleTimer = setTimeout(() => { bubble.hidden = true; state.label = ''; }, ms(getComputedStyle(bubble), '--motion-bubble', 140));
  }

  /* ——— 轨道标记 ——— */
  function layoutMarks(g = geometry()) {
    if (bar.hidden || !g.size) return;
    for (const list of [state.marks, state.ticks]) for (const item of list) {
      item.y = contentY(item.el);
      item.node.style.top = cfg.inset + clamp((item.y + item.el.offsetHeight / 2) / g.size, 0, 1) * g.track + 'px';
    }
  }

  function build(list, className) {
    return list.map((item, i) => {
      const node = document.createElement('div');
      node.className = className;
      node.dataset.index = i;
      if (item.current) node.dataset.current = '';
      if (className === 'scroll-area__tick' && !reduced.matches) node.style.setProperty('--tick-delay', Math.min(i * 30, 300) + 'ms');
      bar.append(node);
      return { ...item, node };
    });
  }

  function setMarks(list = [], { onSelect } = {}) {
    for (const m of state.marks) m.node.remove();
    state.marks = y ? build(list, 'scroll-area__mark') : [];
    state.onSelect = onSelect;
    bar.toggleAttribute('data-marked', state.marks.length > 0);
    layoutMarks();
  }

  function setLandmarks(list = []) {
    for (const t of state.ticks) t.node.remove();
    state.ticks = y ? build(list, 'scroll-area__tick') : [];
    state.current = -1;
    layoutMarks();
    wake();
  }

  /* ——— 观察尺寸与可见性 ——— */
  const resize = new ResizeObserver(() => { layoutMarks(); wake(); });
  resize.observe(viewport);
  for (const child of (page ? [document.body] : viewport.children)) resize.observe(child);
  const mutation = new MutationObserver(records => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) resize.observe(n);
    wake();
  });
  if (!page) mutation.observe(viewport, { childList: true });
  const io = page ? null : new IntersectionObserver(([entry]) => { area.visible = entry.isIntersecting; if (area.visible) wake(); });
  io?.observe(root);
  (page ? window : viewport).addEventListener('scroll', wake, { ...on, passive: true });

  readConfig();
  areas.add(area);
  update(0, performance.now()); // 首帧就画对，不等第一次 rAF。
  wake();

  return {
    viewport, bar, setMarks, setLandmarks, refresh,
    destroy() {
      controller.abort();
      resize.disconnect();
      mutation.disconnect();
      io?.disconnect();
      clearTimeout(state.timer);
      bar.remove();
      areas.delete(area);
      if (page) document.documentElement.removeAttribute('data-scroll-page');
      if (!areas.size && shared) {
        shared.controller.abort();
        shared.card.remove();
        shared.bubble.remove();
        shared = null;
      }
    },
  };
}
