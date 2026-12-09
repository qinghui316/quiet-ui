# 现场参考与量测笔记

这 10 张现场图与[量测数据 evidence.json](../assets/references/evidence.json)来自一套标杆创作工作台的真实采样，可用来跨产品校准疏密、比例、材质与连续动效。
现场样本取自深色界面。浅色配方及异步恢复流程是跨产品设计取值。

尺寸读数以 CSS px 为单位。`rect` 为变换后的外接矩形，布局宽高单独读取。

## 十张现场图

| 参考图 | 打开后看什么 |
| --- | --- |
| [01 · 探索作品流](../assets/references/01-feed-grid.png) | 作品连成主平面，紧凑轨与两排筛选退到边缘 |
| [02 · 图片输入坞](../assets/references/02-image-dock.png) | 聚焦时空坞的留白、参数基线与提交位 |
| [03 · 模型选择浮层](../assets/references/03-params-popover.png) | 实体列表如何靠住触发器，搜索与结果怎样分层 |
| [04 · 视频工作区](../assets/references/04-video-workbench.png) | 首尾参考槽、交换键与编辑区的位置关系 |
| [05 · 时长面板](../assets/references/05-video-duration.png) | 单行滑杆展开时与参数键相接的边 |
| [06 · 详情内接力](../assets/references/06-detail-handoff.png) | 打开编辑时，预览、底坞与检查栏共同保住来源 |
| [07 · 已有生成会话](../assets/references/07-generate-stream.png) | 成组结果和底坞共用一列，历史内容可独立滚动 |
| [08 · 画布 HUD](../assets/references/08-canvas-hud.png) | 视口工具、选区上方的操作和对象下方的编辑面 |
| [09 · 历史详情检查栏](../assets/references/09-history-inspector.png) | 纵向预览让位，右栏保持同一矩形 |
| [10 · 历史多选](../assets/references/10-history-multiselect.png) | 选框与批处理占位，网格几何维持原状 |

后四张的私有内容已遮盖。看原图确认空间关系，再按下表的键取节点尺寸。

## 四档视口与代表截面

| 视口宽 | 探索列数 × 首列宽 | 列距 | 图片坞宽 / 视口占比 |
| ---: | --- | ---: | --- |
| 1707 | 6 × 259 | 2 | 1200 / 70.299% |
| 1280 | 4 × 283 | 2 | 1009.5209 / 78.869% |
| 960 | 3 × 271 | 2 | 776.3438 / 80.869% |
| 740 | 未采 | 未采 | 666 / 90%，舞台右边缘达 770 |

- 探索视口 1707 × 836，网格首屏可见外接面积比 72.543%。轨宽 64，早期展开样本宽 240。过滤壳高 116，两排各 36。
- 首页空坞 `captures` 的 `image-idle` 为 1200 × 158，编辑区高 76；聚焦前后同尺寸。外／内圆角 24／23，内距 16。
  `sticky` 声明底距 20，空闲截图的实际底部间距为 418.1979。桌面最小宽曾量到 622。
- 首页 `dock` 两层外影为 `0 4px 32px / 4%` 与 `0 6px 24px / 3%`，`dockAfter` 有 1px / 8% 内描边。
  登录态 `stateTransitions.dockMaterial` 根与伪元素均无阴影；1.5 DPR 下外框计算为 0.666667px / 8%，内层填充 72%、模糊 80px。
- 模型菜单静态样本约 400 × 419.20，圆角 16；行高 60、圆角 12，菜单外影 `0 8px 56px / 24%`。
  `image-idle.send` 的 `20px/600` 是圆形提交按钮容器的字样式；模型面板为 14px/400，模型参数标签为 12px/450、行高 20。
- 公开详情顶栏高 56，预览区宽 1123.33，右栏宽 440。接力后坞宽 932、高 369.33，预览媒体宽 1023.33 → 563.91。
- 登录态会话记录列宽 1024，结果区和底坞宽 1012；四张 251.5 × 447.1，间距 2，稳定坞高 157.33、底距 24。
- 历史网格 10 列，方格边长 154.53，双排过滤壳高 80。历史编辑坞展开至 932 × 290.07；平铺右栏无自身边线、圆角及阴影。
- 画布 1695 × 824，空区像素 RGB 13/13/13，点阵步长约 18；纹理由渲染层绘制。底 HUD 158 × 36，内线白 4%。
  节点工具条 916 × 40，内键高 32。智能选图面板 801 × 620，六列 124 方格，采样至确认前。

## 全控件状态流转摘要

| `stateTransitions` 键 | 实际覆盖的状态与读数 |
| --- | --- |
| `rail` | 32 方键配 20 图标，透明 → 白 8%，当前项保持软底。提示 56 × 36，右距 4，首个可见采样约在 7ms |
| `filters` | 资产行高 36，选中滑块白 8%，移动 250ms；探索主筛选白 4% / 200ms。两处分别滚 510 / 420 后筛选位置稳定 |
| `ghostParameters` | 高 32，左右内距 8。透明 → 白 8% → 打开白 12%；时长键移入面板后归透明 |
| `dockMaterial` | 登录态 72% 深色纵向渐变叠 80px 背景模糊，外缘承接层次 |
| `referenceSlots` | 固有 48 × 64，双槽内层角度 −8° / +5°，交换键 24 × 40；外层悬停软底 8% → 12%，300ms |
| `submit` | 空态 32 方圆键，底白 16%、箭头白 20%；预填启用样本为 RGB 250 底、RGB 26 图形。两态分开采集 |
| `modelList` | 60 高结果行，悬停与选中都为白 8%，选中独有 16px 勾；搜索高 38，结果区滚动 240 |
| `compactParameters` | 时长面 400 × 95.33，轨 254 × 12，按下拇指外盒稳定；比例面 452.67 × 248，首段高 84 |
| `cards` | 探索内图微放大，登录态会话图保持原尺寸，上角动作键 28；资产网格只显收藏，返回保留作品和筛选 |
| `inlineHandoff` | 历史预览宽 392.73 → 223.56，高 698.2 → 397.46，中心约 655.67；预览 300ms，坞 350ms |
| `canvasHud` | 缩放键 46 × 28，静置透明、悬停白 8%、打开白 12%；节点键高 32，图标 16、悬停 100ms |

## 代表帧与 CSSOM

每组 `t` 使用该次探针的本地毫秒坐标。事件的实测间隔与样式声明的时长分开读取。
矩形顺序是 `[x, y, w, h]`。代表帧只说明采到了什么；缺失的终帧可另查稳定态。

- `motion.feed-hover` 外盒 `t=-4 / 729ms` 同为 `[104,173.8,259,145]`。内图 65ms 开始、81ms 比例 1.00285，目标 1.02，CSS 200ms。
  底层 172ms 仍透明，175ms 开始 200ms linear 淡入；两次结束事件在 277 / 392ms。
- `motion.duration-open` 在 192 / 408ms 记录起止，CSS 200ms。198ms 的 `[821.81,408.8,200,47.67]` 到 762ms 的 `[814.31,408.8,400,95.33]`，同一顶边。
- `motion.model-open` 起止事件为 702 / 877ms，CSS 100ms linear。730 / 870ms 的矩形均为 `[390.66,76.8,400,480]`，仅透明度变化。
- `motion.detail-open` 在 747ms 开始，CSS 400ms；768ms 外壳 `[-56.92,44.63,821.67,397.1]`、比例 .5、透明度 0。独立稳定态见 `detail.shell`。
- `motion.detail-handoff` 在 −2 / 1028ms 采到坞 `[377.67,808.13,496,78.67]`，`matrix(0.5,0,0,0.5,-496,110.133)` 含水平定位。
  1024ms 记录 transform、max-width 与 opacity 起动，CSS 350ms；本探针未采到结束事件。稳定态取 `detail-same-work`，主轴 655.6667 → 655.6615，差 0.0052。
- 参考槽外层 `translateY(-8px) scale(1.125)` 对应 `matrix(1.125,0,0,1.125,0,-8)`。点先缩放再平移，−8px 位移不再乘倍率；内层自身保留倾角。

## 合成亮度与对比

在最终像素上逐通道测量。sRGB 通道除以 255 得 `c`；`c ≤ .04045` 时 `c_lin = c / 12.92`，否则 `c_lin = ((c + .055) / 1.055)^2.4`。
相对亮度 `Y = .2126 R_lin + .7152 G_lin + .0722 B_lin`，对比度 `K = (Y_max + .05) / (Y_min + .05)`。
已知邻面 `Y_b`，向亮处取 `Y_t = K(Y_b + .05) − .05`，向暗处取 `Y_t = (Y_b + .05)/K − .05`。
仅当合成亮度随混合比例线性变化时，才可用端点亮度 `Y_e` 反推 `a = (Y_t − Y_b)/(Y_e − Y_b)`。分母为零或比例超界时换端点或层距。

`color-mix(in srgb, …)` 先对编码后的 sRGB 通道插值，再按上式线性化并求亮度。含透明色时按预乘 alpha 插值，在实际底面合成后再测。
例如不透明黑、白各占 50%，三个 sRGB 通道均为 0.5，线性化后 `Y ≈ 0.214`，对白对比度为 `1.05 / (0.214 + 0.05) ≈ 3.98:1`。最后在浏览器复测实际像素。

## 按键查询证据

在 Skill 根目录加载[原始 JSON](../assets/references/evidence.json)。先选 ID 或键，再打印局部结果；`notMeasured` 和 `source.limits` 记录采样边界。

```python
import json
from pathlib import Path
data = json.loads(Path("assets/references/evidence.json").read_text(encoding="utf-8"))
capture = next(c for c in data["captures"] if c["id"] == "image-idle")
send = next(n for n in capture["nodes"] if n["id"] == "send")
style = {**data["computedDefaults"], **send["computedOverrides"]}
print(style["fontSize"], style["fontWeight"], send["rect"])
print(data["motion"]["duration-open"]["targets"].keys())
```

`derived.responsive` 查列数与坞宽；`workspaceCaptures.historyInspector` 查原态、接力与返回。
用 `stateTransitions.referenceSlots` 查状态差值与 rAF 帧，用 `cssomHighlights.dock` 查样式规则；跨场景数字按各自样本解读。
