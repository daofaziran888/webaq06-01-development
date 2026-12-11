/**
 * 阈值交接视图 — 领域逻辑与办理状态机。
 *
 * 业务规则（对应任务交接场景）：
 *   1. 同一监测点并列登记常规上限 50 与试用上限 40；任一读数对每条依据各出一条比对结果，
 *      读数 60 在两条依据下都会列为超限（两条超限）。
 *   2. 白班读数 60 已按当时的常规 50 核结，保留当时配置快照；历史核对只纳入核对时刻
 *      已在适用时段内的依据（试用 40 自交接小时 18:00 起生效，不追溯 14:20 的 60）。
 *   3. 交班前读数 45 未办理：对 50 不超限、对 40 超限。值班人从原交接单 HD-0911
 *      提交迟到试用签认，二选一：
 *        A trial_original   原检测 45 归试用 → 下一班按原检测来件以 40 标记预警，
 *                           证据包可实收原 45 的预警依据；
 *        B regular_resample 原 45 继续按 50 核结（不发预警），试用另取一次样，
 *                           另采读数实际超过 40 后才能标记/确认试用预警。
 *   4. 同一登记的签认、预警标记、证据送入均幂等：重复提交只记一次办理，
 *      原读数的受理归属唯一，不能同时领常规与试用两边资格。
 *   5. 办理结果回写预警待办与既有模块数据（indicator / alert / handover），
 *      实际发出的预警再由报告证据包确认材料。
 */

import { listRows, saveRows } from '@/data/local-store'
import { readDossier, saveDossier, addEvidence } from '@/dossier/records'
import {
  TH_RESAMPLE_AT,
  TH_STORE_KEY,
  TH_SCENARIO_FIXTURES,
  thFixture,
  type ThScenarioFixture,
} from '@/data/threshold-handover-fixture'
import type { EntryRow } from '@/data/types'

// ============================================================
// 类型
// ============================================================

export type ThBasisId = 'regular' | 'trial'
export type SignoffChoice = 'trial_original' | 'regular_resample'

export interface ThBasis {
  id: ThBasisId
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

export type ThDetectionKind = 'original60' | 'original45' | 'resample'

export interface ThDetection {
  key: string
  rowId: number
  value: number
  at: string
  shift: string
  label: string
  note: string
  kind: ThDetectionKind
  parentKey?: string
  thDynamic?: boolean
}

export type ThTodoState =
  | 'closed_day' // 白班已核结（60）
  | 'open_unhandled' // 45 尚未办理
  | 'await_mark' // 签认 A：原 45 待下一班按 40 标记
  | 'settled_regular' // 签认 B：原 45 已按 50 核结
  | 'await_mark_resample' // 另采读数已超限，待标记试用预警
  | 'normal_resample' // 另采读数未超 40，不能发预警
  | 'marked' // 已按试用 40 实际发出预警

export interface ThTodo {
  key: string
  detectionKey: string
  title: string
  value: number
  basisId: ThBasisId
  state: ThTodoState
  owner: 'none' | 'regular' | 'trial'
  handlingCount: number
  alertId?: number
  alertCode?: string
  evidenceSectionId?: string
  evidenceSentAt?: string
  result: string
  updatedAt?: string
}

export interface ThSignoff {
  id: string
  registrationKey: string
  choice: SignoffChoice
  actor: string
  at: string
  body: string
  note: string
  receiptId: string
}

export type ThHandlingKind =
  | 'signoff'
  | 'settle_regular'
  | 'register_resample'
  | 'mark_alert'
  | 'send_evidence'

export interface ThHandling {
  id: string
  at: string
  kind: ThHandlingKind
  registrationKey: string
  todoKey: string
  count: number
  message: string
  alertId?: number
  receiptId?: string
}

export interface ThReceipt {
  id: string
  at: string
  title: string
  body: string
  note: string
  refKey: string
  kind: 'day_settlement' | 'signoff' | 'mark_alert'
}

export interface ThEvent {
  at: string
  text: string
}

export interface ThScenarioState {
  report: string
  handoverRowId: number
  handoverCode: string
  fromAnalyst: string
  toAnalyst: string
  handoverAt: string
  pointName: string
  metricName: string
  bases: ThBasis[]
  detections: ThDetection[]
  todos: ThTodo[]
  signoffs: ThSignoff[]
  handlings: ThHandling[]
  receipts: ThReceipt[]
  events: ThEvent[]
  evidenceSectionIds: string[]
  sequence: number
}

export interface ThStore {
  version: 1
  scenarios: Record<string, ThScenarioState>
}

export interface ActionOutcome {
  ok: boolean
  message: string
  duplicate?: boolean
  state: ThScenarioState
}

// ============================================================
// 纯计算：阈值比对与适用时段
// ============================================================

export interface BasisComparison {
  basisId: ThBasisId
  code: string
  label: string
  upper: number
  lower: number
  value: number
  breachedUpper: boolean
  breachedLower: boolean
  breached: boolean
  reason: string
}

export function compareReadingToBasis(value: number, basis: ThBasis): BasisComparison {
  const breachedUpper = value > basis.upper
  const breachedLower = value < basis.lower
  const breached = breachedUpper || breachedLower
  const reason = breached
    ? breachedUpper
      ? `读数 ${value} 超过${basis.kind === 'trial' ? '试用' : '常规'}上限 ${basis.upper}（${basis.code}）`
      : `读数 ${value} 低于下限 ${basis.lower}`
    : `读数 ${value} 在 [${basis.lower}, ${basis.upper}] 内，未超限`
  return {
    basisId: basis.id,
    code: basis.code,
    label: basis.label,
    upper: basis.upper,
    lower: basis.lower,
    value,
    breachedUpper,
    breachedLower,
    breached,
    reason,
  }
}

/** 同一读数对并列登记的全部依据各出一条比对（60 对 50/40 → 两条超限）。 */
export function evaluateParallel(value: number, bases: ThBasis[]): BasisComparison[] {
  return bases.map((basis) => compareReadingToBasis(value, basis))
}

/** 时间字符串均为 YYYY-MM-DD HH:mm，可按字典序比较。 */
export function isWithinPeriod(at: string, basis: ThBasis): boolean {
  return at >= basis.effectiveFrom && at <= basis.effectiveTo
}

export interface HistoricalCheck {
  at: string
  value: number
  applicableBases: ThBasis[]
  comparisons: BasisComparison[]
  breachCount: number
  conclusion: string
  snapshot: { code: string; upper: number; basisId: ThBasisId } | null
}

/** 旧读数核对当时配置：只纳入核对时刻处于适用时段的依据。 */
export function checkHistoricalConfig(
  detection: ThDetection,
  bases: ThBasis[],
): HistoricalCheck {
  const applicableBases = bases.filter((basis) => isWithinPeriod(detection.at, basis))
  const comparisons = evaluateParallel(detection.value, applicableBases)
  const breachCount = comparisons.filter((item) => item.breached).length
  const regular = applicableBases.find((basis) => basis.id === 'regular')
  const snapshot = regular
    ? { code: regular.code, upper: regular.upper, basisId: regular.id }
    : null
  const conclusion = snapshot
    ? `${detection.at} 核对时仅「${regular?.label}」在适用时段内；读数 ${detection.value} 对上限 ${snapshot.upper} 为${breachCount > 0 ? '超限' : '未超限'}，白班核结留痕与当时配置一致。`
    : `${detection.at} 核对时没有处于适用时段的依据。`
  return { at: detection.at, value: detection.value, applicableBases, comparisons, breachCount, conclusion, snapshot }
}

/** 交接小时（两份依据同一小时都有效）下对某读数的对照。 */
export function checkAtHandover(value: number, state: ThScenarioState): BasisComparison[] {
  return evaluateParallel(value, state.bases.filter((basis) => isWithinPeriod(state.handoverAt, basis)))
}

// ============================================================
// 初始状态（由固定场景口径播种）
// ============================================================

function basisFromFixture(basis: ThScenarioFixture['regular']): ThBasis {
  return { ...basis }
}

export function createInitialState(fixture: ThScenarioFixture): ThScenarioState {
  const regular = basisFromFixture(fixture.regular)
  const trial = basisFromFixture(fixture.trial)
  const d60: ThDetection = { ...fixture.reading60, kind: 'original60' }
  const d45: ThDetection = { ...fixture.reading45, kind: 'original45' }

  const todo60: ThTodo = {
    key: `todo-${d60.key}`,
    detectionKey: d60.key,
    title: `预警待办 · 读数 60（${fixture.reading60.shift}已核结）`,
    value: d60.value,
    basisId: 'regular',
    state: 'closed_day',
    owner: 'regular',
    handlingCount: 1,
    alertId: fixture.alert60RowId,
    alertCode: fixture.alert60Code,
    result: `白班 ${d60.at} 已按当时常规配置 ${regular.code}（上限 ${regular.upper}）核结：60 > 50，超限一条，预警 ${fixture.alert60Code} 已发出。`,
    updatedAt: d60.at,
  }
  const todo45: ThTodo = {
    key: `todo-${d45.key}`,
    detectionKey: d45.key,
    title: `预警待办 · 原检测读数 45（交班前登记，未办理）`,
    value: d45.value,
    basisId: 'trial',
    state: 'open_unhandled',
    owner: 'none',
    handlingCount: 0,
    result: '尚未办理：对常规上限 50 不超限，对试用上限 40 超限；等待值班人从交接单提交迟到试用签认。',
    updatedAt: fixture.handoverAt,
  }

  const receipt60: ThReceipt = {
    id: 'RC-DAY-60',
    at: d60.at,
    title: '白班读数 60 核结回执（当时配置）',
    body: fixture.receipt60Body,
    note: fixture.receipt60Note,
    refKey: d60.key,
    kind: 'day_settlement',
  }

  return {
    report: fixture.report,
    handoverRowId: fixture.handoverRowId,
    handoverCode: fixture.handoverCode,
    fromAnalyst: fixture.fromAnalyst,
    toAnalyst: fixture.toAnalyst,
    handoverAt: fixture.handoverAt,
    pointName: fixture.pointName,
    metricName: fixture.metricName,
    bases: [regular, trial],
    detections: [d60, d45],
    todos: [todo60, todo45],
    signoffs: [],
    handlings: [],
    receipts: [receipt60],
    events: [
      { at: d60.at, text: `白班按常规上限 50（${regular.code}）核结读数 60，发出预警 ${fixture.alert60Code}。` },
      { at: d45.at, text: `交班前登记原检测读数 45（${d45.label}），尚未办理。` },
      { at: fixture.handoverAt, text: `交接单 ${fixture.handoverCode} 交接班人 ${fixture.toAnalyst}；常规 50 与试用 40 在同一小时均有效。` },
      { at: fixture.trial.signedAt ?? fixture.handoverAt, text: `收到迟到试用签认 ${fixture.trial.signCode}，允许对原检测 45 的去向作出二选一办理。` },
    ],
    evidenceSectionIds: [],
    sequence: 1,
  }
}

export function createInitialStore(): ThStore {
  const scenarios: Record<string, ThScenarioState> = {}
  for (const fixture of TH_SCENARIO_FIXTURES) {
    scenarios[fixture.report] = createInitialState(fixture)
  }
  return { version: 1, scenarios }
}

// ============================================================
// 持久化（独立键，与证据包 dossier 同级；每次读取以磁盘为准）
// ============================================================

function readStore(): ThStore {
  try {
    const raw = localStorage.getItem(TH_STORE_KEY)
    if (!raw) {
      const store = createInitialStore()
      writeStore(store)
      return store
    }
    const parsed = JSON.parse(raw) as ThStore
    if (!parsed || parsed.version !== 1 || typeof parsed.scenarios !== 'object' || !parsed.scenarios) {
      const store = createInitialStore()
      writeStore(store)
      return store
    }
    // 补齐后续新增的场景报告（向前兼容）。
    for (const fixture of TH_SCENARIO_FIXTURES) {
      if (!parsed.scenarios[fixture.report]) parsed.scenarios[fixture.report] = createInitialState(fixture)
    }
    return parsed
  } catch {
    const store = createInitialStore()
    writeStore(store)
    return store
  }
}

function writeStore(store: ThStore): void {
  localStorage.setItem(TH_STORE_KEY, JSON.stringify(store))
}

export function loadScenario(report: string): ThScenarioState {
  const store = readStore()
  const state = store.scenarios[report]
  if (!state) throw new Error(`没有报告 ${report} 的阈值交接场景`)
  return state
}

/** 仅供测试 / 重置：清空演练存储。 */
export function resetHandoverStore(): ThStore {
  const store = createInitialStore()
  writeStore(store)
  return store
}

// ============================================================
// 工具
// ============================================================

function nextSequence(state: ThScenarioState): number {
  state.sequence += 1
  return state.sequence
}

function id(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(4, '0')}`
}

function datePart(at: string): string {
  return at.slice(0, 10)
}

function appendEvent(state: ThScenarioState, at: string, text: string): void {
  state.events.push({ at, text })
}

function findDetection(state: ThScenarioState, key: string): ThDetection | undefined {
  return state.detections.find((item) => item.key === key)
}

function findTodoByDetection(state: ThScenarioState, detectionKey: string): ThTodo | undefined {
  return state.todos.find((todo) => todo.detectionKey === detectionKey)
}

function nextModuleRowId(key: string): number {
  const rows = listRows(key)
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

function upsertModuleRow(key: string, row: EntryRow): void {
  const rows = listRows(key)
  const index = rows.findIndex((item) => Number(item.id) === Number(row.id))
  if (index >= 0) rows[index] = row
  else rows.push(row)
  saveRows(key, rows)
}

function appendHandoverRemark(state: ThScenarioState, signoff: ThSignoff, text: string): void {
  const rows = listRows('handover')
  const index = rows.findIndex((row) => Number(row.id) === state.handoverRowId)
  if (index < 0) return
  const current = String(rows[index]['备注'] ?? '')
  const merged = current.includes(text) ? current : `${current || '—'}；${text}`
  upsertModuleRow('handover', {
    ...rows[index],
    '备注': merged,
    '阈值签认去向': signoff.choice,
    '阈值签认编号': signoff.id,
    '阈值签认时间': signoff.at,
  })
}

/** 签认回执正文模板：保留段落、强调与引文标记（渲染时再经白名单消毒）。 */
export function signoffReceiptBody(choice: SignoffChoice, state: ThScenarioState): string {
  const d45 = state.detections.find((item) => item.kind === 'original45')!
  const regular = state.bases.find((b) => b.id === 'regular')!
  const trial = state.bases.find((b) => b.id === 'trial')!
  if (choice === 'trial_original') {
    return (
      `<p>交接签认回执：原检测来件 <strong>${d45.label}</strong> 的读数 <strong>${d45.value}</strong>，` +
      `依迟到试用签认 <strong>${trial.signCode ?? trial.code}</strong> 计入试用依据 <strong>${trial.code}（上限 ${trial.upper}）</strong>。</p>` +
      `<blockquote>原读数 ${d45.value} &gt; 试用上限 ${trial.upper}，下一班按原检测来件以 40 标记预警；` +
      `常规依据 ${regular.code}（上限 ${regular.upper}）在同一小时继续有效，交班时不再重选阈值。</blockquote>`
    )
  }
  return (
    `<p>交接签认回执：原检测来件 <strong>${d45.label}</strong> 的读数 <strong>${d45.value}</strong>，` +
    `继续按既有常规依据 <strong>${regular.code}（上限 ${regular.upper}）</strong> 核结：${d45.value} ≤ ${regular.upper}，不构成超限。</p>` +
    `<blockquote>试用依据 ${trial.code}（上限 ${trial.upper}）另起一次采样；本次签认不确认任何已发预警，` +
    `只有实际另采读数超过 ${trial.upper} 后，才能标记并确认试用预警。</blockquote>`
  )
}

function markReceiptBody(state: ThScenarioState, todo: ThTodo, detection: ThDetection, alertCode: string): string {
  const trial = state.bases.find((b) => b.id === 'trial')!
  const origin = detection.kind === 'resample'
    ? `另采样本 ${detection.label}（关联原登记 ${state.detections.find((d) => d.kind === 'original45')?.rowId}）`
    : `原检测来件 ${detection.label}`
  return (
    `<p>预警办理回执：${origin} 读数 <strong>${detection.value}</strong>，按试用依据 <strong>${trial.code}（上限 ${trial.upper}）</strong>核对，` +
    `<strong>${detection.value} &gt; ${trial.upper}</strong>，已实际发出预警 <strong>${alertCode}</strong>（待报告证据包确认材料）。</p>` +
    `<blockquote>本预警的依据登记为「${todo.owner === 'trial' ? '试用受理' : ''}」唯一归属；同一登记不会再领另一侧资格。</blockquote>`
  )
}

// ============================================================
// 动作 1：值班人从原交接单提交迟到试用签认（二选一，幂等）
// ============================================================

export interface SignoffInput {
  report: string
  choice: SignoffChoice
  actor?: string
  /** 回执正文（可含段落/强调/引文标记）；留空使用标准模板。 */
  body?: string
  /** 普通附注：纯字句，不解释标记。 */
  note?: string
  at?: string
}

export function submitSignoff(input: SignoffInput): ActionOutcome {
  const store = readStore()
  const state = store.scenarios[input.report]
  if (!state) throw new Error(`没有报告 ${input.report} 的阈值交接场景`)
  const fixture = thFixture(input.report)
  const d45 = state.detections.find((item) => item.kind === 'original45')
  if (!d45) throw new Error('场景缺少交班前读数 45 的原检测登记')
  const todo45 = findTodoByDetection(state, d45.key)
  if (!todo45) throw new Error('预警待办缺少原读数 45')

  // 幂等：同一登记已提交过签认，重复提交只记一次，原样返回既有回执。
  const existing = state.signoffs.find((item) => item.registrationKey === d45.key)
  if (existing) {
    return {
      ok: true,
      duplicate: true,
      message: `同一登记 ${d45.rowId} 的签认已提交（回执 ${existing.receiptId}，去向：${
        existing.choice === 'trial_original' ? '原检测归试用（上限 40）' : '原 45 按常规 50 核结、试用另采样'
      }），本次重复提交只记一次办理。`,
      state,
    }
  }

  if (input.choice !== 'trial_original' && input.choice !== 'regular_resample') {
    return { ok: false, message: '请选择签认去向：原检测计入试用 40，或原登记按 50 核结并为试用另采样。', state }
  }

  const at = input.at ?? state.handoverAt
  const actor = input.actor?.trim() || state.fromAnalyst
  const body = input.body && input.body.trim() ? input.body : signoffReceiptBody(input.choice, state)
  const note = (input.note ?? '').trim()

  const seq = nextSequence(state)
  const signoffId = id('SIG', seq)
  const receiptId = id('RC', seq)
  const signoff: ThSignoff = {
    id: signoffId,
    registrationKey: d45.key,
    choice: input.choice,
    actor,
    at,
    body,
    note,
    receiptId,
  }
  state.signoffs.push(signoff)
  state.receipts.push({
    id: receiptId,
    at,
    title: `交接签认回执 · ${input.choice === 'trial_original' ? '原检测 45 归试用' : '原 45 按 50 核结 + 试用另采样'}`,
    body,
    note,
    refKey: d45.key,
    kind: 'signoff',
  })
  state.handlings.push({
    id: id('HDL', nextSequence(state)),
    at,
    kind: 'signoff',
    registrationKey: d45.key,
    todoKey: todo45.key,
    count: 1,
    message: `值班人 ${actor} 从原交接单 ${state.handoverCode} 提交签认 ${signoffId}：${
      input.choice === 'trial_original' ? '原检测 45 计入试用上限 40' : '原登记 45 按常规上限 50 核结，试用另取一次样'
    }`,
    receiptId,
  })

  if (input.choice === 'trial_original') {
    todo45.owner = 'trial'
    todo45.basisId = 'trial'
    todo45.state = 'await_mark'
    todo45.updatedAt = at
    todo45.result = '签认已受理：原读数 45 唯一归试用（上限 40）。下一班在原检测来件上执行「按 40 标记预警」，不得再按常规 50 另办。'
    appendEvent(state, at, `签认 ${signoffId}：原检测 45 归试用，待下一班按 40 标记预警。`)
  } else {
    // 方案 B：提交即把原 45 按常规 50 核结（45 ≤ 50，不超限），且不得生成已发预警。
    todo45.owner = 'regular'
    todo45.basisId = 'regular'
    todo45.state = 'settled_regular'
    todo45.handlingCount = 1
    todo45.updatedAt = at
    todo45.result = '签认已受理：原读数 45 按常规上限 50 核结（45 ≤ 50，未超限）；该登记不再具备试用资格，试用须以实际另采且超过 40 的样本办理。'
    state.handlings.push({
      id: id('HDL', nextSequence(state)),
      at,
      kind: 'settle_regular',
      registrationKey: d45.key,
      todoKey: todo45.key,
      count: 1,
      message: `原检测 ${d45.rowId} 读数 45 按常规 ${fixture.regular.code}（上限 50）核结，未超限，未发出预警。`,
    })
    // 回写指标采集原登记。
    const indicatorRows = listRows('indicator')
    const idx = indicatorRows.findIndex((row) => Number(row.id) === d45.rowId)
    if (idx >= 0) {
      const updated: EntryRow = {
        ...indicatorRows[idx],
        '办理状态': '已按常规上限50核结（45≤50，未超限）',
        '受理去向': 'regular-50',
        '签认编号': signoffId,
        '办理时间': at,
      }
      indicatorRows[idx] = updated
      saveRows('indicator', indicatorRows)
    }
    appendEvent(state, at, `签认 ${signoffId}：原 45 按常规 50 核结；试用另起采样，本次提交不确认已发预警。`)
  }

  appendHandoverRemark(state, signoff, `阈值交接签认 ${signoffId}：${
    input.choice === 'trial_original' ? '原检测45归试用（上限40）' : '原45按常规50核结，试用另采样'
  }`)
  writeStore(store)

  return {
    ok: true,
    message: input.choice === 'trial_original'
      ? '签认已提交并记入回执：原检测 45 归试用（上限 40）。请下一班在预警待办的原检测来件上标记预警。'
      : '签认已提交：原 45 已按常规上限 50 核结（未超限）；请登记试用另采读数，实际超过 40 后才能标记试用预警。',
    state,
  }
}

// ============================================================
// 动作 2（方案 B）：登记试用另采样本（同一签认只允许一次另采，幂等）
// ============================================================

export interface ResampleInput {
  report: string
  value: number | string
  actor?: string
  at?: string
}

export function registerResample(input: ResampleInput): ActionOutcome {
  const store = readStore()
  const state = store.scenarios[input.report]
  if (!state) throw new Error(`没有报告 ${input.report} 的阈值交接场景`)
  const d45 = state.detections.find((item) => item.kind === 'original45')!
  const signoff = state.signoffs.find((item) => item.registrationKey === d45.key)
  if (!signoff || signoff.choice !== 'regular_resample') {
    return { ok: false, message: '请先从交接单提交「原 45 按 50 核结、试用另取一次样」的签认。', state }
  }

  const existing = state.detections.find((item) => item.kind === 'resample' && item.parentKey === d45.key)
  if (existing) {
    const todo = findTodoByDetection(state, existing.key)
    return {
      ok: true,
      duplicate: true,
      message: `试用另采样本已登记（读数 ${existing.value}，来件 ${existing.rowId}），同一签认只另取一次样，重复登记只记一次。`,
      state,
    }
  }

  const value = typeof input.value === 'number' ? input.value : Number.parseFloat(String(input.value).trim())
  if (!Number.isFinite(value)) {
    return { ok: false, message: '请填写有效的另采读数（数值）。', state }
  }
  const at = input.at ?? TH_RESAMPLE_AT
  const actor = input.actor?.trim() || state.toAnalyst
  const trial = state.bases.find((b) => b.id === 'trial')!
  const breached = value > trial.upper

  const rowId = nextModuleRowId('indicator')
  const code = `IND-20260911-RS-${rowId}`
  const row: EntryRow = {
    id: rowId,
    status: breached ? '拟稿' : '已核准',
    pending: !breached,
    abnormal: breached,
    '指标名称': state.metricName,
    '当前数值': String(value),
    '预警阈值': `试用上限${trial.upper}（${trial.code}）`,
    '报告编号': state.report,
    '报告标识': state.pointName,
    '经手分析师': actor,
    '登记日期': datePart(at),
    '备注': `方案 B 试用另采样本 ${code}，关联原登记 ${d45.rowId}（读数 45 已按常规 50 核结）；${
      breached ? `另采读数 ${value} 超过试用上限 ${trial.upper}，可标记试用预警。` : `另采读数 ${value} 未超过试用上限 ${trial.upper}，不发试用预警。`
    }`,
    '监测点': state.pointName,
    '读数时间': at,
    '班次': '下一班·试用另采',
    '办理状态': breached ? '另采超限，待标记试用预警' : '另采未超限',
    '来源': '试用另起采样',
    '关联原登记id': String(d45.rowId),
    '受理去向': 'trial-resample',
    '阈值签认编号': signoff.id,
    'thScenario': state.report,
    'thDynamic': true,
  }
  upsertModuleRow('indicator', row)

  const detection: ThDetection = {
    key: `indicator:${rowId}`,
    rowId,
    value,
    at,
    shift: '下一班·试用另采',
    label: `试用另采读数 ${value}（来件 ${code}）`,
    note: '方案 B 为试用另取的一次样，不占用原 45 的资格。',
    kind: 'resample',
    parentKey: d45.key,
    thDynamic: true,
  }
  state.detections.push(detection)
  const todo: ThTodo = {
    key: `todo-${detection.key}`,
    detectionKey: detection.key,
    title: `预警待办 · 试用另采读数 ${value}（关联原 45）`,
    value,
    basisId: 'trial',
    state: breached ? 'await_mark_resample' : 'normal_resample',
    owner: 'trial',
    handlingCount: 0,
    result: breached
      ? `另采读数 ${value} > 试用上限 ${trial.upper}，已满足标记条件，可按 40 发出试用预警。`
      : `另采读数 ${value} ≤ 试用上限 ${trial.upper}，未超限；本次不能确认试用预警。`,
    updatedAt: at,
  }
  state.todos.push(todo)
  state.handlings.push({
    id: id('HDL', nextSequence(state)),
    at,
    kind: 'register_resample',
    registrationKey: detection.key,
    todoKey: todo.key,
    count: 1,
    message: `登记试用另采样本 ${code} 读数 ${value}，对上限 ${trial.upper}：${breached ? '超限' : '未超限'}。`,
  })
  appendEvent(state, at, `登记试用另采读数 ${value}（来件 ${code}）：${breached ? '超过 40，待标记预警' : '未超过 40，不发预警'}。`)
  writeStore(store)

  return {
    ok: true,
    message: breached
      ? `另采读数 ${value} 已超过试用上限 40，可在该待办上按 40 标记试用预警。`
      : `另采读数 ${value} 未超过试用上限 40，不能标记或确认试用预警。`,
    state,
  }
}

// ============================================================
// 动作 3：下一班在预警待办（原检测来件 / 另采样本）上标记预警
// ============================================================

export interface MarkWarningInput {
  report: string
  todoKey: string
  actor?: string
  at?: string
}

export function markWarning(input: MarkWarningInput): ActionOutcome {
  const store = readStore()
  const state = store.scenarios[input.report]
  if (!state) throw new Error(`没有报告 ${input.report} 的阈值交接场景`)
  const todo = state.todos.find((item) => item.key === input.todoKey)
  if (!todo) return { ok: false, message: '预警待办不存在或已被移除。', state }
  const detection = findDetection(state, todo.detectionKey)
  if (!detection) return { ok: false, message: '待办对应的检测登记不存在。', state }

  // 幂等：同一待办重复标记只记一次办理，返回既有预警。
  if (todo.handlingCount > 0 && todo.alertId) {
    return {
      ok: true,
      duplicate: true,
      message: `该待办已办理过预警标记（预警编号 ${todo.alertCode ?? todo.alertId}），重复提交只记一次办理，未重复发预警。`,
      state,
    }
  }

  if (todo.state === 'closed_day') {
    return { ok: false, message: `读数 ${detection.value} 已由白班按常规 50 核结（${todo.alertCode}），不能重复标记。`, state }
  }
  if (todo.state === 'open_unhandled') {
    return { ok: false, message: '签认尚未从交接单提交，不能先标记预警；请值班人先完成签认去向办理。', state }
  }
  // 关键资格互斥：原 45 已归常规 50 受理（方案 B），禁止拿原 45 再领试用资格，
  // 也不能仅因试用尚未到期就对原登记办另一笔。
  if (detection.kind === 'original45' && todo.owner === 'regular') {
    return {
      ok: false,
      message: `原读数 45 已归常规上限 50 核结受理，同一登记不能同时领取两边资格；试用预警只能针对实际另采且超过 40 的样本办理。`,
      state,
    }
  }
  if (todo.state === 'settled_regular') {
    return { ok: false, message: '该原检测已按常规 50 核结，不产生预警。', state }
  }
  if (todo.state === 'normal_resample') {
    const trial = state.bases.find((b) => b.id === 'trial')!
    return { ok: false, message: `另采读数 ${detection.value} 未超过试用上限 ${trial.upper}，不能标记试用预警。`, state }
  }
  if (todo.state !== 'await_mark' && todo.state !== 'await_mark_resample') {
    return { ok: false, message: `当前待办状态「${todo.state}」不允许标记预警。`, state }
  }

  const basis = state.bases.find((b) => b.id === todo.basisId) ?? state.bases.find((b) => b.id === 'trial')!
  const comparison = compareReadingToBasis(detection.value, basis)
  if (!comparison.breached) {
    return { ok: false, message: comparison.reason + '，不能标记预警。', state }
  }

  const markedAt = input.at ?? (detection.kind === 'resample' ? detection.at : '2026-09-11 19:10')
  const actor = input.actor?.trim() || state.toAnalyst

  const alertRowId = nextModuleRowId('alert')
  const alertCode = `ALERT-20260911-${String(alertRowId).padStart(3, '0')}`
  const alertRow: EntryRow = {
    id: alertRowId,
    status: '已核准',
    pending: false,
    abnormal: true,
    '指标名称': state.metricName,
    '触发阈值': `${basis.kind === 'trial' ? '试用' : '常规'}上限 ${basis.upper}（${basis.code}）`,
    '当前状态': `已发出·待报告证据包确认材料（读数 ${detection.value}）`,
    '报告编号': state.report,
    '报告标识': state.pointName,
    '经手分析师': actor,
    '登记日期': datePart(markedAt),
    '备注':
      `阈值交接视图标记：${detection.label}，读数 ${detection.value} 超过 ${basis.code} 上限 ${basis.upper}，实际发出预警 ${alertCode}。` +
      `受理归属：${todo.owner === 'trial' ? '试用侧唯一受理' : '常规侧'}；原检测 key=${detection.key}；交接单 ${state.handoverCode}。`,
    '监测点': state.pointName,
    '预警编号': alertCode,
    '来源登记id': String(detection.rowId),
    '来源检测key': detection.key,
    '受理分支': todo.owner,
    '依据编号': basis.code,
    '标记时间': markedAt,
    'thScenario': state.report,
    'thDynamic': true,
  }
  upsertModuleRow('alert', alertRow)

  const seq = nextSequence(state)
  const receiptId = id('RC', seq)
  todo.state = 'marked'
  todo.handlingCount = 1
  todo.alertId = alertRowId
  todo.alertCode = alertCode
  todo.updatedAt = markedAt
  todo.result = `已按 ${basis.code}（上限 ${basis.upper}）标记并实际发出预警 ${alertCode}；请到报告证据包确认材料，办理结果已回写本待办。`

  state.receipts.push({
    id: receiptId,
    at: markedAt,
    title: `预警标记回执 · ${alertCode}`,
    body: markReceiptBody(state, todo, detection, alertCode),
    note: '',
    refKey: todo.detectionKey,
    kind: 'mark_alert',
  })
  state.handlings.push({
    id: id('HDL', nextSequence(state)),
    at: markedAt,
    kind: 'mark_alert',
    registrationKey: detection.key,
    todoKey: todo.key,
    count: 1,
    message: `按 ${basis.code} 上限 ${basis.upper} 对 ${detection.key} 标记预警，生成 ${alertCode}（alert#${alertRowId}）。`,
    alertId: alertRowId,
    receiptId,
  })
  appendEvent(state, markedAt, `预警 ${alertCode} 已发出：${detection.label} 对 ${basis.code} 上限 ${basis.upper} 超限。`)
  writeStore(store)

  return {
    ok: true,
    message: `预警 ${alertCode} 已按上限 ${basis.upper} 标记并实际发出。请打开报告证据包（${state.report}）对该预警材料点「确认材料」。`,
    state,
  }
}

// ============================================================
// 动作 4：把实际发出的预警依据送入报告证据包（仍由证据包点确认）
// ============================================================

export interface SendEvidenceOutcome extends ActionOutcome {
  sectionId?: string
}

export function sendWarningToDossier(report: string, todoKey: string): SendEvidenceOutcome {
  const store = readStore()
  const state = store.scenarios[report]
  if (!state) throw new Error(`没有报告 ${report} 的阈值交接场景`)
  const todo = state.todos.find((item) => item.key === todoKey)
  if (!todo || !todo.alertId) return { ok: false, message: '该待办还没有实际发出的预警，不能送入证据包。', state }

  const dossier = readDossier(report)
  const existingSection = dossier.sectionList.find(
    (section) => section.kind === 'alert' && Number(section.source) === Number(todo.alertId),
  )
  if (todo.evidenceSectionId || existingSection) {
    todo.evidenceSectionId = todo.evidenceSectionId ?? existingSection?.id
    writeStore(store)
    return {
      ok: true,
      duplicate: true,
      sectionId: todo.evidenceSectionId,
      message: '该预警依据已在报告证据包复核队列中，请勿重复送入；请到证据包点「确认材料」。',
      state,
    }
  }

  const alertRow = listRows('alert').find((row) => Number(row.id) === Number(todo.alertId))
  if (!alertRow) return { ok: false, message: '预警信号记录丢失，无法送入证据包。', state }
  const detection = findDetection(state, todo.detectionKey)
  const basis = state.bases.find((b) => b.id === todo.basisId) ?? state.bases[1]
  const body =
    `<p>阈值交接预警依据：${state.pointName} · ${state.metricName}，` +
    `检测读数 <strong>${detection?.value ?? todo.value}</strong>，${basis.kind === 'trial' ? '试用' : '常规'}阈值 ` +
    `<strong>${basis.code} 上限 ${basis.upper}</strong>，读数超限并已实际发出预警 <strong>${todo.alertCode}</strong>。</p>` +
    `<blockquote>依据来源：${detection?.label ?? todo.title}；交接单 ${state.handoverCode}；受理归属唯一（${todo.owner === 'trial' ? '试用 40' : '常规 50'}）。</blockquote>`

  const nextDossier = addEvidence(dossier, 'alert', alertRow, body, 'review')
  saveDossier(report, nextDossier)
  const section = nextDossier.sectionList[nextDossier.sectionList.length - 1]
  todo.evidenceSectionId = section.id
  todo.evidenceSentAt = '2026-09-11 19:20'
  state.evidenceSectionIds.push(section.id)
  state.handlings.push({
    id: id('HDL', nextSequence(state)),
    at: '2026-09-11 19:20',
    kind: 'send_evidence',
    registrationKey: todo.detectionKey,
    todoKey: todo.key,
    count: 1,
    message: `预警 ${todo.alertCode} 的依据已作为内部复核材料送入报告证据包（section ${section.id}），等待点确认。`,
  })
  appendEvent(state, '2026-09-11 19:20', `预警 ${todo.alertCode} 依据已送入 ${report} 证据包复核队列。`)
  writeStore(store)

  return { ok: true, sectionId: section.id, message: '预警依据已送入报告证据包复核队列，请在证据包点击「确认材料」。', state }
}

/** 读取某待办在证据包中的最新确认状态（视图每次进入/刷新时调用）。 */
export function evidenceDecisionForTodo(report: string, todo: ThTodo): {
  sectionId?: string
  decision: 'none' | 'pending' | 'accepted' | 'returned'
} {
  const dossier = readDossier(report)
  const section = dossier.sectionList.find(
    (item) => (todo.evidenceSectionId && item.id === todo.evidenceSectionId)
      || (item.kind === 'alert' && Number(item.source) === Number(todo.alertId)),
  )
  if (!section) return { decision: 'none' }
  return { sectionId: section.id, decision: section.decision }
}

// ============================================================
// 重置本班演练（清掉工作流动态写入的模块行与证据条目，恢复种子）
// ============================================================

export function resetScenario(report: string): ThScenarioState {
  const fixture = thFixture(report)
  const store = readStore()
  const old = store.scenarios[report]

  // 删除工作流动态创建的 indicator / alert 行（保留播种的 60 与两条配置）。
  for (const key of ['indicator', 'alert'] as const) {
    const rows = listRows(key)
    const kept = rows.filter((row) => !(row['thScenario'] === report && row['thDynamic'] === true))
    if (kept.length !== rows.length) saveRows(key, kept)
  }

  // 删除本场景送入证据包的 section（已签发版本中的快照保留）。
  if (old) {
    const dossier = readDossier(report)
    if (old.evidenceSectionIds.length) {
      saveDossier(report, {
        ...dossier,
        sectionList: dossier.sectionList.filter((section) => !old.evidenceSectionIds.includes(section.id)),
      })
    }
  }

  const fresh = createInitialState(fixture)
  store.scenarios[report] = fresh
  writeStore(store)
  return fresh
}

/** 供视图使用：场景报告清单。 */
export function scenarioReports(): ThScenarioFixture[] {
  return TH_SCENARIO_FIXTURES
}
