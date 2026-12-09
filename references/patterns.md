# 六组结构范式

按任务直达：[导航与分段](#导航与分段) · [柔面字段与统一下拉](#柔面字段与统一下拉) · [列表、状态与平滑折叠](#列表状态与平滑折叠) · [抽屉与浮层的双向进出场](#抽屉与浮层的双向进出场) · [指令坞](#指令坞) · [阅读与检查栏](#阅读与检查栏)。
新建或整站接入时直接加载[布局 Tokens](../assets/layout-tokens.css)，与旧页共存时先按[样板页隔离方式](revamp.md#第-1-步--接入-token抽取高频原语)限定样式。项目配色通过 `--theme-*` 注入，在每个 `data-theme` 边界求值。
片段放在 `.studio` 内，路由、表单地址、媒体与记录换成产品数据。宿主以当前容器为 `root`（共存试点传 `.studio.pilot`），挂载所用片段，卸载时调用各自返回的清理函数。按钮共用第一组的三族样式，选择器共用第三组的行和第四组的浮层。

```css
.studio, .studio * { box-sizing: border-box; }
.studio, .studio [data-theme] { background: var(--surface-base); color: var(--ink-1); }
.studio { font: var(--weight-body) var(--font-body)/var(--line-reading) var(--ui-font); }
.studio :where(button, input, textarea) { font: inherit; color: inherit; }
.studio :focus-visible { outline: var(--focus-width) solid var(--hairline-focus); outline-offset: 2px; }
.studio ::selection { color: var(--accent-ink); background: var(--accent); }
@media (width < 760px), (pointer: coarse) {
  .studio a[data-control]:not([hidden]) { display: inline-flex; align-items: center; }
  .studio :is(button, a[data-control], input:not([type="hidden"]), textarea) {
    min-block-size: var(--touch-target); min-inline-size: var(--touch-target); }
}
@media (forced-colors: active) {
  .studio :focus-visible { outline-color: Highlight; }
}
```

## 导航与分段

轨指向真实路由。这里的分段筛选当前项目，两个按钮共用一枚胶囊；页签组件可把相同的位置计算接在其选中事件上。

```html
<div class="shell">
  <nav class="rail" aria-label="主导航">
    <a class="ghost" data-control href="/projects" aria-label="项目" aria-current="page">
      <svg class="glyph--idle" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6h6l2 2h8v8H2z"/></svg>
      <svg class="glyph--active" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6h6l2 2h8v8H2z"/></svg>
    </a>
  </nav>
  <main><header class="bar"><h1>项目</h1><div class="segmented" role="group" aria-label="项目范围">
    <span class="segmented__pill" aria-hidden="true"></span>
    <button type="button" class="ghost" aria-pressed="true" aria-controls="ongoing">进行中</button>
    <button type="button" class="ghost" aria-pressed="false" aria-controls="archived">归档项目</button>
  </div></header>
  <section class="view" id="ongoing" aria-label="进行中">城市里的夜班车</section>
  <section class="view" id="archived" aria-label="归档项目" hidden>晨间电台</section></main>
</div>
```

```css
:where(.studio) .shell { display: grid; grid-template-columns: var(--rail-compact) minmax(0, 1fr); }
:where(.studio) .rail { background: var(--surface-rail); padding-block: var(--space-3); text-align: center; }
:where(.studio) .rail svg { width: var(--icon-regular); height: var(--icon-regular); stroke-linejoin: round; }
:where(.studio) .glyph--idle { fill: none; stroke: currentColor; stroke-width: var(--icon-stroke); }
:where(.studio) .glyph--active { display: none; fill: currentColor; }
:where(.studio) [aria-current="page"] > .glyph--idle { display: none; }
:where(.studio) [aria-current="page"] > .glyph--active { display: block; }
:where(.studio) .bar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-4); padding: var(--space-3) var(--stage-gutter); }
:where(.studio) .bar h1 { margin: 0; font-size: 1.125rem; letter-spacing: var(--tracking-heading); }
:where(.studio) .segmented { position: relative; display: inline-flex; padding: 3px; border-radius: 999px; background: var(--surface-subtle); }
:where(.studio) .segmented__pill { position: absolute; inset: 3px auto 3px 0; border-radius: inherit; pointer-events: none;
  background: var(--surface-active); transition: transform var(--motion-slide) var(--ease-arrive), width var(--motion-slide) var(--ease-arrive); }
:where(.studio) .segmented .ghost { position: relative; border-radius: inherit; font-size: var(--font-filter); }
:where(.studio) .segmented .ghost[aria-pressed="true"] { background: transparent; font-weight: 600; }
:where(.studio) .view:not([hidden]) { animation: quiet-ui-view-in 140ms var(--ease-arrive); }
@keyframes quiet-ui-view-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { :where(.studio) .view:not([hidden]) { animation-duration: var(--motion-feedback); } }
```

```js
function placePill(track) {
  const pill = track.querySelector(".segmented__pill");
  const current = track.querySelector('[aria-pressed="true"]');
  if (!current) return;
  pill.style.transform = `translateX(${current.offsetLeft}px)`;
  pill.style.width = current.offsetWidth + "px";
}
function mountSegmented(root = document.querySelector(".studio")) {
  const controller = new AbortController(), options = { signal: controller.signal };
  for (const track of root.querySelectorAll(".segmented")) {
    const buttons = track.querySelectorAll("button");
    const observer = new ResizeObserver(() => placePill(track));
    controller.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    buttons.forEach(button => observer.observe(button));
    placePill(track);
    for (const button of buttons) button.addEventListener("click", () => {
      for (const item of buttons) {
        item.setAttribute("aria-pressed", String(item === button));
        const view = root.querySelector("#" + CSS.escape(item.getAttribute("aria-controls")));
        if (view) view.hidden = item !== button;
      }
      placePill(track);
    }, options);
  }
  return () => controller.abort();
}
```

分段挂载用 `mountSegmented(root)`。同排工具用同一族与高度。主动作取实色，工具条用透明的 ghost，需要单独辨认的按钮取 soft。三族共用按压手感。

```css
:where(.studio) :is(.primary, .ghost, .soft) { display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2);
  min-block-size: var(--control-submit); padding-inline: var(--space-3); border: 0; border-radius: var(--radius-control);
  font-weight: var(--weight-control); text-decoration: none; cursor: pointer;
  transition: transform var(--motion-feedback), filter var(--motion-feedback), background-color var(--motion-feedback),
    opacity var(--reveal-time, var(--motion-feedback)) linear var(--reveal-delay, 0ms); }
:where(.studio) .segmented, :where(.studio) [data-density="compact"] { --control-submit: var(--control-compact); }
:where(.studio) .primary { background: var(--action-primary-bg); color: var(--action-primary-ink); }
:where(.studio) .ghost { background: transparent; color: inherit; }
:where(.studio) .soft { background: var(--field-bg); color: inherit; }
@media (hover: hover) {
  :where(.studio) :is(.ghost, .soft):not(:disabled):hover { background: var(--surface-hover); }
  :where(.studio) .primary:enabled:hover { background: var(--action-primary-hover); }
}
:where(.studio) .ghost:is([aria-current="page"], [aria-expanded="true"]) { background: var(--surface-active); }
:where(.studio) :is(.ghost, .soft, button.field, .row):not(:disabled):active { background-color: var(--surface-active); }
:where(.studio) :is(.primary, .ghost, .soft, button.field, .row):not(:disabled):active { filter: brightness(.94); transform: scale(.985); }
:where(.studio) :is(.primary, .ghost, .soft):disabled { background: var(--surface-active); color: var(--ink-4); cursor: default; }
@media (forced-colors: active) {
  :where(.studio) .ghost[aria-current="page"], :where(.studio) .primary { border: 1px solid ButtonText; }
}
@media (prefers-reduced-motion: reduce) {
  :where(.studio) :is(.primary, .ghost, .soft, button.field, .row):not(:disabled):active { transform: none; }
}
```

## 柔面字段与统一下拉

标签对齐，值落在同一柔底内。Tag 编辑可把可移除项和文本输入包进同一字段壳，壳承接输入焦点。

```html
<label class="form-row">标题<input class="field" name="title" value="城市里的夜班车"></label>
<label class="form-row">查找稿件<input class="field" type="search" name="query"></label>
<div class="form-row" data-choice>
  <span id="access-label">可见范围</span>
  <button class="field" type="button" aria-labelledby="access-label access-value" aria-haspopup="menu"
    popovertarget="access-menu"><span id="access-value" data-value>仅项目成员</span><span aria-hidden="true">⌄</span></button>
  <input type="hidden" name="access" value="members">
  <div class="menu" popover="auto" id="access-menu" role="menu" aria-labelledby="access-label">
    <button type="button" class="row" role="menuitemradio" aria-checked="true" tabindex="-1" data-value="members">仅项目成员</button>
    <button type="button" class="row" role="menuitemradio" aria-checked="false" tabindex="-1" data-value="public">公开</button>
  </div>
</div>
```

```css
:where(.studio) .form-row { display: grid; grid-template-columns: minmax(6em, 9em) minmax(0, 28rem);
  align-items: center; gap: var(--space-3); padding-block: var(--space-2); }
:where(.studio) .field { width: 100%; min-width: 0; min-height: var(--control-filter); padding-inline: var(--space-3);
  border: 0; border-radius: var(--radius-control); background: var(--field-bg); color: var(--ink-1); }
:where(.studio) .field::placeholder { color: var(--ink-2); opacity: 1; }
:where(.studio) button.field { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); cursor: pointer;
  transition: transform var(--motion-feedback), filter var(--motion-feedback), background-color var(--motion-feedback); }
:where(.studio) textarea.field { resize: none; scrollbar-gutter: stable; }
@media (hover: hover) { :where(.studio) .field:hover { background: var(--field-hover); } }
.studio .field:focus-visible { outline: var(--focus-width) solid var(--hairline-focus); outline-offset: -2px; }
@media (width < 760px) { :where(.studio) .form-row { grid-template-columns: minmax(0, 1fr); gap: var(--space-1); } }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .field { border: 1px solid CanvasText; }
  .studio .field:focus-visible { outline-color: Highlight; }
}
```

单选与命令共用菜单外壳。方向键移动焦点，Enter 或空格触发当前行；勾选生效后关闭，Esc 保留原值并归焦。复制字段时为触发器、标签和浮面分配各自的 ID。

```js
function bindMenu(menu, openers, getTrigger, options) {
  menu.tabIndex = -1;
  const ownItems = () => [...menu.querySelectorAll('[role^="menuitem"]')]
    .filter(item => item.closest("[popover]") === menu);
  const available = () => ownItems().filter(item => !item.closest("[hidden]") && !item.disabled);
  let startAtEnd = false;
  for (const opener of openers) {
    opener.addEventListener("keydown", event => {
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      startAtEnd = event.key === "ArrowUp";
      menu.showPopover({ source: opener });
    }, options);
  }
  menu.addEventListener("toggle", () => {
    if (menu.matches(":popover-open")) {
      const items = available();
      const first = startAtEnd ? items.at(-1) : items.find(item => item.matches('[aria-checked="true"]')) ?? items[0];
      (first ?? menu).focus();
    }
    startAtEnd = false;
  }, options);
  menu.addEventListener("keydown", event => {
    if (event.target.closest("[popover]") !== menu) return;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const items = available();
      if (!items.length) return;
      const index = items.indexOf(document.activeElement);
      const next = { ArrowDown: (index + 1) % items.length, ArrowUp: (Math.max(0, index) - 1 + items.length) % items.length,
        Home: 0, End: items.length - 1 }[event.key];
      items[next].focus();
    }
    if (event.key === " " && event.target.matches("a")) { event.preventDefault(); event.target.click(); }
    if (event.key === "Tab") { menu.hidePopover(); getTrigger()?.focus(); }
  }, options);
  menu.addEventListener("focusout", event => {
    const next = event.relatedTarget;
    if (next && next !== getTrigger() && !menu.contains(next) && !next.closest(":popover-open")
        && menu.matches(":popover-open")) menu.hidePopover();
  }, options);
  menu.addEventListener("click", event => {
    const item = event.target.closest('[role^="menuitem"]');
    if (!item || event.target.closest("[popover]") !== menu || item.hasAttribute("popovertarget")) return;
    const trigger = getTrigger();
    const value = trigger?.closest("[data-choice]")?.querySelector('input[type="hidden"]');
    if (value && item.matches('[role="menuitemradio"]')) {
      for (const option of ownItems()) option.setAttribute("aria-checked", String(option === item));
      trigger.querySelector("[data-value]").textContent = item.textContent;
      value.value = item.dataset.value;
      value.dispatchEvent(new Event("change", { bubbles: true }));
    }
    menu.hidePopover();
    trigger?.focus();
  }, options);
}
```

## 列表、状态与平滑折叠

```html
<table class="records" aria-label="发布队列"><thead><tr><th>稿件</th><th>状态</th><th data-numeric>字数</th></tr></thead>
  <tbody><tr><td><a data-control href="/drafts/17">城市里的夜班车</a></td>
    <td class="status"><span class="status-dot" aria-hidden="true"></span>待校对</td><td data-numeric>2,418</td>
  </tr></tbody></table>
```

```css
:where(.studio) .records { width: 100%; border-collapse: collapse; text-align: start; }
:where(.studio) .records :is(th, td) { padding: var(--space-2) var(--space-3); text-align: start; }
:where(.studio) .records th { font-size: var(--font-compact); color: var(--ink-2); font-weight: var(--weight-control); }
:where(.studio) .records tbody tr { border-block-start: 1px solid var(--hairline); }
:where(.studio) .records tbody tr:focus-within { background: var(--surface-subtle); }
:where(.studio) .records a { color: inherit; text-underline-offset: .16em; }
:where(.studio) .status { color: var(--ink-2); }
:where(.studio) .status-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin-inline-end: 6px; }
:where(.studio) .records th[data-numeric], :where(.studio) .records td[data-numeric] { text-align: end; font-family: var(--font-num); font-variant-numeric: var(--numerals-stable); }
```

主链接铺满整行并留出行尾位置。辅助键与它并列，两者各画自己的落点；菜单选项也直接使用这层行面。

```html
<div class="row-wrap">
  <a class="row" data-control href="/drafts/17" aria-current="page">城市里的夜班车</a>
  <button class="ghost row-action" type="button" aria-label="城市里的夜班车，更多操作"
    aria-haspopup="menu" popovertarget="draft-menu">⋯</button>
  <div class="menu" id="draft-menu" role="menu" aria-label="稿件操作" popover="auto">
    <a class="row" role="menuitem" tabindex="-1" href="/drafts/17/edit">编辑稿件</a>
    <a class="row" role="menuitem" tabindex="-1" href="/drafts/17/history">查看版本</a>
  </div>
</div>
<button class="soft" type="button" data-disclose aria-expanded="false" aria-controls="log">发布记录</button>
<div class="disclosure" id="log" inert><div><p>周一 09:30　已送校对</p></div></div>
```

```css
:where(.studio) .row { display: flex; width: 100%; min-height: var(--control-submit); align-items: center; justify-content: space-between;
  padding: var(--space-1) var(--space-3); border: 0; border-radius: var(--radius-control); background: transparent;
  color: inherit; text-decoration: none; text-align: start; cursor: pointer;
  transition: background-color var(--motion-feedback), filter var(--motion-feedback), transform var(--motion-feedback); }
@media (hover: hover) { :where(.studio) .row:hover { background: var(--surface-hover); } }
:where(.studio) .row:is([aria-current="page"], [aria-checked="true"]) { background: var(--surface-active); }
:where(.studio) .row[role="menuitemradio"]::after { content: ""; width: 1em; }
:where(.studio) .row[aria-checked="true"]::after { content: "✓" / ""; }
:where(.studio) .row[hidden] { display: none; }
:where(.studio) .row-wrap { position: relative; }
:where(.studio) .row-wrap > .row { min-height: max(var(--touch-target), var(--control-submit)); padding-inline-end: 3.5rem; }
:where(.studio) .row-action { position: absolute; inset-inline-end: 0; top: 50%; translate: 0 -50%; }
:where(.studio) .disclosure { display: grid; grid-template-rows: 1fr; transition: grid-template-rows min(220ms, var(--motion-slide)) var(--ease-arrive); }
:where(.studio) .disclosure[inert] { grid-template-rows: 0fr; transition: grid-template-rows var(--motion-exit) var(--ease-exit); }
:where(.studio) .disclosure > div { min-height: 0; overflow: hidden; }
@media (prefers-reduced-motion: reduce) { :where(.studio) .disclosure[inert] { transition-duration: var(--motion-off); } }
```

```js
function disclose(button, open, root = button.closest(".studio")) {
  const region = root.querySelector("#" + CSS.escape(button.getAttribute("aria-controls")));
  if (!region) return;
  if (!open && region.contains(document.activeElement)) button.focus();
  button.setAttribute("aria-expanded", String(open));
  region.inert = !open;
}
function mountDisclosures(root) {
  const controller = new AbortController();
  for (const button of root.querySelectorAll("[data-disclose]")) {
    button.addEventListener("click", () => disclose(button, button.getAttribute("aria-expanded") !== "true", root), { signal: controller.signal });
  }
  return () => controller.abort();
}
```

## 抽屉与浮层的双向进出场

短菜单、大选择器与信息抽屉沿用同一浮面。`popover` 承接顶层、Esc 和外部关闭；面内的名称、行和动作由组件绘制。下面的定位也供第二、三组的 `.menu` 使用。

```html
<div class="gallery"><div class="work-tile"><a class="work" href="/works/7"><img src="/media/7.jpg" width="600" height="800" alt="雨中站台">
  <span>晚班站台</span></a>
  <button type="button" class="soft work-action" popovertarget="work-info">作品信息</button></div>
  <a class="work" href="/works/8"><img src="/media/8.jpg" width="800" height="600" alt="两辆停靠的末班车"></a>
  <a class="work" href="/works/9"><img src="/media/9.jpg" width="1280" height="720" alt="穿过河桥的车灯轨迹"></a></div>
<button type="button" class="ghost" id="pick" popovertarget="picker">切换项目</button>
<section class="menu picker" id="picker" popover="auto" aria-label="切换项目">
  <header><input class="field" type="search" aria-label="筛选项目" placeholder="查找项目"></header>
  <div class="results"><a class="row" data-control href="/projects/7">夜班车</a><a class="row" data-control href="/projects/8">晨间电台</a><p role="status" tabindex="-1" hidden>没有匹配项目</p></div>
  <footer><button type="button" class="ghost" popovertarget="picker" popovertargetaction="hide">关闭</button></footer>
</section>
<aside class="drawer" id="work-info" popover="auto" aria-labelledby="work-title">
  <h2 id="work-title">晚班站台</h2><p>竖幅 · 600 × 800</p>
  <button type="button" class="ghost" popovertarget="work-info" popovertargetaction="hide" autofocus>关闭</button>
</aside>
```

```css
:where(.studio) .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--feed-column-target)), 1fr));
  gap: var(--feed-gap-dense); align-items: start; }
:where(.studio) .work-tile { position: relative; }
:where(.studio) .work-action { position: absolute; top: 4px; inset-inline-end: 4px; }
:where(.studio) .work-tile .work-action { background: var(--surface-float); }
@media (hover: hover) and (pointer: fine) {
  :where(.studio) .work-action { opacity: 0; pointer-events: none; }
  :where(.studio) .work-tile:hover .work-action { opacity: 1; pointer-events: auto; --reveal-delay: var(--motion-feedback); }
  :where(.studio) .work-tile:focus-within .work-action { opacity: 1; pointer-events: auto; --reveal-time: 0ms; --reveal-delay: 0ms; }
  :where(.studio) .work img { transition: transform var(--motion-popover) var(--ease-arrive); }
  :where(.studio) .work-tile:hover img { transform: scale(1.02); }
}
@media (prefers-reduced-motion: reduce) {
  :where(.studio) .work-tile:hover img { transform: none; }
  :where(.studio) .work-tile:hover .work-action { --reveal-delay: 0ms; }
}
:where(.studio) .work { overflow: hidden; position: relative; display: block; color: var(--media-ink); }
:where(.studio) .work img { display: block; width: 100%; height: auto; }
:where(.studio) .work:has(> span)::after { content: ""; position: absolute; inset: 58% 0 0; background: linear-gradient(transparent, var(--surface-scrim)); pointer-events: none; }
:where(.studio) .work span { position: absolute; z-index: 1; bottom: 4px; inset-inline-start: 8px; background: var(--surface-scrim); }
:where(.studio) .menu, :where(.studio) .drawer { position: fixed; inset: auto; margin: 0; box-sizing: border-box; border: 1px solid var(--hairline);
  background: var(--surface-float); color: var(--ink-1); box-shadow: var(--shadow-float); border-radius: var(--radius-float);
  --enter: var(--motion-popover); --leave: var(--motion-exit); --time: var(--leave); --curve: var(--ease-exit);
  --from: translateY(-4px) scale(.96); opacity: 0; transform: var(--from); pointer-events: none;
  transition-property: opacity, transform, display, overlay; transition-duration: var(--time);
  transition-timing-function: var(--curve); transition-behavior: allow-discrete; }
:where(.studio) .menu { width: max-content; max-width: calc(100vw - 16px); max-height: min(480px, calc(100dvh - 16px));
  overflow: auto; padding: var(--space-1); transform-origin: top left; }
:where(.studio) .menu[data-above] { --from: translateY(4px) scale(.96); transform-origin: bottom left; }
:where(.studio) .menu.picker { --from: none; --enter: var(--motion-feedback); --leave: min(80ms, var(--motion-exit));
  width: min(24rem, calc(100vw - 16px)); padding: var(--space-2); overflow: hidden;
  flex-direction: column; gap: var(--space-2); }
:where(.studio) .picker:popover-open { display: flex; }
:where(.studio) .picker > :is(header, .results, footer) { scrollbar-gutter: stable; }
:where(.studio) .picker > :is(header, footer) { flex: none; overflow: hidden; }
:where(.studio) .picker > footer { text-align: end; }
:where(.studio) .picker :focus-visible { outline-offset: calc(0px - var(--focus-width)); }
:where(.studio) .results { display: grid; min-height: 0; overflow: auto; }
:where(.studio) .results [hidden] { display: none; }
:where(.studio) .drawer { inset: 0 0 0 auto; height: 100%; width: min(100%, var(--inspector-width)); overflow: auto;
  padding: var(--space-4); border-radius: var(--radius-float) 0 0 var(--radius-float);
  --enter: var(--motion-drawer); --leave: calc(var(--motion-exit) + 20ms); --from: translateX(100%); }
:where(.studio) :is(.menu, .drawer):popover-open { --time: var(--enter); --curve: var(--ease-arrive);
  opacity: 1; transform: none; pointer-events: auto; }
@starting-style {
  :where(.studio) :is(.menu, .drawer):popover-open { opacity: 0; transform: var(--from); }
}
@media (prefers-reduced-motion: reduce) {
  :where(.studio) .menu, :where(.studio) .menu[data-above], :where(.studio) .menu.picker, :where(.studio) .drawer { --from: none; --enter: var(--motion-feedback); --leave: var(--motion-exit); }
}
```

同一列宽按 3:4、4:3、16:9 源尺寸预占高度。大量混合比例作品可按高度预排入最短列，保留来源与键盘顺序。选择器只让结果滚动，固定头尾同步预留槽宽，搜索框、行面与操作区两端共线。

```js
function mountPopover(panel) {
  const controller = new AbortController(), options = { signal: controller.signal };
  const openers = [...panel.closest(".studio").querySelectorAll('button[popovertarget]:not([popovertargetaction="hide"])')]
    .filter(button => button.popoverTargetElement === panel);
  let trigger, frame;
  const anchored = panel.matches(".menu");
  const observer = new ResizeObserver(place);
  panel.addEventListener("beforetoggle", event => {
    const opening = event.newState === "open";
    panel.inert = !opening;
    cancelAnimationFrame(frame);
    observer.disconnect();
    if (!opening) return;
    trigger = event.source ?? openers.find(button => button === document.activeElement);
    if (!trigger && openers.length === 1) trigger = openers[0];
    if (anchored && trigger) {
      observer.observe(trigger);
      observer.observe(panel);
      frame = requestAnimationFrame(place);
    }
  }, options);
  panel.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing || event.target.closest("[popover]") !== panel) return;
    event.preventDefault();
    event.stopPropagation();
    panel.hidePopover();
    trigger?.focus({ preventScroll: true });
  }, options);
  function place() {
    if (!trigger || !panel.matches(":popover-open")) return;
    const a = trigger.getBoundingClientRect(), { clientWidth: w, clientHeight: h } = document.documentElement;
    if (a.bottom < 0 || a.top > h || a.right < 0 || a.left > w) { panel.hidePopover(); return; }
    const gap = 8, below = h - a.bottom - 2 * gap, above = a.top - 2 * gap;
    panel.style.maxHeight = "";
    const flip = panel.offsetHeight > below && above > below, space = flip ? above : below;
    const docked = space < Math.min(128, panel.offsetHeight);
    panel.style.maxHeight = Math.max(0, Math.min(480, docked ? h - 2 * gap : space)) + "px";
    const top = docked ? h - panel.offsetHeight - gap : flip ? a.top - panel.offsetHeight - gap : a.bottom + gap;
    panel.style.top = Math.max(gap, Math.min(top, h - panel.offsetHeight - gap)) + "px";
    panel.style.left = Math.max(gap, Math.min(a.left, w - panel.offsetWidth - gap)) + "px";
    panel.toggleAttribute("data-above", flip);
  }
  if (anchored) {
    window.addEventListener("resize", place, options);
    document.addEventListener("scroll", event => {
      if (trigger && event.target.contains(trigger)) place();
    }, { ...options, capture: true });
  }
  if (panel.matches('[role="menu"]')) bindMenu(panel, openers, () => trigger, options);
  if (panel.matches(".picker")) {
    const search = panel.querySelector("input"), empty = panel.querySelector('[role="status"]');
    function filter() {
      const links = [...panel.querySelectorAll(".results a")];
      for (const link of links) link.hidden = !link.textContent.includes(search.value.trim());
      empty.hidden = links.some(link => !link.hidden);
    }
    search.addEventListener("input", filter, options);
    panel.addEventListener("toggle", () => {
      if (!panel.matches(":popover-open")) return;
      filter();
      (empty.hidden ? search : empty).focus({ preventScroll: true });
    }, options);
  }
  return () => {
    controller.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
```

对 `root.querySelectorAll(".menu[popover], .drawer[popover]")` 中的每个浮层调用一次 `mountPopover(panel)`，卸载时逐一清理。退场保留节点，`display` 与 `overlay` 延至最后一帧才切换。嵌套打开后逐次按 Esc，焦点逐层回到各自入口。[连续性法则](motion-and-continuity.md)

## 指令坞

同一只坞跟着背景换玻璃。平色取 88% / 20px；媒体取 72% / 80px，在表单上标 `data-backdrop="media"`。编辑时实体面接管。

```html
<form class="dock" method="post" action="/tasks" aria-label="新任务">
  <textarea name="prompt" aria-label="任务内容" placeholder="描述要处理的内容" required></textarea>
  <footer><span>本项目</span><button class="primary" type="submit">运行</button></footer>
</form>
```

```css
:where(.studio) .dock { position: sticky; bottom: max(var(--dock-bottom), env(safe-area-inset-bottom));
  width: min(100%, var(--dock-compose-max)); min-width: 0; margin-inline: auto; padding: var(--dock-padding);
  border-radius: var(--dock-radius); background-color: var(--surface-dock);
  background-image: linear-gradient(180deg, transparent, color-mix(in srgb, var(--ink-1) var(--dock-sheen-alpha), transparent));
  box-shadow: inset 0 1px var(--dock-top-edge), var(--shadow-dock); backdrop-filter: blur(var(--dock-blur)); }
:where(.studio) .dock[data-backdrop="media"] { background-color: var(--surface-dock-media); backdrop-filter: blur(var(--dock-blur-media)); }
:where(.studio) .dock textarea { display: block; width: 100%; min-height: var(--editor-min-block); border: 0;
  max-height: max(var(--editor-min-block), 40dvh); field-sizing: content;
  background: transparent; resize: none; overflow-y: auto; scrollbar-gutter: stable; }
:where(.studio) .dock footer { display: flex; justify-content: space-between; align-items: center; color: var(--ink-2); }
:where(.studio) .dock:has(textarea:focus-visible) { background: var(--surface-dock-solid); backdrop-filter: none;
  outline: var(--focus-width) solid var(--hairline-focus); }
:where(.studio) .dock:has(textarea:focus-visible) textarea { outline: none; }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .dock, :where(.studio) .dock[data-backdrop="media"] { background: var(--surface-dock-solid); backdrop-filter: none; border: 1px solid CanvasText; }
  :where(.studio) .dock:has(textarea:focus-visible) { outline-color: Highlight; }
}
```

```js
function mountDock(dock) {
  const controller = new AbortController(), options = { signal: controller.signal };
  const editor = dock.elements.prompt;
  const run = dock.querySelector("[type=submit]");
  let composing = false, endedAt = -Infinity;
  function sync() {
    run.disabled = !editor.value.trim();
    if (!CSS.supports("field-sizing", "content")) {
      editor.style.height = "auto";
      editor.style.height = editor.scrollHeight + "px";
    }
  }
  sync();
  editor.addEventListener("input", sync, options);
  editor.addEventListener("compositionstart", () => { composing = true; }, options);
  editor.addEventListener("compositionend", () => { composing = false; endedAt = performance.now(); }, options);
  editor.addEventListener("keydown", e => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (e.defaultPrevented || composing || e.isComposing || performance.now() - endedAt < 32) return;
    e.preventDefault();
    if (!e.repeat && !run.disabled) dock.requestSubmit(run);
  }, options);
  dock.addEventListener("submit", e => {
    e.preventDefault();
    if (!run.disabled) dock.dispatchEvent(new CustomEvent("task-submit", { bubbles: true, detail: new FormData(dock) }));
  }, options);
  return () => controller.abort();
}
```

宿主调用 `mountDock(root.querySelector("form.dock"))`，接 `task-submit` 冻结快照并入队，受理后再处理草稿。按坞实高给滚动区留尾距。[异步与输入契约](craft-floor.md)

## 阅读与检查栏

```html
<section class="reading"><article class="prose"><h1>夜班车手记</h1><p>末班车开走后，站牌旁还亮着一扇窗。</p>
  <section id="excerpt" class="disclosure" inert><div><label>摘录笔记<textarea class="field"></textarea></label><button type="button" class="ghost">返回来源</button></div></section>
</article><aside class="inspector">
  <button type="button" class="ghost" data-disclose aria-controls="properties" aria-expanded="true">详情</button>
  <div class="disclosure" id="properties"><div><h2>段落属性</h2>
    <button type="button" class="ghost" aria-controls="excerpt" aria-expanded="false">引用此段</button>
  </div></div>
</aside></section>
```

```css
:where(.studio) .reading { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, min(var(--inspector-width), 35%));
  transition: grid-template-columns var(--motion-slide) var(--ease-arrive); }
@media (width >= 960px) { :where(.studio) .reading:has(.inspector > [aria-expanded="false"]) { grid-template-columns: minmax(0, 1fr) minmax(0, 6rem); } }
:where(.studio) .prose { width: min(100%, 68ch); margin-inline: auto; padding-inline: var(--space-4); overflow-wrap: anywhere;
  font-size: var(--font-reading); line-height: var(--line-prose); }
:where(.studio) .prose h1, :where(.studio) .inspector h2 { letter-spacing: var(--tracking-heading); }
:where(.studio) .prose :is(code, pre) { font-family: var(--font-mono); }
:where(.studio) .prose pre { overflow: auto; }
:where(.studio) .inspector { padding: var(--space-4); border-inline-start: 1px solid var(--hairline); border-radius: 0; box-shadow: none; }
:where(.studio) .inspector > .disclosure > div { max-height: 65dvh; overflow: auto; min-height: 0; scrollbar-gutter: stable; }
@media (width < 960px) { :where(.studio) .reading { grid-template-columns: minmax(0, 1fr); } }
@media (760px <= width < 960px) {
  :where(.studio) .inspector { grid-row: 1; justify-self: end; border: 0; }
  :where(.studio) .inspector > .disclosure { position: absolute; z-index: 1; inset-inline-end: 0; width: min(50%, var(--inspector-width));
    background: var(--surface-base); }
  :where(.studio) .inspector > .disclosure > div { padding-inline: var(--space-4); }
}
@media (width < 760px) { :where(.studio) .inspector { border: 0; border-block-start: 1px solid var(--hairline); } }
```

```js
function mountReading(root) {
  const controller = new AbortController(), options = { signal: controller.signal };
  const info = root.querySelector(".inspector"), toggleInfo = info.querySelector("[data-disclose]");
  const middle = matchMedia("(760px <= width < 960px)");
  function setWidth() { disclose(toggleInfo, !middle.matches, root); }
  setWidth();
  middle.addEventListener("change", setWidth);
  const quote = info.querySelector('[aria-controls="excerpt"]'), excerpt = root.querySelector("#excerpt");
  const note = excerpt.querySelector("textarea");
  if (!note.value) note.defaultValue = root.querySelector(".prose p").textContent;
  function edit(open) {
    if (!open || middle.matches) disclose(toggleInfo, !open, root);
    disclose(quote, open, root);
    (open ? note : quote).focus({ preventScroll: true });
  }
  quote.addEventListener("click", () => edit(true), options);
  excerpt.querySelector("button").addEventListener("click", () => edit(false), options);
  excerpt.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.isComposing) { event.preventDefault(); edit(false); }
  }, options);
  info.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.isComposing) { disclose(toggleInfo, false, root); toggleInfo.focus(); }
  }, options);
  return () => { controller.abort(); middle.removeEventListener("change", setWidth); };
}
```

阅读页挂载 `mountReading(root)` 和第三组的 `mountDisclosures(root)`。接入多条记录时按来源保存选区、草稿及返回锚；窄屏纵排，中宽关闭详情后归焦原开关。
