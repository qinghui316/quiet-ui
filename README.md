# Quiet UI

Quiet UI 是一套用于新建、精修和重构界面的设计 Skill。账号设置可以只占一列，逐条校稿可以让队列与详情并置。两页共享文字、表面、焦点与控件行为，各自按任务安排空间。

An Agent Skill for restrained UI design, local refinement and interface revamps. Choose the layout from the task, then apply shared surfaces, controls and interaction behavior.

## 四层设计 / Design layers

| 层 | 解决的问题 |
| --- | --- |
| 任务拓扑 · Layout | 哪些信息必须同时看见？按操作顺序、并置需求与已有导航决定区域和返回路径。 |
| 视觉语法 · Aesthetics | 谁先被读到？以中性明度、双文排版、留白、圆角和局部用色建立主次。 |
| 原子控件与连续性 · Interaction | 同一动作如何操作与返回？字段、分段、选择器、编辑壳和阅读批注可独立接入。 |
| 工程底线 · Verification | 在真实输入与内容下是否成立？复核对比度、焦点、滚动、输入法、触控和卸载。 |

Operate 用于工作台、设置、表单与后台。Read 用于长文、笔记、知识库与脚本。Experience 用于媒体、画布与沉浸创作。制作 UI Video 时，再按目标画幅与帧率安排触发、变化和停驻。

## 使用 / Install

新建界面时先选拓扑，写五行设计契约，再走审美与工程双轨验收。精修已有界面时圈定受影响组件。换壳时先冻结业务真相，用任务证明目标拓扑，验证一个样板页后由用户签收并决定扩面。

```sh
npx skills add qinghui316/quiet-ui
```

## 文件索引 / Contents

| 文件 | 使用时机 |
| --- | --- |
| [SKILL.md](SKILL.md) | 选择入口、表面模式与设计契约 |
| [assets/tokens.css](assets/tokens.css) | 接入浅深主题、度量、状态与动效变量 |
| [references/aesthetic-grammar.md](references/aesthetic-grammar.md) | 选布局拓扑，核对面阶、图标、字阶与密度 |
| [references/patterns.md](references/patterns.md) | 取用六组原子控件的结构、样式和挂载方法 |
| [references/motion-and-continuity.md](references/motion-and-continuity.md) | 校准开合、快速反向、返回及可选视频镜头 |
| [references/craft-floor.md](references/craft-floor.md) | 看整屏与裁切，测合成对比，复走输入和返回 |
| [references/revamp.md](references/revamp.md) | 冻结业务、选择精修或换壳，隔离并验收样板 |
