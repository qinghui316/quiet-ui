# 滚动条 · 细、静、有用

文中的尺寸与比例为默认值，可由项目 token 覆盖。

**何时读本页**　界面有多个滚动面板、侧栏、长列表、长对话或长文档、宽表格、带滚动的菜单与浮层，或用户提到滚动条、滚动区、scrollbar 时。
现成实现：[scroll-area.css](../assets/scroll-area.css) + [scroll-area.js](../assets/scroll-area.js)，数值全部来自 [tokens.css](../assets/tokens.css) 的 `--scrollbar-*`。

## 要解决什么

系统滚动条在「始终显示」下（macOS 设为始终、插着鼠标，以及大多数 Windows）每个滚动区吃掉约 15px，每块面板多一条灰轨道。
给 `::-webkit-scrollbar` 写样式更糟：macOS 上无论系统怎么设，滚动条都会变成占宽度的经典条。

做法只有一条：**滚动交给浏览器，只换掉滚动条。** 隐藏原生条，在边缘叠一条自绘细条，按系统设置决定何时显示，再在有用处让它带信息。
滚轮、触控板惯性、键盘、触屏、滚动锚定与浏览器查找全部保持原生。不用 transform 模拟滚动，也不要和列表虚拟化混为一谈。

## 第 0 步 · 诊断，再动手

存量产品先逐个找出滚动区：整页、侧栏与导航、列表、对话或文档视图、表格与宽内容、菜单 / 选择器 / 浮层、对话框、代码块、多行文本框。
再查已有的滚动条样式（`::-webkit-scrollbar`、`scrollbar-width`、`scrollbar-color`、第三方滚动库）、框架、颜色 Token、深色、减弱动态与高对比支持。

每区一行，在「始终显示」与「滚动时显示」两种系统设置下各看一次：

| 位置 | 如何滚动 | 长 / 分组 / 可搜 / 宽 | 现在的样子 | 问题 | 建议采用 |
| --- | --- | --- | --- | --- | --- |
| 左侧导航 | 纵向 | 长、按项目分组 | 15px 灰轨道 | 吃宽度、轨道抢眼 | 细条 |
| 订单表 | 横 + 纵 | 宽、比视口高 | 横向条在表底 | 要滚到底才能横拖 | 细条 + 吸底横向条 |
| 对话区 | 纵向 | 长、有轮次、可搜 | 原生条 | 找不到之前的问题 | 细条 + 上限 + 地标 + 搜索标记 |

🔴 CHECKPOINT · 交出诊断表，请用户勾选要改的区域和要用的部分（细条 / 上限 / 吸底 / 搜索标记 / 地标 / 分组气泡），只改勾选项。「帮我弄好看点」这类笼统请求不算授权；用户已点名区域与部分，或明说不必确认时才直接推进。

只改滚动条属于[局部精修](revamp.md#局部精修--refine)：不写五行契约，按精修流程锁定受影响的调用点，改后浅深两态复判并走通滚动、拖动与键盘。

### 换还是不换

- **换**　常驻面板、侧栏、长列表、对话与文档、宽表格、内容可滚的菜单与选择器。
- **保留原生**　多行文本框（`scrollbar-gutter: stable`）、几乎不会溢出的短菜单、第三方嵌入、代码编辑器等自带滚动逻辑的组件。
- **整页**　风险最高（根滚动器、浏览器界面、锚点跳转都会碰到）。先在局部面板做样板，签收后再决定是否接管整页。
- 已在用滚动库（如 OverlayScrollbars、SimpleBar）时，先报告它的范围，由用户决定替换还是保留，不并存两套。

## 接入

```html
<div class="scroll-area" data-axis="y">
  <div class="scroll-area__viewport" tabindex="0" role="region" aria-label="订单列表">…</div>
</div>
```

```js
import { mountScrollArea } from "./scroll-area.js";
const area = mountScrollArea(root.querySelector(".scroll-area"));
// 卸载时
area.destroy();
```

- **外壳接管布局位置。** 原滚动元素的尺寸规则（`flex: 1`、`height`、`max-height`、`min-height: 0`）移到 `.scroll-area`，滚动元素本身变成 `.scroll-area__viewport`。滚动条挂在外壳上，不随内容滚动，也不进入内容 DOM。
- **滚动元素仍是唯一的可聚焦、可滚动元素。** 内部没有可聚焦项时保留 `tabindex="0"`、`role="region"` 与可读名称。自绘条 `aria-hidden`，不可聚焦。
- **热区下的内容要让开。** 热区沿边缘 16px 叠在内容上：内容 `padding-inline-end` 至少 `var(--scrollbar-hit)`，否则那一条上的字点不中、选不了。整行高亮的列表让高亮铺满，只把文字与行尾操作收进内距。
- **React / Vue**　在 effect / `onMounted` 里调用 `mountScrollArea`，返回的 `destroy` 放进清理函数。外壳与滚动元素由组件渲染，滚动条节点由脚本插入，不进框架的虚拟 DOM 对比。
- **虚拟列表**　照常接入：滚动元素是原生的就行。地标与搜索标记需要未渲染行的位置时，由列表提供行高或偏移，不要为此强行渲染全部行。
- **整页**　`mountScrollArea(null, { page: true })`，滚动条 `position: fixed`，`<html>` 加 `data-scroll-page` 隐藏原生条。

## 细条规格

| 项 | 默认 | Token |
| --- | --- | --- |
| 热区 | 沿边 16px，不占宽度 | `--scrollbar-hit` |
| 拇指 | 4px 宽，离边 3px、离轨道两端 3px，全圆角，墨色 40% | `--scrollbar-thumb`、`--scrollbar-inset`、`--scrollbar-alpha` |
| 悬停热区 | 拇指 8px / 50%，下方现出 8px 轨道 6% | `--scrollbar-thumb-hover`、`--scrollbar-alpha-hover`、`--scrollbar-track-alpha` |
| 拖动中 | 60% | `--scrollbar-alpha-drag` |
| 宽度与颜色变化 | 150ms | `--motion-scrollbar`、`--motion-scrollbar-size` |
| 拇指长度 | 可见占比 × 轨道长，最短 32px，最长 40% | `--scrollbar-min`、`--scrollbar-cap` |
| 点轨道 | 翻 90% 视口，缓动约 260ms | `--motion-scroll-page` |

- 位置每帧跟随滚动位置，不做缓动。长度因内容或规则改变时才缓动：`len += (target − len) × (1 − e^(−14·dt))`。
- **长度上限 40%。** 内容只比视口高一点时，拇指会占满大半条轨道，读成一块重物。上限压住它，下限 32px 不变。
- 拖动拇指按比例滚动；点击轨道向点击一侧翻页。用户自己滚轮、触摸、按键时立即中止翻页动画。
- 深色主题自动取亮墨：颜色全部由 `--ink-1` 按上述透明度混出，不另配色。

## 跟随系统设置

网页读不到系统开关，只能读到浏览器的实际行为，所以要测量，不按平台猜。
脚本在页面外放一个 `overflow: scroll` 的探针：`offsetWidth − clientWidth > 0` 是经典条（「始终」），为 0 是覆盖条（「滚动时」），结果写到 `<html data-scrollbars>`。窗口尺寸变化、窗口重新获得焦点时再测。

- **始终**　细条常显。
- **滚动时**　静止时透明（仍接收指针）。位置在变（不论谁改的）、指针在热区上、正在拖动时显示，最后一项结束 800ms 后用 200ms 淡出，拇指 30%。打开搜索标记时保持显示。
- macOS「根据鼠标或触控板自动」会随设备报告其一，测量已经覆盖。多数 Windows 浏览器报告经典条，细条常显。Linux 取决于桌面与浏览器（GNOME 的覆盖条 Firefox 跟随、Chrome 通常不跟）。手机平板报告覆盖条。
- 跟随测量结果，你的滚动条就与同一浏览器里其他页面一致，哪怕浏览器自己无视系统开关。

## 吸底横向条

表格或宽代码块自带横向滚动时，横向条在块的底部；块比视口高，就得先滚到底才能横拖。
横向滚动区用 `data-axis="x"`，滚动条 `position: sticky; bottom: 2px` 放在纵向滚动区内：块的任一部分在视野里，横向条就停在视口底部。外层滚动区有下内边距时，横向条停在内边距之上 2px。

- 吸住时压在正文上，拇指改用不透明浅灰（白底约 `#d6d6d6`）加 2px 表面色描边，下面的字不透出来。指针指向、拖动或不再吸住时恢复普通拇指。
- 在横向滚动区或其祖先设 `--scroll-surface` 为该区实际底色，描边与浅灰都从它派生。

## 菜单与浮层

拇指不能压在行高亮上。外壳 `.scroll-area` 加 `data-in-menu`：列表在滚动条一侧留 10px 通道（`--scrollbar-lane`），拇指离菜单外缘 6px、离行高亮 6px，悬停不加宽。
浮面自己不滚，只滚中段列表；搜索头和底部操作区留同宽的右内距，三段两端共线。

## 按需 · 让滚动条带信息

只在对应结构存在时加。都挂在纵向条上，读屏隐藏，内容仍由产品自己的搜索和导航可达。

### 搜索命中

仅限产品自己的页内搜索，浏览器的 Ctrl+F 网页读不到。

```js
area.setMarks(hits.map((el, i) => ({ el, current: i === active, tag: el.closest("th") ? "表头" : "" })),
  { onSelect: i => search.setActive(i) });
```

- 每个命中在轨道对应位置一枚 12×4px 圆角标记，离边 1px，取 `--mark`；当前命中取 `--mark-current`。悬停加宽到 16px，四周 5px 命中区。
- 悬停卡片：命中前约 30 字、后约 44 字，按词边界截断（中文按 `Intl.Segmenter` 分词），截断处加省略号，命中高亮；位置有帮助时加一个小标签。不写「第 3 / 6 处」之类计数。
- 点击：命中滚到视口 35% 处（约 420ms），并在搜索栏设为当前。关闭搜索时 `setMarks([])`。
- 产品已有高亮色时经 `--theme-mark`、`--theme-mark-current` 注入；没有时 `--mark` 默认取系统 `Mark`。

### 地标刻度

用于有结构的长视图：对话的轮次、文档的标题、信息流的日期。

```js
area.setLandmarks(turns.map(t => ({ el: t.node, title: t.question, detail: t.answerLead, tag: t.hasTable ? `表格 ${t.rows} 行` : "" })));
```

- 每个地标一根 8×3px 刻度，离边 14px，墨色 22%；正在读的那个（视口 30% 线以上的最后一个）55%。
- 静止隐藏，指针进热区或拖动拇指时自上而下逐个淡入（180ms，间隔 30ms，总错峰封顶 300ms）。
- 靠近指针的刻度像程序坞一样伸长：宽 `6 + 20·k^1.6`px，`k = max(0, 1 − |指针 y − 刻度 y| / 100)`，不小于静置的 8px。
- 悬停卡片：对话轮次放问题和回答开头（完整句子，至少 40 字，最多两行），加一个说明回答含什么的标签；标题放标题与首行。不编号。
- 点击：地标滚到距顶 24px。

### 分组位置气泡

按日期、字母或类别分组的长列表，拖动拇指时在拇指旁显示当前分组。

```js
mountScrollArea(el, { group: row => row.closest("[data-group]")?.dataset.group });
```

深色药丸（15px 半粗，9×14px 内距），与拇指中心垂直对齐、随拇指移动，松手后 140ms 淡出。

### 卡片

全页共用一张：宽 330px，16px 内距，`--radius-preview` 圆角，浮面底、发丝边、`--shadow-float`，离滚动条外缘 44px，对着标记垂直居中并留在视口内。立即出现；从一枚标记移到下一枚只换内容。

## 平台与无障碍

- **Windows 高对比**（`forced-colors: active`）：滚动元素还原原生条（`scrollbar-width: auto`），撤下自绘条、卡片与气泡。
- **触屏**（`hover: none` 且 `pointer: coarse`）：没有悬停，交还原生指示器，不挂自绘条和卡片。确需自绘时，只在滚动时显示、加大可拖热区、去掉悬停卡片。
- **减弱动态**：拇指长度缓动、宽度变化、刻度伸长、翻页与跳转全部立即就位；显隐与颜色保留约 80ms 短淡变，与 Quiet UI 全局规则一致，不做 0ms 硬闪。
- **读屏**：滚动条、标记、刻度、卡片与气泡全部 `aria-hidden`；搜索结果和地标由产品自己的搜索与目录承担。
- **原生 App**：用平台自己的指示器与系统设置（macOS `NSScroller` 的 preferred style、iOS `UIScrollView` 指示器、Android 渐隐滚动条），把上限、吸底、标记、地标与气泡做成叠加层。

## 实现约束

- 全页一个 `requestAnimationFrame` 循环：只读 `scrollTop` 与尺寸、只写拇指的 `transform` 与长度。由滚动、尺寸变化、悬停与拖动唤醒，没有缓动、拖动或翻页时停下，不常驻空转。
- `ResizeObserver` 观察滚动元素及其直接子元素，`IntersectionObserver` 让视野外的滚动区不参与循环。
- 程序滚动用 `scrollTo({ behavior: "instant" })`，避开宿主的 `scroll-behavior: smooth` 与逐帧写入打架。
- 不样式化 `::-webkit-scrollbar` 本身，只用 `display: none` 兜底旧版 WebKit，并放在 `forced-colors` 之外。

## 验收

- 系统设为「始终」与「滚动时」各走一遍（Windows 再走一遍）：没有滚动区丢宽度；显隐符合设置；热区下没有点不中的内容。
- 内容只比视口高一点的区域：拇指不超过轨道 40%。
- 比视口高的宽表格：不滚到表底也能横拖；吸住时下面的字清楚可读。
- 搜索标记、地标与气泡指向正确，点击落点准确。
- 深色、减弱动态、高对比、触屏、键盘（PageDown / End / 方向键）滚动逐项核对。
- `verify-ui` 会报告：样式化的 `::-webkit-scrollbar`、在经典条下丢宽度的滚动区、热区盖住内容的滚动区（内距不足 `--scrollbar-hit`）、超出上限的拇指。
