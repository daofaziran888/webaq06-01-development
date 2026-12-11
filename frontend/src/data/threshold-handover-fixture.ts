/**
 * 阈值交接视图 — 固定演练场景的种子口径。
 *
 * 场景（2026-09-11 白班 → 交接小时）：
 *   同一监测点 / 同一指标并列登记两条上限依据：
 *     - 既有常规依据：上限 50，白班时段起生效；
 *     - 迟到试用依据：上限 40，交接小时起与常规上限同一小时并存。
 *   白班 14:20 读数 60 已按当时的常规上限 50 核结（旧 60 保留当时配置快照）；
 *   交班前 17:50 登记读数 45 尚未办理：对 50 不超限，对 40 超限。
 *   值班人从原交接单 HD-0911 提交迟到试用签认，二选一：
 *     A. 原检测 45 归试用，按 40 标记预警，证据包实收原 45 依据；
 *     B. 原 45 继续按 50 核结，试用另取一次样，另采超限后才能发试用预警。
 *
 * REPO-0001 为主场景；REPO-0002 为同构二组（沿用仓库 901/902 成对播种约定）。
 */

export interface ThBasisFixture {
  id: 'regular' | 'trial'
  kind: 'regular' | 'trial'
  label: string
  configRowId: number
  code: string
  upper: number
  lower: number
  effectiveFrom: string
  effectiveTo: string
  owner: string
  source: string
  signCode?: string
  signer?: string
  signedAt?: string
}

export interface ThReadingFixture {
  key: string
  rowId: number
  value: number
  at: string
  shift: string
  label: string
  note: string
}

export interface ThScenarioFixture {
  report: string
  handoverRowId: number
  handoverCode: string
  fromAnalyst: string
  toAnalyst: string
  handoverAt: string
  pointName: string
  metricName: string
  regular: ThBasisFixture
  trial: ThBasisFixture
  reading60: ThReadingFixture
  reading45: ThReadingFixture
  alert60RowId: number
  alert60Code: string
  receipt60Body: string
  receipt60Note: string
}

const REGULAR_BODY_NOTE = '白班核结附注：超限读数已电话同步值班经理，台账留痕。'

export const TH_SCENARIO_FIXTURES: ThScenarioFixture[] = [
  {
    report: 'REPO-0001',
    handoverRowId: 901,
    handoverCode: 'HD-0911',
    fromAnalyst: '白班值班·顾白',
    toAnalyst: '周值班',
    handoverAt: '2026-09-11 18:00',
    pointName: '北岭步道临时供电监测点',
    metricName: '供电负载率',
    regular: {
      id: 'regular',
      kind: 'regular',
      label: '既有常规依据（上限 50）',
      configRowId: 911,
      code: 'TH-HD-REG-50',
      upper: 50,
      lower: 0,
      effectiveFrom: '2026-09-11 08:00',
      effectiveTo: '2026-09-12 08:00',
      owner: '配置员·沈规',
      source: '白班一直执行的常规阈值配置，白班按它核结读数 60。',
    },
    trial: {
      id: 'trial',
      kind: 'trial',
      label: '迟到试用依据（上限 40）',
      configRowId: 912,
      code: 'TH-HD-TRIAL-40',
      upper: 40,
      lower: 0,
      effectiveFrom: '2026-09-11 18:00',
      effectiveTo: '2026-09-12 18:00',
      owner: '试用负责人·迟签',
      source: '试用阈值并列登记；迟到的试用签认允许交班前原检测 45 计入 40 试用。',
      signCode: 'SIGN-TRIAL-40-0911',
      signer: '试用负责人·迟签',
      signedAt: '2026-09-11 18:05',
    },
    reading60: {
      key: 'indicator:911',
      rowId: 911,
      value: 60,
      at: '2026-09-11 14:20',
      shift: '白班',
      label: '白班读数 60（原检测来件 IND-20260911-060）',
      note: '白班已按常规上限 50 核结。',
    },
    reading45: {
      key: 'indicator:912',
      rowId: 912,
      value: 45,
      at: '2026-09-11 17:50',
      shift: '交班前',
      label: '交班前读数 45（原检测来件 IND-20260911-045）',
      note: '交班前登记，尚未办理。',
    },
    alert60RowId: 911,
    alert60Code: 'ALERT-20260911-060',
    receipt60Body:
      '<p>白班核结回执：读数 <strong>60</strong> 按当时配置 <strong>TH-HD-REG-50（上限 50）</strong>核对，<strong>60 &gt; 50</strong>，列为一条超限并已核结。</p>' +
      '<blockquote>核对时刻 2026-09-11 14:20，试用上限 40 的适用时段自 18:00 起，当时尚未生效，旧 60 不按 40 追溯。</blockquote>',
    receipt60Note: REGULAR_BODY_NOTE,
  },
  {
    report: 'REPO-0002',
    handoverRowId: 902,
    handoverCode: 'HD-0911',
    fromAnalyst: '白班值班·顾白（二组）',
    toAnalyst: '周值班（二组）',
    handoverAt: '2026-09-11 18:00',
    pointName: '北岭步道临时供电监测点（二组）',
    metricName: '供电负载率（二组）',
    regular: {
      id: 'regular',
      kind: 'regular',
      label: '既有常规依据（上限 50）',
      configRowId: 921,
      code: 'TH-HD-REG-50-2',
      upper: 50,
      lower: 0,
      effectiveFrom: '2026-09-11 08:00',
      effectiveTo: '2026-09-12 08:00',
      owner: '配置员·沈规（二组）',
      source: '二组监测点白班一直执行的常规阈值配置。',
    },
    trial: {
      id: 'trial',
      kind: 'trial',
      label: '迟到试用依据（上限 40）',
      configRowId: 922,
      code: 'TH-HD-TRIAL-40-2',
      upper: 40,
      lower: 0,
      effectiveFrom: '2026-09-11 18:00',
      effectiveTo: '2026-09-12 18:00',
      owner: '试用负责人·迟签（二组）',
      source: '二组试用阈值并列登记，签认规则与一组相同。',
      signCode: 'SIGN-TRIAL-40-0911-2',
      signer: '试用负责人·迟签（二组）',
      signedAt: '2026-09-11 18:05',
    },
    reading60: {
      key: 'indicator:921',
      rowId: 921,
      value: 60,
      at: '2026-09-11 14:20',
      shift: '白班',
      label: '白班读数 60（二组原检测来件 IND-20260911-060-2）',
      note: '白班已按常规上限 50 核结。',
    },
    reading45: {
      key: 'indicator:922',
      rowId: 922,
      value: 45,
      at: '2026-09-11 17:50',
      shift: '交班前',
      label: '交班前读数 45（二组原检测来件 IND-20260911-045-2）',
      note: '交班前登记，尚未办理。',
    },
    alert60RowId: 921,
    alert60Code: 'ALERT-20260911-060-2',
    receipt60Body:
      '<p>二组白班核结回执：读数 <strong>60</strong> 按 <strong>TH-HD-REG-50-2（上限 50）</strong>核对，<strong>60 &gt; 50</strong>，已核结。</p>' +
      '<blockquote>核对时刻 14:20，试用 40 自 18:00 起适用，旧 60 保留当时配置。</blockquote>',
    receipt60Note: '二组白班核结附注：已同步二组值班经理。',
  },
]

export const TH_FIXTURE_BY_REPORT: Map<string, ThScenarioFixture> = new Map(
  TH_SCENARIO_FIXTURES.map((item) => [item.report, item]),
)

export function thFixture(report: string): ThScenarioFixture {
  const fixture = TH_FIXTURE_BY_REPORT.get(report)
  if (!fixture) throw new Error(`阈值交接场景没有登记报告 ${report}`)
  return fixture
}

/** 交接演练持久化键（与 risk-report-desk:entries、risk-report-desk:dossiers 并列）。 */
export const TH_STORE_KEY = 'risk-report-desk:threshold-handover'

/** 交接时刻之后的默认另采时间（下一班）。 */
export const TH_RESAMPLE_AT = '2026-09-11 20:10'
