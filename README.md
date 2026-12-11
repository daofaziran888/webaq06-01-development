# 风控报告编辑台

编辑风控评估报告，标注风险指标阈值、处置措施与复核结论，生成风控台账。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 报告编辑 | `report` | 报告编辑 | 报告标题、评估对象、报告编号 |
| 指标采集 | `indicator` | 指标采集 | 指标名称、当前数值、预警阈值 |
| 预警信号 | `alert` | 预警信号 | 指标名称、触发阈值、当前状态 |
| 处置措施 | `measure` | 处置措施 | 对应预警、措施内容、执行期限 |
| 复核结论 | `review` | 复核结论 | 报告编号、复核意见、复核日期 |
| 压力测试 | `stress` | 压力测试 | 测试场景、测试参数、模拟结果 |
| 风险分类 | `category` | 风险分类 | 分类名称、风险等级、影响范围 |
| 数据来源 | `source` | 数据来源 | 来源系统、接口地址、更新频率 |
| 阈值配置 | `threshold` | 阈值配置 | 指标名称、下限值、上限值 |
| 历史追溯 | `history` | 历史追溯 | 报告编号、追溯期间、数据快照 |
| 模板库 | `tpl` | 模板库 | 模板名称、适用领域、评价维度 |
| 法规映射 | `regulation` | 法规映射 | 法规名称、适用条款、合规要求 |
| 跟踪整改 | `track` | 跟踪整改 | 报告编号、整改事项、当前进展 |
| 报告发布 | `publish` | 报告发布 | 报告编号、发布范围、发布日期 |
| 归档规则 | `rule` | 归档规则 | 报告类型、保留年限、清除方式 |
| 任务交接 | `handover` | 任务交接 | 报告编号、交出分析师、接手分析师 |
| 管控看板 | `board` | 管控看板 | 看板名称、展示指标、刷新间隔 |
| 审计追踪 | `audit` | 审计追踪 | 追踪编号、操作记录、操作人员 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `risk-report-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 报告证据包

打开报告证据包，选择报告、证据类型及同报告来源。示例报告 REPO-0001 和 REPO-0002 各有配套记录。证据说明支持简单段落与重点。设为公开副本且经复核确认后可进入公开预览，签发生成编号副本，可下载独立 HTML 或归档。本地示例数据和草稿留在浏览器。报告证据包的报告来件登记提供两条示例，可检查并一起登记进复核材料。

## 阈值交接视图

导航「阈值交接视图」（路由 `/threshold-handover`，也可从「阈值配置」「任务交接」页的入口横幅进入）面向跨班次的阈值依据对照与预警待办办理，补齐证据包不承载的配置依据和待办去向：

- 同一监测点（REPO-0001 主场景、REPO-0002 二组同构场景）在「阈值配置」中并列登记两条依据：既有常规上限 **50**（`TH-HD-REG-50`，白班 08:00 起适用）与迟到试用上限 **40**（`TH-HD-TRIAL-40`，交接小时 18:00 起适用，同一小时两条上限都有效）。
- 读数 **60**（白班 14:20）已按当时的常规 50 核结，视图保留当时配置快照，可「核对旧 60 当时的配置」；当前并列检测中 60 对 50、40 会同时列为**两条超限**。
- 交班前 17:50 登记的读数 **45** 未办理：对 50 不超限、对 40 超限。值班人从原交接单 `HD-0911` 提交迟到试用签认，二选一：
  - **方案 A 原检测归试用**：原 45 按 40 标记预警（生成 `alert` 模块记录），可把原 45 的预警依据送入 REPO-0001 报告证据包，再到证据包点「确认材料」；
  - **方案 B 原登记按 50 核结、试用另取一次样**：原 45 回写为「已按常规上限 50 核结」且不产生预警；登记另采读数，只有实际超过 40 后才能按 40 标记试用预警并进入证据包确认。
- 预警待办可点进，显示读数对两份依据的对照与唯一受理归属；同一登记不能同时领取两边资格，也不能仅因试用未到期就拿原 45 办另一笔。签认、标记、送入证据均幂等，重复提交只记一次办理；办理结果回写到视图待办、`indicator` / `alert` / `handover` 共享记录和本地台账。
- 回执正文保留段落、强调（`strong`/`em`）与引文（`blockquote`，经 `src/dossier/content.ts` 白名单消毒）；普通附注按纯字句渲染，不解释标记。
- 场景状态保存在 `risk-report-desk:threshold-handover`，展开的待办保存在 `risk-report-desk:threshold-handover:ui`；视图底部可两步确认重置本班演练（清除工作流动态行与证据条目，恢复播种口径）。领域逻辑与状态机在 `frontend/src/domain/threshold-handover.ts`，场景口径在 `frontend/src/data/threshold-handover-fixture.ts`，配套断言见 `threshold-handover.test.ts`。

## 构建发布与诊断

在 frontend 运行 `npm run release -- RISK-2026-01`。产物在 `frontend/.release/RISK-2026-01/`。部署时仅上传其中的 `public/`，`diagnostics/` 在内部保留。用 `npm run diagnose -- RISK-2026-01 assets/<脚本名>.js <行> <列>` 定位本项目该次构建的脚本位置，行列从 1 开始。生产发布产物与诊断映射应出自同一次命令。
