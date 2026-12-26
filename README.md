# Quiet UI

Quiet UI 是一套产品经理思维驱动的全品类高级克制感前端设计 Skill，用于新建、精修与存量重构。官网首屏可以让一张实物图带出预订决策，高频审核页可以让队列和详情并置。每种界面都先明确用户要做的事，再决定空间、字阶和操作轻重。

An Agent Skill for product-led restrained UI design, UI polish and UI revamp. Use intent, frequency and functional priorities to guide layout, visual hierarchy and interaction.

## 五层设计闭环 / Design workflow

| 层 | 解决的问题 |
| --- | --- |
| 产品分级 · Product priorities | 用户来做什么、多久做一次？按 P0/P1/P2 决定首屏内容、核心路径和渐进披露。 |
| 任务拓扑 · Layout | 哪些信息必须同时看见？按操作顺序、并置需求与已有导航决定区域和返回路径。 |
| 视觉语法 · Aesthetics | 谁先被读到？以明度层次、用色策略、双文排版、留白和圆角建立主次。 |
| 原子交互 · Interaction | 同一动作如何操作与返回？字段、分段、选择器、编辑壳和阅读批注可独立接入。 |
| 双轨验收 · Verification | 首屏能否读懂，实际任务能否走通？看整屏与组件裁切，再复核对比度、焦点、滚动、输入法、触控和卸载。 |

同一页可以组合「立、收、隐」三种注意力节奏。首屏立主张，交易区收拢操作，阅读或作品区把空间让给内容。制作 UI Video 时，再按目标画幅与帧率安排触发、变化和停驻。

## 使用 / Install

新建界面时先按意图、频次和优先级定拓扑，写五行设计契约，再走审美与工程双轨验收。需求模糊、功能未分主次、新建核心界面或整页换壳时，先确认产品优先级。局部精修时圈定受影响组件。换壳时先冻结业务真相、重排优先级并验证一个样板页，由用户签收并决定扩面。

改布局拓扑、常驻区域或主操作路径的结构改版，动手前先出真实源码的改前/改后预览，用户确认后再写代码。一轮改动做完准备交付时：跑 verify-ui 机检、看受影响页截图、走独立终审；用户要求打分/体检时再按评分流程评受影响页面（评分是诊断，不是交付门槛）；复评沿用同一份截图基线，换了评审模型要在交付消息里注明。

```sh
npx skills add qinghui316/quiet-ui
```

也可将整个目录放入客户端的 Agent Skills 目录，或直接打开 `SKILL.md` 按需取用参考。

## 文件索引 / Contents

| 文件 | 使用时机 |
| --- | --- |
| [SKILL.md](SKILL.md) | 拆解产品优先级，选择入口并写设计契约 |
| [assets/tokens.css](assets/tokens.css) | 接入浅深主题、度量、状态与动效变量 |
| [references/aesthetic-grammar.md](references/aesthetic-grammar.md) | 选布局拓扑，核对面阶、图标、字阶与密度；排印底线（标点、换行、截断、字号下限、字体加载）；排布密信息面板与卡片 |
| [references/patterns.md](references/patterns.md) | 取用六组原子控件与事实块的结构、样式和挂载方法 |
| [references/motion-and-continuity.md](references/motion-and-continuity.md) | 校准开合、快速反向、返回、等待分档、悬停意图及可选视频镜头 |
| [references/craft-floor.md](references/craft-floor.md) | 看整屏与裁切，测合成对比，复走输入和返回；按需核对异步队列与 AI 生成内容 |
| [references/revamp.md](references/revamp.md) | 冻结业务、选择精修或换壳，隔离并验收样板；按需启用调参面板与密界面诊断 |
| [references/scrollbars.md](references/scrollbars.md) | 诊断滚动区，接入不占宽度、跟随系统设置的细滚动条；按需加吸底横向条、搜索标记、地标与分组气泡 |
| [assets/scroll-area.css](assets/scroll-area.css) · [assets/scroll-area.js](assets/scroll-area.js) | 共享滚动区组件：原生滚动、自绘细条、一个 rAF 循环 |
| [references/art-direction.md](references/art-direction.md) | 为视觉主导区选主角素材、限定色域并校准视觉稿 |
| [scripts/verify-ui.mjs](scripts/verify-ui.mjs) | 用 Chromium 实测宽窄视口、交互与对比度，输出原尺寸截图 |
| [references/scorecard.md](references/scorecard.md) · [scripts/score-prep.mjs](scripts/score-prep.mjs) · [scripts/score.mjs](scripts/score.mjs) | 按需体检/评分：四维十二项，按清单截图与状态、检查证据、生成评审提示词；机检封顶、两名隔离评审、脚本判达标线与体检线，批量出达标率 |
| [references/finish-review.md](references/finish-review.md) | 按六关独立审查证据，裁决并复判返工结果 |
| [references/pitfalls.md](references/pitfalls.md) | 动手前扫标题：真实项目里反复出现的翻车、原因与做法 |
| [agents/quiet-ui-reviewer.toml](agents/quiet-ui-reviewer.toml) · [agents/quiet-ui-scorer.toml](agents/quiet-ui-scorer.toml) | 配置只读的独立终审与评分子代理 |

例如在仓库根目录运行 `node scripts/verify-ui.mjs --url http://localhost:3000 --out ../ui-review --strict`，可在输出目录查看浅深两态截图与 report.json。

## 致谢 / Acknowledgements

等待分档、悬停意图、AI 流式文字与 Agent 状态、空间稳定原则、连续曲率转角，「把效果参数化交给滑块调」的做法，以及密信息排布的四条原则与诊断报告，参考了 Kubai 的 [Vibe Design Tips](https://vibedesign.tips/)，经改写后并入本 Skill 的规则与 Token 体系。

用色策略与找方向的做法改写自 Paul Bakaus 的 [Impeccable](https://github.com/pbakaus/impeccable)（Apache License 2.0）。没有品牌色时先从参考取色、再选成熟配色的顺序，参考了花叔的 [huashu-design](https://github.com/alchaincyf/huashu-design)。
