# Quiet UI

面向新建与存量界面的克制 UI 设计 Skill。适用于工作台、设置与表单、知识库与编辑器、媒体画布、悬浮指令坞及 UI 交互演示。

An Agent Skill for restrained UI design and existing-interface revamps across workbenches, settings and forms, knowledge bases and editors, media canvases, floating command docks, and UI demos.

## 设计原则 / Design principles

- **空间主权 · Stage Sovereignty** 把最好的位置和足够的面积留给当前对象。
- **分层经济性 · Economical Layering** 先用对齐、留白和明度差表达层次。
- **光学克制 · Optical Restraint** 用中性色承托内容，把最高操作对比留给核心动作。
- **精密仪器感与时空连续性 · Instrument Craft & Continuity** 统一控件触感，让状态变化保住对象位置、焦点与返回路径。

## 表面模式 / Surface modes

| 模式 / Mode | 适用场景 / Use |
| --- | --- |
| **Experience** | 创意媒体、画布与作品预览 / Creative media, canvases, and previews |
| **Operate** | 工作台、管理、设置与表单 / Workbenches, admin, settings, and forms |
| **Read** | 文章、脚本、知识库与笔记 / Articles, scripts, knowledge bases, and notes |
| **UI Video** | 突出触发、变化与稳定终态的交互演示 / Interaction demos that show the trigger, transition, and settled state |

## 工作流 / Workflows

- **新建界面 / New UI** 按三步防漂移工作流推进。用现场参考图校准品味 → 写五行设计契约 → 落地并从审美与工程两方面验收。 [Skill 指南](SKILL.md)
- **改造存量界面 / Existing UI** 冻结业务清单与旧页基线 → 在局部精修和换壳重构中选定一条路线 → 减法降噪。换壳重构时先接入 Token 与控件原语，用一个样板页验证，再逐页迁移。 [存量界面改造指南](references/revamp.md)

## 安装 / Install

```sh
npx skills add qinghui316/quiet-ui
```

也可以将整套 Skill 克隆或复制到项目的 `.agents/skills/quiet-ui`，或任意兼容 Agent Skills 的客户端使用的 `skills/quiet-ui` 目录。

You can also clone or copy the full Skill into your project's `.agents/skills/quiet-ui` or your Agent Skills-compatible client's `skills/quiet-ui` directory.

## 目录结构 / Repository contents

| 路径 / Path | 内容 / Contents |
| --- | --- |
| [`SKILL.md`](SKILL.md) | Skill 入口、表面模式与工作流 / Entry point, surface modes, and workflows |
| [`assets/layout-tokens.css`](assets/layout-tokens.css) | 布局与界面样式 Token / Layout and surface tokens |
| [`assets/references/`](assets/references/) | 一套标杆创作工作台的真实测量采样，含 10 张现场参考图与量化数据 `evidence.json`，用于跨产品校准疏密、比例、材质与连续动效。 / Ten reference screenshots and measured data for calibrating density, proportion, surface treatment, and motion continuity across products. |
| [`references/aesthetic-grammar.md`](references/aesthetic-grammar.md) | 审美语法 / Aesthetic grammar |
| [`references/calibration-notes.md`](references/calibration-notes.md) | 现场参考与量测笔记 / Reference images and measurement notes |
| [`references/craft-floor.md`](references/craft-floor.md) | 工程底线与验收 / Engineering standards and review |
| [`references/motion-and-continuity.md`](references/motion-and-continuity.md) | 动效与连续性 / Motion and continuity |
| [`references/patterns.md`](references/patterns.md) | 六组结构范式 / Six UI patterns |
| [`references/revamp.md`](references/revamp.md) | 存量界面改造 / Existing-interface revamp |
