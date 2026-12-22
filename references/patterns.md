# 六组原子控件

在当前任务中选用所需片段。各组可放进单栏、主从视图或画布宿主。`:where(.studio)` 只限定样式范围，元素 ID 在同一文档中保持唯一。示例地址与提交处理由产品提供。
接入[视觉与交互 Token](../assets/tokens.css)，旧页共存时按[样板隔离](revamp.md#第-1-步--按需接入-token-与原语)限定样式与脚本。三族按钮、行面和浮层分别见第一、三、四组，可供其余组共用。
宿主在元素就绪后传入容器 root，每个挂载函数调用一次，页面卸载时调用其返回的清理函数。

小节：[按钮三族与滑动分段](#按钮三族与滑动分段) · [柔面字段、标签与统一菜单](#柔面字段标签与统一菜单) · [数据表、单热区列表行与平滑折叠](#数据表单热区列表行与平滑折叠) · [锚定浮层、搜索选择器与按需抽屉](#锚定浮层搜索选择器与按需抽屉) · [通用复合编辑壳](#通用复合编辑壳) · [阅读列、行内批注与按需对照](#阅读列行内批注与按需对照)

```css
:where(.studio), :where(.studio) * { box-sizing: border-box; }
:where(.studio), :where(.studio) [data-theme] { background: var(--surface-base); color: var(--ink-1); }
:where(.studio) { font: var(--weight-body) var(--font-body)/var(--line-reading) var(--font-ui); }
:where(.studio) :where(button, input, select, textarea) { font: inherit; color: inherit; }
:where(.studio) :focus-visible { outline: var(--focus-width) solid var(--hairline-focus); outline-offset: 2px; }
:where(.studio) ::selection { color: var(--accent-ink); background: var(--accent); }
@media (width < 760px), (pointer: coarse) {
  :where(.studio) a[data-control]:not([hidden]) { display: inline-flex; align-items: center; }
  :where(.studio) :is(button, a[data-control], input:not([type="hidden"]), select, textarea) {
    min-block-size: var(--touch-target); min-inline-size: var(--touch-target); }
}
@media (forced-colors: active) {
  :where(.studio) :focus-visible { outline-color: Highlight; }
}
```

## 按钮三族与滑动分段

分段用 `mountSegmented(root)` 挂载。`placePill()` 让同一指示器沿轨移动、贴合目标宽度，连点可半途改向。
软件工具可沿用下面的胶囊。展览与编辑给轨道加 `data-indicator="line"` 改用移动细线，交易选择用 `data-indicator="surface"` 托起实体选中面。

```html
<div class="segmented" role="group" aria-label="项目范围">
  <span class="segmented__pill" aria-hidden="true"></span>
  <button type="button" class="ghost" aria-pressed="true" aria-controls="ongoing">进行中</button>
  <button type="button" class="ghost" aria-pressed="false" aria-controls="archived">归档项目</button>
</div>
<section class="view" id="ongoing" aria-label="进行中">城市里的夜班车</section>
<section class="view" id="archived" aria-label="归档项目" hidden>晨间电台</section>
```

```css
/* Vue / React 封装保留 [role="group"] 和指示器节点，随选项同步 aria-pressed，供读屏与测绘。 */
:where(.studio) .segmented { position: relative; display: inline-flex; padding: 3px; border-radius: 999px; background: var(--surface-subtle); }
:where(.studio) .segmented__pill { position: absolute; inset: 3px auto 3px 0; border-radius: inherit; pointer-events: none;
  background: var(--surface-active); transition: transform var(--motion-slide) var(--ease-arrive), width var(--motion-slide) var(--ease-arrive); }
:where(.studio) .segmented[data-indicator] { border-radius: var(--radius-control); background: transparent; }
:where(.studio) .segmented[data-indicator="line"] .segmented__pill { top: auto; height: 2px; border-radius: 0; background: var(--ink-1); }
:where(.studio) .segmented[data-indicator="surface"] .segmented__pill { background: var(--surface-selected); }
:where(.studio) .segmented .ghost { position: relative; border-radius: inherit; font-size: var(--font-filter); }
:where(.studio) .segmented .ghost[aria-pressed="true"] { background: transparent; font-weight: var(--weight-heading); }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .segmented[data-indicator="surface"] .segmented__pill { top: auto; height: 2px; background: Highlight; }
}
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
function mountSegmented(root) {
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

纯图标键加 `data-icon` 并提供可读名称。选中行已有软底时，行内图标直接落在行面上。同排工具用同一族与高度。主动作取实色，工具条用透明的 ghost，需要单独辨认的按钮取 soft。
小按钮和紧凑图标键按下缩至 `.985`。宽键加 `data-wide`，宽主键只缩至 `.997`，用明度反馈承接按压。长行与整宽字段保持几何稳定。
提交前将 `.primary` 的当前外宽（含单位）写入 `--busy-width`，请求期间设 `aria-busy="true"` 原位锁宽，结束后清除。防重复提交由宿主请求锁负责。

```css
:where(.studio) :is(.primary, .ghost, .soft) { display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2);
  min-block-size: var(--control-standard); padding-inline: var(--space-3); border: 0; border-radius: var(--radius-control);
  font-weight: var(--weight-control); text-decoration: none; cursor: pointer;
  transition: transform var(--motion-feedback), filter var(--motion-feedback), background-color var(--motion-feedback),
    opacity var(--reveal-time, var(--motion-feedback)) linear var(--reveal-delay, 0ms); }
:where(.studio) .segmented, :where(.studio) [data-density="compact"] { --control-standard: var(--control-compact); }
:where(.studio) .primary { background: var(--action-primary-bg); color: var(--action-primary-ink); }
:where(.studio) .primary[aria-busy="true"] { inline-size: var(--busy-width); }
:where(.studio) .ghost { background: transparent; color: inherit; }
:where(.studio) .soft { background: var(--field-bg); color: inherit; }
@media (hover: hover) {
  :where(.studio) :is(.ghost, .soft):not(:disabled):hover { background: var(--surface-hover); }
  :where(.studio) .primary:enabled:hover { background: var(--action-primary-hover); }
}
/* 展开键保留 aria-controls，aria-expanded 与受控面板的开合状态同步。 */
:where(.studio) .ghost:is([aria-current="page"], [aria-expanded="true"]) { background: var(--surface-active); }
:where(.studio) :is(.ghost, .soft):not(:disabled):active { background-color: var(--surface-active); }
:where(.studio) :is(.primary, .ghost, .soft):not(:disabled):active { filter: brightness(.94); transform: scale(var(--press-scale, .985)); }
:where(.studio) [data-wide] { --press-scale: .997; }
:where(.studio) :is(.primary, .ghost, .soft):disabled { background: var(--surface-active); color: var(--ink-2); cursor: default; }
:where(.studio) [data-icon] { inline-size: var(--control-standard); block-size: var(--control-standard); padding: 0; }
@media (forced-colors: active) {
  :where(.studio) :is(.primary, .ghost, .soft) { border: 1px solid ButtonText; }
  :where(.studio) .segmented [aria-pressed="true"] { border-color: Highlight; }
}
@media (prefers-reduced-motion: reduce) {
  :where(.studio) :is(.primary, .ghost, .soft):not(:disabled):active { transform: none; }
}
```

### 工具提示（Tooltip）

工程项目优先复用已有组件库或框架封装（如 Radix、Floating UI）。下面只给浮面样式，宿主负责显隐、计时和定位。

- 挂载时移除触发器上非空的 `title`。用 `data-tooltip` 提供提示文案，补充说明通过 `aria-describedby` 关联。
- 首次悬停稍等以防误触，同排连移跳过首次等待，键盘 `:focus-visible` 即显。时长见[状态跃迁速查](motion-and-continuity.md#状态跃迁速查)，宽限期与卡片、预览的分级见[悬停意图](motion-and-continuity.md#悬停意图)。
- 靠近视口边缘自动翻转并平移避让。指针可移入提示，离开两者且触发器无焦点时收起。
- 点按、拖动、开菜单或 `Esc` 时取消待显计时并立即收起。提示可见时优先处理 `Esc`，调用 `event.preventDefault()` 和 `event.stopPropagation()`，只关提示，保留父菜单或抽屉。

```html
<button type="button" class="ghost" data-icon aria-label="撤销" data-tooltip="撤销上一步"
  aria-describedby="undo-tip"><span aria-hidden="true">↶</span></button>
<span id="undo-tip" role="tooltip" hidden>撤销上一步</span>
```

```css
:where(.studio) [data-tooltip] + [role="tooltip"] {
  position: fixed;
  max-inline-size: min(24em, calc(100vw - 16px));
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--hairline);
  border-radius: var(--radius-control);
  background: var(--surface-float);
  color: var(--ink-1);
  box-shadow: var(--shadow-float);
  font: var(--font-compact)/var(--line-compact) var(--font-ui);
  overflow-wrap: anywhere;
  transition: opacity var(--motion-feedback);
  @starting-style { opacity: 0; }
}
```

## 柔面字段、标签与统一菜单

标签对齐，值落在同一柔底内。Tag 编辑可把可移除项和文本输入包进同一字段壳，壳承接输入焦点。
字段在常态、悬停、聚焦、按下、禁用时保持外盒稳定。原生控件优先用 `disabled`。自定义控件用 `aria-disabled="true"` 时，由组件拦截指针和键盘激活。

```html
<label class="form-row">标题<input class="field" name="title" value="城市里的夜班车"></label>
<label class="form-row">查找稿件<input class="field" type="search" name="query"></label>
<label class="form-row" for="topic">标签</label>
<div class="tagfield">
  <button type="button" class="ghost" data-tag aria-label="移除旅行标签">旅行 ×</button>
  <input id="topic" name="topic" aria-label="添加标签">
</div>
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
:where(.studio) .field { width: 100%; min-width: 0; min-height: var(--control-standard); padding-inline: var(--space-3);
  border: 1px solid transparent; border-radius: var(--radius-control); background: var(--field-bg); color: var(--ink-1); }
:where(.studio) .field::placeholder { color: var(--ink-2); opacity: 1; }
:where(.studio) button.field { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2);
  transition: filter var(--motion-feedback), background-color var(--motion-feedback); }
:where(.studio) :is(button, select).field { cursor: pointer; }
:where(.studio) textarea.field { resize: none; scrollbar-gutter: stable; }
@media (hover: hover) { :where(.studio) .field:not(:disabled, [aria-disabled="true"]):hover { background: var(--field-hover); } }
:where(.studio) .field:focus-visible { outline: var(--focus-width) solid var(--hairline-focus); outline-offset: -2px; }
:where(.studio) .field:not(:disabled, [aria-disabled="true"]):active { background: var(--surface-active); }
:where(.studio) button.field:not(:disabled, [aria-disabled="true"]):active { filter: brightness(.94); }
:where(.studio) .field:is(:disabled, [aria-disabled="true"]) { background: var(--surface-subtle); color: var(--ink-2);
  border-color: var(--hairline); border-style: dashed; cursor: default; }
@media (width < 760px) { :where(.studio) .form-row { grid-template-columns: minmax(0, 1fr); gap: var(--space-1); } }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .field { border: 1px solid CanvasText; }
  :where(.studio) .field:focus-visible { outline-color: Highlight; }
  :where(.studio) .field:is(:disabled, [aria-disabled="true"]) { border-color: GrayText; }
}
```

```css
:where(.studio) .tagfield { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-1);
  padding: var(--space-1) var(--space-2); border-radius: var(--radius-control); background: var(--field-bg); }
:where(.studio) .tagfield input { flex: 1 1 6em; min-inline-size: 0; border: 0; background: transparent; }
:where(.studio) .tagfield:hover { background: var(--field-hover); }
:where(.studio) .tagfield:has(:focus-visible) { outline: var(--focus-width) solid var(--hairline-focus); }
:where(.studio) .tagfield input:focus-visible { outline: none; }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .tagfield { border: 1px solid CanvasText; }
}
```

独立字段自己铺底。输入嵌入标签或搜索组合后，壳内只画一层底。用 `mountFields(root)` 挂载标签移除行为，宿主在 change 事件中同步标签数据。标签删除键仍保留自身焦点，以便区分删除与输入。
单选与命令共用菜单外壳。方向键移动焦点，Enter 或空格触发当前行；勾选生效后关闭，Esc 保留原值并归焦。复制字段时为触发器、标签和浮面分配各自的 ID。

```js
function mountFields(root) {
  const controller = new AbortController();
  for (const field of root.querySelectorAll(".tagfield")) {
    field.addEventListener("click", event => {
      const tag = event.target.closest("button[data-tag]");
      if (!tag || !field.contains(tag)) return;
      tag.remove();
      field.querySelector("input").focus();
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }, { signal: controller.signal });
  }
  return () => controller.abort();
}

function bindMenu(menu, openers, getTrigger, options) {
  menu.tabIndex = -1;
  const ownItems = () => [...menu.querySelectorAll('[role^="menuitem"]')]
    .filter(item => item.closest("[popover]") === menu);
  const isDisabled = item => item.disabled || item.getAttribute("aria-disabled") === "true";
  const available = () => ownItems().filter(item => !item.closest("[hidden]") && !isDisabled(item));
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
      if (!items.length) { menu.focus(); return; }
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
    if (!item || event.target.closest("[popover]") !== menu) return;
    if (isDisabled(item)) {
      event.preventDefault();
      return;
    }
    if (item.hasAttribute("popovertarget")) return;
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

## 数据表、单热区列表行与平滑折叠

状态文字能一眼读清时可省去 `.status-dot`。按下整行只调行面明暗，标题、行尾勾和相邻操作保持原位。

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
  <button class="ghost row-action" data-icon type="button" aria-label="城市里的夜班车，更多操作"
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
:where(.studio) .row { display: flex; width: 100%; min-height: var(--control-standard); align-items: center; justify-content: space-between;
  padding: var(--space-1) var(--space-3); border: 0; border-radius: var(--radius-control); background: transparent;
  color: inherit; text-decoration: none; text-align: start; cursor: pointer;
  transition: background-color var(--motion-feedback), filter var(--motion-feedback); }
@media (hover: hover) { :where(.studio) .row:hover { background: var(--surface-hover); } }
:where(.studio) .row:active:where(:not(:disabled, [aria-disabled="true"])) { background: var(--surface-active); filter: brightness(.94); }
:where(.studio) .row:is([aria-current="page"], [aria-current="location"], [aria-checked="true"]) { background: var(--surface-selected); }
:where(.studio) .row[aria-current="location"] { font-weight: var(--weight-control); }
:where(.studio) .row[role="menuitemradio"]::after { content: ""; width: 1em; }
:where(.studio) .row[aria-checked="true"]::after { content: "✓" / ""; }
:where(.studio) .row[hidden] { display: none; }
:where(.studio) .row-wrap { position: relative; }
:where(.studio) .row-wrap > .row { min-height: max(var(--touch-target), var(--control-standard)); padding-inline-end: 3.5rem; }
:where(.studio) .row-action { position: absolute; inset-inline-end: 0; top: 50%; translate: 0 -50%; }
:where(.studio) .row:is([aria-current="page"], [aria-current="location"]) + .row-action:is(:hover, :active, [aria-expanded="true"]) {
  background: transparent; color: var(--ink-1); }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .row:is([aria-current="page"], [aria-current="location"], [aria-checked="true"]) {
    background: Canvas; color: CanvasText; text-decoration: underline 2px var(--surface-selected); text-underline-offset: .2em; }
}
:where(.studio) .disclosure { display: grid; grid-template-rows: 1fr; transition: grid-template-rows min(220ms, var(--motion-slide)) var(--ease-arrive); }
:where(.studio) .disclosure[inert] { grid-template-rows: 0fr; transition: grid-template-rows var(--motion-exit) var(--ease-exit); }
:where(.studio) .disclosure > div { min-height: 0; overflow: hidden; }
@media (prefers-reduced-motion: reduce) { :where(.studio) .disclosure[inert] { transition-duration: var(--motion-off); } }
```

```js
function disclose(button, open, root) {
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

### 事实块与降列

详情面板和卡片里的短事实合成一块，标签在上、值在下，块内不加框。描述等长文本用 `.fact-wide` 独占整行。
事实块按所在容器的宽度降列，不按视口。需要单独立出时加 `data-fill`，底色向外扩出自身内距，里面的文字仍贴面板起线。
头像组整组是一个 `ghost` 键：悬停用[工具提示](#工具提示tooltip)列出姓名，点按打开全部成员，触屏热区由整组承担，头像保持光学尺寸。可改的状态直接放第二组的统一菜单，不另加编辑按钮。

```html
<section class="facts" aria-label="稿件属性">
  <dl class="fact-grid">
    <div><dt>状态</dt><dd>待校对</dd></div>
    <div><dt>截稿</dt><dd><time datetime="2026-12-24">12 月 24 日</time></dd></div>
    <div><dt>进度</dt><dd class="progress"><span class="bar" aria-hidden="true"><span style="--value: .6"></span></span>6 / 10</dd></div>
    <div><dt>成员</dt><dd><button class="ghost avatars" type="button" aria-label="林舟、周岚等 5 名成员，查看全部">
      <img src="/u/1.png" alt=""><img src="/u/2.png" alt=""><span class="avatar-more" aria-hidden="true">+3</span></button></dd></div>
    <div class="fact-wide"><dt>摘要</dt><dd>夜班车司机与乘客的十二段对话，按站点顺序排列。</dd></div>
  </dl>
</section>
```

```css
:where(.studio) .facts { container-type: inline-size; }
:where(.studio) .fact-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4) var(--space-6); margin: 0; }
:where(.studio) .fact-grid > div { display: grid; gap: var(--space-1); align-content: start; min-width: 0; }
:where(.studio) .fact-grid dt { font-size: var(--app-meta); line-height: var(--line-compact); color: var(--ink-2); }
:where(.studio) .fact-grid dd { margin: 0; overflow-wrap: anywhere; }
:where(.studio) .fact-grid .fact-wide { grid-column: 1 / -1; }
@container (width < 30rem) { :where(.studio) .fact-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (width < 18rem) { :where(.studio) .fact-grid { grid-template-columns: minmax(0, 1fr); } }
:where(.studio) .facts[data-fill] { --fill-pad: var(--space-3); background: var(--surface-subtle); border-radius: var(--radius-control);
  padding: var(--fill-pad); margin-inline: calc(-1 * var(--fill-pad)); }
:where(.studio) .progress { display: flex; align-items: center; gap: var(--space-2); font-family: var(--font-num); font-variant-numeric: var(--numerals-stable); }
:where(.studio) .bar { inline-size: 4rem; block-size: 4px; border-radius: 2px; background: var(--hairline); overflow: hidden; }
:where(.studio) .bar > span { display: block; block-size: 100%; inline-size: calc(var(--value) * 100%); background: var(--ink-2); }
:where(.studio) .avatars { --ring: var(--surface-base); gap: 0; justify-content: start; margin-inline-start: calc(-1 * var(--space-1)); padding-inline: var(--space-1); }
:where(.studio) .facts[data-fill] .avatars { --ring: var(--surface-subtle); }
:where(.studio) .avatars > * + * { margin-inline-start: calc(-1 * var(--space-2)); }
:where(.studio) .avatars > :is(img, .avatar-more) { display: grid; place-items: center; inline-size: 24px; block-size: 24px;
  border-radius: var(--radius-round); box-shadow: 0 0 0 2px var(--ring); }
:where(.studio) .avatar-more { background: var(--surface-active); font: var(--weight-control) var(--app-meta)/1 var(--font-num); }
```

## 锚定浮层、搜索选择器与按需抽屉

短菜单、大选择器与信息抽屉沿用同一浮面。`popover` 承接顶层、Esc 和外部关闭；面内的名称、行和动作由组件绘制。下面的定位也供第二、三组的 `.menu` 使用。
菜单外壳到行高亮底用 `--menu-inset`，行内图文起线用 `--menu-row-inline`。抽屉正文独立用 `--drawer-inset`，宽阅读区按需换用 `--drawer-inset-wide`。

```html
<button type="button" class="soft" popovertarget="record-info">查看记录信息</button>
<button type="button" class="ghost" id="pick" popovertarget="picker">切换项目</button>
<section class="menu picker" id="picker" popover="auto" aria-label="切换项目">
  <header><input class="field" type="search" aria-label="筛选项目" placeholder="查找项目"></header>
  <div class="results"><a class="row" data-control href="/projects/7">夜班车</a><a class="row" data-control href="/projects/8">晨间电台</a><p role="status" tabindex="-1" hidden>没有匹配项目</p></div>
  <footer><button type="button" class="ghost" data-wide popovertarget="picker" popovertargetaction="hide">关闭</button></footer>
</section>
<aside class="drawer" id="record-info" popover="auto" aria-labelledby="record-title">
  <h2 id="record-title">记录信息</h2><p>上次编辑于周一</p>
  <button type="button" class="ghost" popovertarget="record-info" popovertargetaction="hide" autofocus>关闭</button>
</aside>
```

```css
:where(.studio) .menu, :where(.studio) .drawer { position: fixed; inset: auto; margin: 0; box-sizing: border-box; border: 1px solid var(--hairline);
  background: var(--surface-float); color: var(--ink-1); box-shadow: var(--shadow-float); border-radius: var(--radius-float); corner-shape: var(--corner-shape);
  --enter: var(--motion-popover); --leave: var(--motion-exit); --time: var(--leave); --curve: var(--ease-exit);
  --from: translateY(-4px) scale(.96); opacity: 0; transform: var(--from); pointer-events: none;
  transition-property: opacity, transform, display, overlay; transition-duration: var(--time);
  transition-timing-function: var(--curve); transition-behavior: allow-discrete; }
:where(.studio) .menu { width: max-content; max-width: calc(100vw - 16px); max-height: min(480px, calc(100dvh - 16px));
  overflow: auto; padding: var(--menu-inset); transform-origin: top left; }
:where(.studio) .menu .row { padding-inline: var(--menu-row-inline); corner-shape: var(--corner-shape); }
:where(.studio) .menu[data-above] { --from: translateY(4px) scale(.96); transform-origin: bottom left; }
:where(.studio) .menu.picker { --from: none; --enter: var(--motion-feedback); --leave: min(80ms, var(--motion-exit));
  width: min(24rem, calc(100vw - 16px)); overflow: hidden;
  flex-direction: column; gap: var(--space-2); }
:where(.studio) .picker:popover-open { display: flex; }
:where(.studio) .picker > :is(header, .results, footer) { scrollbar-gutter: stable; }
:where(.studio) .picker > :is(header, footer) { flex: none; overflow: hidden; }
:where(.studio) .picker > footer button { width: 100%; }
:where(.studio) .picker :focus-visible { outline-offset: calc(0px - var(--focus-width)); }
:where(.studio) .results { display: grid; align-content: start; min-height: 0; overflow: auto; }
:where(.studio) .results [hidden] { display: none; }
:where(.studio) .drawer { inset: 0; inset-inline-start: auto; height: 100%; width: fit-content; max-width: 100vw; overflow: auto;
  padding: var(--drawer-inset); border-radius: var(--radius-float) 0 0 var(--radius-float);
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

任务需要补充信息时可用停靠抽屉，停靠边和宽度由宿主按读数选择。搜索头、行面和尾部操作区共享内距和 gutter；只滚动中段。用空、一项与溢出结果各量一次左右边。
结果列表常会溢出时，把 `.results` 包进 `.scroll-area[data-in-menu]` 换用[自绘滚动条](scrollbars.md#菜单与浮层)：三段改留同宽的 `--scrollbar-lane` 右内距并去掉 gutter，拇指落在通道中线，不压行高亮。

```js
function mountPopover(panel, root) {
  const controller = new AbortController(), options = { signal: controller.signal };
  const openers = [...root.querySelectorAll('button[popovertarget]:not([popovertargetaction="hide"])')]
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
    trigger = openers.find(button => button === event.source || button === document.activeElement);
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
      if (trigger && event.target.contains?.(trigger)) place();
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
    if (panel.matches(":popover-open")) panel.hidePopover();
    controller.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
```

第二组的单选和命令菜单使用同一定位与归焦函数。整个容器挂载一次 `mountPopovers(root)`，或对单一面板调用 `mountPopover(panel, root)`。嵌套菜单的触发器放在父面里，每层有自己的可读名称，逐次按 Esc 检查焦点。悬停展开的子菜单按[悬停意图](motion-and-continuity.md#悬停意图)加安全三角，行高亮由组件状态驱动而非 CSS `:hover`，否则三角内划过的行仍会亮起。

```js
function mountPopovers(root) {
  const dispose = [...root.querySelectorAll(".menu[popover], .drawer[popover]")]
    .map(panel => mountPopover(panel, root));
  return () => dispose.forEach(cleanup => cleanup());
}
```

## 通用复合编辑壳

将表单放在任务发生处，提交沿用宿主表单的校验、权限与处理器。编辑、提示与提交同属一个表面。可见标签在键入后仍然可读。

```html
<form class="composer" method="post" action="/notes">
  <label for="note-body">笔记内容</label>
  <textarea id="note-body" name="body" aria-describedby="note-help" required></textarea>
  <footer><small id="note-help">Ctrl / ⌘ + Enter 保存</small>
    <button class="primary" type="submit">保存笔记</button></footer>
</form>
```

```css
:where(.studio) .composer { min-inline-size: 0; padding: var(--space-4);
  background: var(--surface-elevated); border-radius: var(--radius-preview); corner-shape: var(--corner-shape); }
:where(.studio) .composer textarea { display: block; width: 100%; min-height: var(--editor-min-block);
  max-height: max(var(--editor-min-block), 40dvh); padding-block: var(--space-2); border: 0;
  resize: none; field-sizing: content; background: transparent; overflow-y: auto; scrollbar-gutter: stable; }
:where(.studio) .composer footer { display: flex; align-items: center; justify-content: space-between;
  gap: var(--space-2); flex-wrap: wrap; color: var(--ink-2); }
@supports (backdrop-filter: blur(1px)) and (color: color-mix(in srgb, Canvas, CanvasText)) {
  :where(.studio) .composer[data-glass] { --fill: var(--glass-fill); --blur: var(--glass-blur);
    background: color-mix(in srgb, var(--surface-elevated) var(--fill), transparent); backdrop-filter: blur(var(--blur)); }
  :where(.studio) .composer[data-glass="media"] { --fill: var(--glass-media-fill); --blur: var(--glass-media-blur); }
}
:where(.studio) .composer:has(:focus-visible) { background: var(--surface-elevated); backdrop-filter: none;
  outline: var(--focus-width) solid var(--hairline-focus); }
:where(.studio) .composer textarea:focus-visible { outline: none; }
@media (forced-colors: active), (prefers-contrast: more) {
  :where(.studio) .composer, :where(.studio) .composer[data-glass] {
    background: var(--surface-elevated); backdrop-filter: none; border: 1px solid CanvasText; }
}
```

```js
function mountComposer(root) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  for (const form of root.querySelectorAll("form.composer")) {
    const editor = form.querySelector("textarea");
    const submit = form.querySelector('button[type="submit"]');
    const initiallyDisabled = submit.disabled;
    let composing = false;
    let endedAt = -Infinity;
    const fallback = !CSS.supports("field-sizing", "content");
    function fit() {
      editor.style.height = "auto";
      editor.style.height = editor.scrollHeight + "px";
    }
    function sync() {
      submit.disabled = initiallyDisabled || !editor.value.trim();
      if (fallback) fit();
    }
    if (fallback) {
      let previousWidth;
      const observer = new ResizeObserver(() => {
        if (editor.clientWidth === previousWidth) return;
        previousWidth = editor.clientWidth;
        fit();
      });
      observer.observe(editor);
      controller.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    }
    const initialHeight = editor.style.height;
    controller.signal.addEventListener("abort", () => {
      submit.disabled = initiallyDisabled;
      if (fallback) editor.style.height = initialHeight;
    }, { once: true });
    sync();
    editor.addEventListener("input", sync, options);
    editor.addEventListener("compositionstart", () => { composing = true; }, options);
    editor.addEventListener("compositionend", () => {
      composing = false;
      endedAt = performance.now();
      sync();
    }, options);
    editor.addEventListener("keydown", event => {
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.defaultPrevented || composing || event.isComposing || performance.now() - endedAt < 32) return;
      event.preventDefault();
      if (!event.repeat && submit.matches(":enabled")) form.requestSubmit(submit);
    }, options);
  }
  return () => controller.abort();
}
```

脚本提交时宿主在原生 submit 事件中同步取消默认提交，再处理 FormData。保持后端原有字段名。动态权限或请求中的锁定可交给宿主 fieldset 的 disabled 状态，编辑器只同步本地空值。支持异步操作的产品按[工程底线](craft-floor.md)恢复草稿与失败状态。

## 阅读列、行内批注与按需对照

正文按 60–72ch 居中，批注随原句展开。需要核对版本时才提供对照开关；宽屏可并列，窄屏将已打开的对照内容接在正文之后。复制示例时为关联字段分配唯一 ID。

```html
<section class="reading">
  <article class="prose"><h2>夜班车手记</h2><p>末班车开走后，站牌旁还亮着一扇窗。</p>
    <button type="button" class="ghost" data-annotate aria-controls="annotation" aria-expanded="false">批注此段</button>
    <div class="disclosure" id="annotation" inert><div>
      <label>批注<textarea class="field"></textarea></label>
      <button type="button" class="ghost" data-return>返回原句</button>
    </div></div>
    <button type="button" class="soft" data-compare aria-controls="version" aria-expanded="false">对照上版</button>
  </article>
  <aside id="version" class="comparison" aria-label="上一版" hidden><p>末班车走后，窗里还有灯。</p>
    <button type="button" class="ghost" data-return>结束对照</button></aside>
</section>
```

```css
:where(.studio) .reading { display: grid; gap: var(--space-4); grid-template-columns: minmax(0, 1fr); }
:where(.studio) .reading[data-parallel] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
:where(.studio) .prose, :where(.studio) .comparison { width: min(100%, 68ch); margin-inline: auto;
  padding-inline: var(--space-4); overflow-wrap: anywhere; font-size: var(--font-reading); line-height: var(--line-prose); }
:where(.studio) .prose :is(h1, h2, h3) { line-height: var(--line-heading); text-wrap: balance; letter-spacing: var(--tracking-heading); }
:where(.studio) .prose h2 { font-size: var(--font-title); }
:where(.studio) .prose :is(code, pre) { font-family: var(--font-mono); }
:where(.studio) .prose pre { overflow: auto; }
```

```js
function mountReading(root) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const wide = matchMedia("(min-width: 60rem)");
  for (const reading of root.querySelectorAll(".reading")) {
    const compare = reading.querySelector("[data-compare]");
    const parallel = () => reading.toggleAttribute("data-parallel",
      wide.matches && compare?.getAttribute("aria-expanded") === "true");
    parallel();
    wide.addEventListener("change", parallel);
    controller.signal.addEventListener("abort", () => wide.removeEventListener("change", parallel), { once: true });
    for (const button of reading.querySelectorAll("[data-annotate], [data-compare]")) {
      const region = reading.querySelector("#" + CSS.escape(button.getAttribute("aria-controls")));
      const note = region.querySelector("textarea");
      function setOpen(open) {
        if (!open) button.focus({ preventScroll: true });
        button.setAttribute("aria-expanded", String(open));
        if (button === compare) region.hidden = !open;
        else region.inert = !open;
        parallel();
        if (open) (note ?? region.querySelector("[data-return]")).focus();
      }
      button.addEventListener("click", () => setOpen(button.getAttribute("aria-expanded") !== "true"), options);
      region.querySelector("[data-return]").addEventListener("click", () => setOpen(false), options);
      region.addEventListener("keydown", event => {
        if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }, options);
    }
  }
  return () => controller.abort();
}
```

对多个段落分别保存来源、选区和未提交的批注。按 Escape 或返回原句后检查焦点、行内草稿与滚动锚。
