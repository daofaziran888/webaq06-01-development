// @ts-nocheck
/**
 * 阈值交接视图 — 场景状态机与幂等/资格互斥断言。
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { saveRows, listRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import { readDossier } from '@/dossier/records'
import { reportContent } from '@/dossier/content'
import {
  createInitialState,
  evaluateParallel,
  checkHistoricalConfig,
  loadScenario,
  submitSignoff,
  registerResample,
  markWarning,
  sendWarningToDossier,
  resetScenario,
  resetHandoverStore,
} from './threshold-handover'
import { TH_SCENARIO_FIXTURES } from '@/data/threshold-handover-fixture'

const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    configurable: true,
  })
  // local-store 有模块级缓存，每个用例把共享模块行恢复为播种口径，避免跨用例污染。
  for (const [key, rows] of Object.entries(SEED_ROWS)) {
    saveRows(key, JSON.parse(JSON.stringify(rows)))
  }
})

const REPORT = 'REPO-0001'

function todoKeyForDetection(rowId: number) {
  return `todo-indicator:${rowId}`
}

describe('阈值交接场景播种与并列比对', () => {
  it('两份报告场景都带 50/40 双依据与 60/45 读数', () => {
    expect(TH_SCENARIO_FIXTURES).toHaveLength(2)
    const state = createInitialState(TH_SCENARIO_FIXTURES[0])
    expect(state.bases.map((b) => b.upper)).toEqual([50, 40])
    expect(state.detections.map((d) => d.value)).toEqual([60, 45])
    const t45 = state.todos.find((t) => t.detectionKey === 'indicator:912')
    expect(t45.state).toBe('open_unhandled')
    expect(t45.owner).toBe('none')
  })

  it('读数 60 对并列的 50 与 40 同时列为两条超限', () => {
    const state = loadScenario(REPORT)
    const results = evaluateParallel(60, state.bases)
    expect(results).toHaveLength(2)
    expect(results.map((r) => r.basisId)).toEqual(['regular', 'trial'])
    expect(results.every((r) => r.breached)).toBe(true)
    expect(results.find((r) => r.basisId === 'regular')?.reason).toContain('超过常规上限 50')
    expect(results.find((r) => r.basisId === 'trial')?.reason).toContain('超过试用上限 40')
  })

  it('读数 45 对 50 不超限、对 40 超限', () => {
    const state = loadScenario(REPORT)
    const results = evaluateParallel(45, state.bases)
    expect(results[0].breached).toBe(false)
    expect(results[1].breached).toBe(true)
  })

  it('旧 60 只核对当时已生效的常规 50，不追溯 18:00 才生效的试用 40', () => {
    const state = loadScenario(REPORT)
    const d60 = state.detections.find((d) => d.kind === 'original60')
    const check = checkHistoricalConfig(d60, state.bases)
    expect(check.at).toBe('2026-09-11 14:20')
    expect(check.applicableBases.map((b) => b.id)).toEqual(['regular'])
    expect(check.breachCount).toBe(1)
    expect(check.snapshot).toMatchObject({ code: 'TH-HD-REG-50', upper: 50 })
  })

  it('交班前 17:50 的 45 在时段上同样只有常规依据生效，故需要迟到签认', () => {
    const state = loadScenario(REPORT)
    const d45 = state.detections.find((d) => d.kind === 'original45')
    const check = checkHistoricalConfig(d45, state.bases)
    expect(check.applicableBases.map((b) => b.id)).toEqual(['regular'])
    expect(check.breachCount).toBe(0)
  })
})

describe('方案 A：原检测 45 归试用 → 按 40 标记 → 证据包实收依据', () => {
  it('完整链路幂等且回写 alert/dossier', () => {
    resetHandoverStore()
    const signoff = submitSignoff({
      report: REPORT,
      choice: 'trial_original',
      body: '<p>回执段落</p><strong>强调字句</strong><blockquote>引文字句</blockquote>',
      note: '<b>普通附注原样</b>',
    })
    expect(signoff.ok).toBe(true)
    let state = signoff.state
    const t45 = state.todos.find((t) => t.detectionKey === 'indicator:912')
    expect(t45.owner).toBe('trial')
    expect(t45.state).toBe('await_mark')
    expect(state.signoffs).toHaveLength(1)
    expect(state.receipts.find((r) => r.kind === 'signoff')?.body).toContain('<blockquote>')

    // 重复提交同一登记：只记一次
    const again = submitSignoff({ report: REPORT, choice: 'trial_original' })
    expect(again.duplicate).toBe(true)
    expect(again.state.signoffs).toHaveLength(1)
    expect(again.state.handlings.filter((h) => h.kind === 'signoff')).toHaveLength(1)

    // 标记预警（原检测来件 45，按 40）
    const marked = markWarning({ report: REPORT, todoKey: todoKeyForDetection(912) })
    expect(marked.ok).toBe(true)
    state = marked.state
    const todoAfter = state.todos.find((t) => t.detectionKey === 'indicator:912')
    expect(todoAfter.state).toBe('marked')
    expect(todoAfter.handlingCount).toBe(1)
    expect(todoAfter.alertId).toBeGreaterThan(0)
    const alertRows = listRows('alert').filter((a) => String(a['来源登记id']) === '912')
    expect(alertRows).toHaveLength(1)
    expect(String(alertRows[0]['触发阈值'])).toContain('上限 40')
    expect(String(alertRows[0]['报告编号'])).toBe(REPORT)

    // 重复标记：不重复发预警
    const markAgain = markWarning({ report: REPORT, todoKey: todoKeyForDetection(912) })
    expect(markAgain.duplicate).toBe(true)
    expect(listRows('alert').filter((a) => String(a['来源登记id']) === '912')).toHaveLength(1)

    // 送入证据包，证据包出现 pending 的 alert 材料
    const sent = sendWarningToDossier(REPORT, todoKeyForDetection(912))
    expect(sent.ok).toBe(true)
    const dossier = readDossier(REPORT)
    const section = dossier.sectionList.find((s) => s.kind === 'alert' && Number(s.source) === todoAfter.alertId)
    expect(section).toBeTruthy()
    expect(section.decision).toBe('pending')
    expect(section.body).toContain('blockquote')

    // 再次送入幂等
    const sentAgain = sendWarningToDossier(REPORT, todoKeyForDetection(912))
    expect(sentAgain.duplicate).toBe(true)
    expect(readDossier(REPORT).sectionList.filter((s) => s.kind === 'alert' && Number(s.source) === todoAfter.alertId)).toHaveLength(1)

    // 方案 A 下不允许走 B 的另采样流程
    const resample = registerResample({ report: REPORT, value: 48 })
    expect(resample.ok).toBe(false)
  })

  it('回执富文本经证据包白名单保留段落/强调/引文，普通附注由文本插值保留字句', () => {
    const fragment = reportContent(
      '<p>回执段落</p><strong>强调字句</strong><blockquote>引文字句</blockquote><script>alert(1)</script>',
      'review',
    )
    const host = document.createElement('div')
    host.appendChild(fragment)
    const html = host.innerHTML
    expect(html).toContain('<p>回执段落</p>')
    expect(html).toContain('<strong>强调字句</strong>')
    expect(html).toContain('<blockquote>引文字句</blockquote>')
    expect(html).not.toContain('<script>')
    // 普通附注不经过 HTML 渲染：调用方以文本节点输出，标记原样可见
    const noteHost = document.createElement('div')
    noteHost.textContent = '<b>普通附注原样</b>'
    expect(noteHost.innerHTML).toContain('&lt;b&gt;普通附注原样&lt;/b&gt;')
    expect(noteHost.querySelector('b')).toBeNull()
  })
})

describe('方案 B：原 45 按 50 核结，试用另采超限后才能预警', () => {
  it('原 45 不产生预警且禁止再领试用资格；另采 38 不预警，另采 48 才预警', () => {
    resetHandoverStore()
    const signoff = submitSignoff({ report: REPORT, choice: 'regular_resample', note: '普通附注' })
    expect(signoff.ok).toBe(true)
    const t45 = signoff.state.todos.find((t) => t.detectionKey === 'indicator:912')
    expect(t45.owner).toBe('regular')
    expect(t45.state).toBe('settled_regular')
    expect(t45.handlingCount).toBe(1)

    // 指标原登记回写核结去向
    const indicator45 = listRows('indicator').find((r) => Number(r.id) === 912)
    expect(String(indicator45['办理状态'])).toContain('常规上限50')

    // 原 45 不能被标记为试用预警（资格互斥）
    const blocked = markWarning({ report: REPORT, todoKey: todoKeyForDetection(912) })
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('不能同时领取两边资格')
    expect(listRows('alert').filter((a) => String(a['来源登记id']) === '912')).toHaveLength(0)

    // 未超限的另采 38 不能标记
    const low = registerResample({ report: REPORT, value: '38' })
    expect(low.ok).toBe(true)
    expect(low.message).toContain('未超过试用上限 40')
    const lowTodo = low.state.todos.find((t) => t.state === 'normal_resample')
    expect(lowTodo).toBeTruthy()
    const markLow = markWarning({ report: REPORT, todoKey: lowTodo.key })
    expect(markLow.ok).toBe(false)

    // 同一签认只允许一次另采：再次登记即使填 48 也幂等返回 38 的样本
    const dup = registerResample({ report: REPORT, value: '48' })
    expect(dup.duplicate).toBe(true)
    expect(dup.state.detections.filter((d) => d.kind === 'resample')).toHaveLength(1)
    expect(dup.state.detections.find((d) => d.kind === 'resample').value).toBe(38)
  })

  it('重置后走另采 48 的完整试用预警链路', () => {
    resetHandoverStore()
    submitSignoff({ report: REPORT, choice: 'regular_resample' })
    const resample = registerResample({ report: REPORT, value: '48' })
    expect(resample.ok).toBe(true)
    const todo = resample.state.todos.find((t) => t.state === 'await_mark_resample')
    expect(todo).toBeTruthy()
    const marked = markWarning({ report: REPORT, todoKey: todo.key })
    expect(marked.ok).toBe(true)
    expect(marked.message).toContain('上限 40')
    const resampleDetection = marked.state.detections.find((d) => d.kind === 'resample')
    const alertRows = listRows('alert').filter((a) => String(a['来源登记id']) === String(resampleDetection.rowId))
    expect(alertRows).toHaveLength(1)
    // 原 45 始终没有预警
    expect(listRows('alert').filter((a) => String(a['来源登记id']) === '912')).toHaveLength(0)
    const sent = sendWarningToDossier(REPORT, todo.key)
    expect(sent.ok).toBe(true)
  })
})

describe('重置与隔离', () => {
  it('resetScenario 清除动态行与证据，保留播种的旧 60 与双配置', () => {
    resetHandoverStore()
    submitSignoff({ report: REPORT, choice: 'trial_original' })
    const marked = markWarning({ report: REPORT, todoKey: todoKeyForDetection(912) })
    sendWarningToDossier(REPORT, todoKeyForDetection(912))
    expect(listRows('alert').some((a) => a['thDynamic'] === true)).toBe(true)

    const fresh = resetScenario(REPORT)
    expect(fresh.signoffs).toHaveLength(0)
    expect(fresh.todos.find((t) => t.detectionKey === 'indicator:912').state).toBe('open_unhandled')
    expect(listRows('alert').filter((a) => a['thDynamic'] === true && a['thScenario'] === REPORT)).toHaveLength(0)
    // 播种的旧 60 预警仍在
    expect(listRows('alert').some((a) => Number(a.id) === 911)).toBe(true)
    // 双阈值配置仍在
    const thresholds = listRows('threshold').filter((t) => String(t['指标名称']) === fresh.metricName)
    expect(thresholds.map((t) => String(t['上限值'])).sort()).toEqual(['40', '50'])
    // 送入的证据 section 已移除
    expect(readDossier(REPORT).sectionList.some((s) => s.kind === 'alert' && Number(s.source) === marked.state.todos.find((t) => t.alertId).alertId)).toBe(false)
  })

  it('REPO-0002 二组场景独立初始化', () => {
    const state = loadScenario('REPO-0002')
    expect(state.pointName).toContain('二组')
    expect(state.bases.map((b) => b.configRowId)).toEqual([921, 922])
    const outcome = submitSignoff({ report: 'REPO-0002', choice: 'trial_original' })
    expect(outcome.ok).toBe(true)
    expect(outcome.state.handoverCode).toBe('HD-0911')
  })
})
