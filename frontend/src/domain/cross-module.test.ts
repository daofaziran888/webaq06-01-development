// @ts-nocheck
/**
 * 关键链路断言测试 — 风控报告编辑台跨模块数据流
 *
 * 安全对抗要素覆盖:
 *   数据来源校验 → validateSourceIntegrity
 *   合规规则过滤 → applyComplianceFilter
 *   审核链完整性 → reverseVerifyModule
 *   构建逆向验证 → reverseVerifyAll, computeRiskDashboard
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import type { EntryRow } from '@/data/types'
import { saveRows } from '@/data/local-store'
import {
  analyzeReportIndicatorBinding,
  detectThresholdBreaches,
  buildAlertMeasureChain,
  traceMeasureReviewFlow,
  evaluateStressAlertImpact,
  groupAlertsByCategory,
  compareHistoryWithCurrent,
  deriveRegulationConstraints,
  evaluateTrackImpactOnReview,
  analyzeTplInfluenceOnCategory,
  triggerArchiveRulesOnPublish,
  buildAuditTrail,
  summarizeHandover,
  validateSourceIntegrity,
  checkDuplicateSources,
  applyComplianceFilter,
  reverseVerifyModule,
  reverseVerifyAll,
  computeRiskDashboard,
  getRelatedModules,
  getModuleDependencyLabel,
  CROSS_MODULE_LINKS,
} from './cross-module'

// Mock localStorage
const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  if (typeof globalThis !== 'undefined') {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
      configurable: true,
    })
  }
})

function row(id: number, override: Partial<EntryRow> = {}): EntryRow {
  return {
    id,
    status: '拟稿',
    pending: true,
    abnormal: false,
    ...override,
  }
}

// ========== 数据来源校验 ==========
describe('数据来源完整性校验', () => {
  it('应拒绝空来源系统的记录', () => {
    const sources: EntryRow[] = [
      row(1, { '来源系统': '', '接口地址': 'http://api.example.com', '更新频率': '实时' }),
    ]
    const result = validateSourceIntegrity(sources)
    expect(result.valid).toBe(false)
    expect(result.invalidSources.length).toBeGreaterThanOrEqual(1)
  })

  it('应拒绝非法接口地址格式', () => {
    const sources: EntryRow[] = [
      row(1, { '来源系统': 'SysA', '接口地址': 'ftp://bad.com', '更新频率': '实时' }),
    ]
    const result = validateSourceIntegrity(sources)
    expect(result.valid).toBe(false)
    expect(result.invalidSources[0]).toContain('接口地址格式不合法')
  })

  it('应接受合法的来源记录', () => {
    const sources: EntryRow[] = [
      row(1, { '来源系统': 'SysA', '接口地址': 'https://api.example.com', '更新频率': '每日' }),
    ]
    const result = validateSourceIntegrity(sources)
    expect(result.valid).toBe(true)
  })

  it('应检测重复来源系统', () => {
    const sources: EntryRow[] = [
      row(1, { '来源系统': 'SysA', '接口地址': 'https://a.com', '更新频率': '实时' }),
      row(2, { '来源系统': 'SysA', '接口地址': 'https://b.com', '更新频率': '实时' }),
    ]
    const result = checkDuplicateSources(sources)
    expect(result.hasDuplicates).toBe(true)
    expect(result.duplicates[0].system).toBe('SysA')
    expect(result.duplicates[0].ids).toEqual([1, 2])
  })

  it('应正确校验更新频率规范性', () => {
    const sources: EntryRow[] = [
      row(1, { '来源系统': 'SysA', '接口地址': 'https://a.com', '更新频率': '每30分钟' }),
    ]
    const result = validateSourceIntegrity(sources)
    expect(result.valid).toBe(true)
  })
})

// ========== 合规规则过滤 ==========
describe('合规规则过滤', () => {
  it('应检测指标值超出上限的违规', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': 'CPU使用率', '当前数值': '95' }),
    ]
    const thresholds: EntryRow[] = [
      row(1, { '指标名称': 'CPU使用率', '上限值': '80', '下限值': '0' }),
    ]
    const regulations: EntryRow[] = []
    const result = applyComplianceFilter(indicators, thresholds, regulations)
    expect(result.passed).toBe(false)
    expect(result.violatedRules.length).toBeGreaterThanOrEqual(1)
    expect(result.violatedRules[0]).toContain('超出上限')
  })

  it('应检测指标值低于下限的违规', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': '流动比率', '当前数值': '0.5' }),
    ]
    const thresholds: EntryRow[] = [
      row(1, { '指标名称': '流动比率', '上限值': '5', '下限值': '1' }),
    ]
    const regulations: EntryRow[] = []
    const result = applyComplianceFilter(indicators, thresholds, regulations)
    expect(result.passed).toBe(false)
    expect(result.violatedRules[0]).toContain('低于下限')
  })

  it('合规指标应通过过滤', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': 'CPU使用率', '当前数值': '50' }),
    ]
    const thresholds: EntryRow[] = [
      row(1, { '指标名称': 'CPU使用率', '上限值': '80', '下限值': '0' }),
    ]
    const result = applyComplianceFilter(indicators, thresholds, [])
    expect(result.passed).toBe(true)
  })

  it('已核准法规缺少阈值配置应标记违规', () => {
    const indicators: EntryRow[] = []
    const thresholds: EntryRow[] = []
    const regulations: EntryRow[] = [
      row(1, { '法规名称': '商业银行法', '适用条款': '第35条', '合规要求': '资本充足率>=8%', status: '已核准' }),
    ]
    const result = applyComplianceFilter(indicators, thresholds, regulations)
    expect(result.passed).toBe(false)
    expect(result.violatedRules[0]).toContain('缺少对应阈值配置')
  })
})

// ========== 报告-指标关联 ==========
describe('报告-指标关联分析', () => {
  it('应按报告编号精确匹配指标', () => {
    const indicators: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '报告标识': 'R1' }),
      row(2, { '报告编号': 'REPO-0002', '报告标识': 'R2' }),
    ]
    const result = analyzeReportIndicatorBinding('REPO-0001', indicators)
    expect(result).not.toBeNull()
    expect(result!.indicatorCount).toBe(1)
    expect(result!.indicatorIds).toEqual([1])
  })

  it('无匹配时应返回null', () => {
    const result = analyzeReportIndicatorBinding('REPO-NONE', [])
    expect(result).toBeNull()
  })
})

// ========== 阈值-预警触发 ==========
describe('阈值-预警触发检测', () => {
  it('数值超出默认阈值80应触发预警', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': '测试指标', '当前数值': '85' }),
    ]
    const result = detectThresholdBreaches(indicators, [])
    expect(result[0].triggered).toBe(true)
    expect(result[0].alertLevel).toBe('警告')
  })

  it('数值>=95应触发严重预警', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': '测试指标', '当前数值': '96' }),
    ]
    const result = detectThresholdBreaches(indicators, [])
    expect(result[0].triggered).toBe(true)
    expect(result[0].alertLevel).toBe('严重')
  })

  it('数值在阈值范围内不应触发', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': '测试指标', '当前数值': '50' }),
    ]
    const thresholds: EntryRow[] = [
      row(1, { '指标名称': '测试指标', '上限值': '80', '下限值': '0' }),
    ]
    const result = detectThresholdBreaches(indicators, thresholds)
    expect(result[0].triggered).toBe(false)
  })

  it('应正确处理数值型阈值的上下限检查', () => {
    const indicators: EntryRow[] = [
      row(1, { '指标名称': '测试指标', '当前数值': '-1' }),
    ]
    const thresholds: EntryRow[] = [
      row(1, { '指标名称': '测试指标', '上限值': '80', '下限值': '5' }),
    ]
    const result = detectThresholdBreaches(indicators, thresholds)
    expect(result[0].triggered).toBe(true)
  })
})

// ========== 预警-措施关联链 ==========
describe('预警-措施关联链', () => {
  it('应建立预警到措施的关联链', () => {
    const alerts: EntryRow[] = [
      row(1, { '指标名称': 'CPU预警', status: '已核准' }),
    ]
    const measures: EntryRow[] = [
      row(1, { '对应预警': 'CPU预警', '措施编号': 'MEAS-0001', status: '待审读' }),
    ]
    const chains = buildAlertMeasureChain(alerts, measures)
    expect(chains.length).toBe(1)
    expect(chains[0].alertName).toBe('CPU预警')
    expect(chains[0].pendingCount).toBe(1)
    expect(chains[0].measureIds).toContain(1)
  })

  it('应正确区分已执行和待执行措施', () => {
    const alerts: EntryRow[] = [
      row(1, { '指标名称': 'CPU预警', status: '已核准' }),
    ]
    const measures: EntryRow[] = [
      row(1, { '对应预警': 'CPU预警', '措施编号': 'T1', status: '已核准' }),
      row(2, { '对应预警': 'CPU预警', '措施编号': 'T2', status: '拟稿' }),
    ]
    const chains = buildAlertMeasureChain(alerts, measures)
    expect(chains[0].executedCount).toBe(1)
    expect(chains[0].pendingCount).toBe(1)
  })
})

// ========== 处置-复核流程 ==========
describe('处置-复核流程追踪', () => {
  it('应追踪措施到复核的流程', () => {
    const measures: EntryRow[] = [
      row(1, { '措施内容': '增加服务器数量', '措施编号': 'M1', status: '已核准' }),
    ]
    const reviews: EntryRow[] = [
      row(1, { '报告编号': 'M1', '复核意见': '已确认完成', status: '已核准' }),
    ]
    const flows = traceMeasureReviewFlow(measures, reviews)
    expect(flows.length).toBe(1)
    expect(flows[0].finalConclusion).toBe('复核完成')
  })

  it('未复核措施应标记为待复核', () => {
    const measures: EntryRow[] = [
      row(1, { '措施内容': 'N1', '措施编号': 'X99', status: '已核准' }),
    ]
    const flows = traceMeasureReviewFlow(measures, [])
    expect(flows[0].finalConclusion).toBe('待复核')
  })
})

// ========== 压力测试-预警 ==========
describe('压力测试触发性预警', () => {
  it('模拟结果含触发关键词时应关联预警', () => {
    const stresses: EntryRow[] = [
      row(1, { '测试场景': '并发压力', '模拟结果': '系统触发严重预警', status: '已核准' }),
    ]
    const alerts: EntryRow[] = [
      row(1, { '指标名称': '并发量', status: '已核准' }),
    ]
    const results = evaluateStressAlertImpact(stresses, alerts)
    expect(results.length).toBe(1)
    expect(results[0].alertCount).toBe(1)
  })

  it('正常模拟结果不应触发新预警', () => {
    const stresses: EntryRow[] = [
      row(1, { '测试场景': '平稳测试', '模拟结果': '一切正常', status: '已核准' }),
    ]
    const results = evaluateStressAlertImpact(stresses, [])
    expect(results[0].alertCount).toBe(0)
  })
})

// ========== 风险分类-预警分组 ==========
describe('风险分类-预警分组', () => {
  it('应对预警按风险等级进行分组', () => {
    const categories: EntryRow[] = [
      row(1, { '分类名称': '操作风险', '风险等级': '高', '影响范围': '核心系统', status: '已核准' }),
    ]
    const alerts: EntryRow[] = [
      row(1, { '指标名称': '操作风险指标', '当前状态': 'pending', status: '已核准' }),
    ]
    const groups = groupAlertsByCategory(categories, alerts)
    expect(groups.length).toBe(1)
    expect(groups[0].priority).toBe(1)
  })
})

// ========== 构建逆向验证 ==========
describe('构建逆向验证', () => {
  it('应正确执行完整模块验证链(RAC)', () => {
    const rows: EntryRow[] = [
      row(1, { status: '拟稿' }),
      row(2, { status: '待审读' }),
      row(3, { status: '已核准', pending: false }),
    ]
    const result = reverseVerifyModule('test-mod', rows, '测试模块')
    expect(result.module).toBe('test-mod')
    expect(result.checks.length).toBe(4)
    // 审核链完整性: 有已核准且有待审读记录
    const reviewCheck = result.checks.find(c => c.name === '审核链完整性')
    expect(reviewCheck).toBeDefined()
  })

  it('状态非法应被检测', () => {
    const rows: EntryRow[] = [
      row(1, { status: '非法状态' }),
    ]
    const result = reverseVerifyModule('test-mod', rows, 'test')
    const statusCheck = result.checks.find(c => c.name === '状态合法性')
    expect(statusCheck).toBeDefined()
    expect(statusCheck!.passed).toBe(false)
  })

  it('ID唯一性应正确检查', () => {
    const rows: EntryRow[] = [
      row(1),
      row(2),
      row(3),
    ]
    const result = reverseVerifyModule('test-mod', rows, 'test')
    const idCheck = result.checks.find(c => c.name === 'ID唯一性')
    expect(idCheck!.passed).toBe(true)
  })

  it('字段完整性应检测空字段', () => {
    const rows: EntryRow[] = [
      row(1, { '字段1': '', '字段2': '', '字段3': '' }),
    ]
    const result = reverseVerifyModule('test-mod', rows, 'test')
    const fieldCheck = result.checks.find(c => c.name === '字段完整性')
    expect(fieldCheck!.passed).toBe(false)
  })
})

// ========== 历史追溯-指标对比 ==========
describe('历史追溯-指标偏差分析', () => {
  it('应正确计算当前指标与历史快照的偏差', () => {
    const histories: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '追溯期间': '2026-Q3', '数据快照': '100', status: '已核准' }),
    ]
    const indicators: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '当前数值': '120' }),
    ]
    const diffs = compareHistoryWithCurrent(histories, indicators)
    expect(diffs.length).toBe(1)
    expect(diffs[0].diffPercent).toBe(20)
    expect(diffs[0].diffDirection).toBe('up')
  })
})

// ========== 任务交接汇总 ==========
describe('任务交接汇总', () => {
  it('应汇总交出分析师的待处理预警和措施', () => {
    const handovers: EntryRow[] = [
      row(1, { '交出分析师': '张三', status: '已核准' }),
    ]
    const alerts: EntryRow[] = [
      row(1, { '经手分析师': '张三', status: '拟稿' }),
    ]
    const measures: EntryRow[] = [
      row(1, { '经手分析师': '张三', status: '待审读' }),
      row(2, { '经手分析师': '张三', status: '拟稿' }),
    ]
    const reviews: EntryRow[] = []
    const summaries = summarizeHandover(handovers, alerts, measures, reviews)
    expect(summaries.length).toBe(1)
    expect(summaries[0].unresolvedAlerts).toBe(1)
    expect(summaries[0].unexecutedMeasures).toBe(2)
    expect(summaries[0].totalPending).toBe(3)
  })
})

// ========== 跨模块依赖图 ==========
describe('跨模块依赖图', () => {
  it('应正确返回模块依赖关系', () => {
    const related = getRelatedModules('indicator')
    expect(related).toContain('report')
    expect(related).toContain('source')
    expect(related).toContain('threshold')
  })

  it('应正确识别审计追踪的关联范围', () => {
    const related = getRelatedModules('audit')
    expect(related).toContain('report')
    expect(related).toContain('indicator')
    expect(related).toContain('alert')
    expect(related).toContain('measure')
    expect(related).toContain('review')
  })

  it('CROSS_MODULE_LINKS应覆盖所有跨模块链路', () => {
    expect(CROSS_MODULE_LINKS.length).toBeGreaterThanOrEqual(20)
  })

  it('依赖图应覆盖所有18个模块', () => {
    const allModules = ['report','indicator','alert','measure','review','stress','category','source','threshold','history','tpl','regulation','track','publish','rule','handover','board','audit']
    for (const m of allModules) {
      expect(getModuleDependencyLabel(m)).toBeTruthy()
    }
  })
})

// ========== 审计追踪 ==========
describe('审计全链路追踪', () => {
  it('应构建审计记录的全链路追踪', () => {
    const audits: EntryRow[] = [
      row(1, { '操作人员': '李四', '操作记录': '核准报告', '系统标识': 'report', '登记日期': '2026-09-01', status: '已核准' }),
    ]
    const allModuleRows: Record<string, EntryRow[]> = {
      report: [row(1, { '经手分析师': '李四', '登记日期': '2026-09-01' })],
    }
    const trails = buildAuditTrail(audits, allModuleRows)
    expect(trails.length).toBe(1)
    expect(trails[0].operator).toBe('李四')
  })
})

// ========== 法规映射约束 ==========
describe('法规合规约束', () => {
  it('应推导法规对分类和阈值的约束', () => {
    const regulations: EntryRow[] = [
      row(1, { '法规名称': '数据安全法', '适用条款': '第21条', '合规要求': '数据加密', status: '已核准' }),
    ]
    const categories: EntryRow[] = [
      row(1, { '分类名称': '数据安合规', '影响范围': '数据加密切片', status: '已核准' }),
    ]
    const thresholds: EntryRow[] = []
    const constraints = deriveRegulationConstraints(regulations, categories, thresholds)
    expect(constraints.length).toBe(1)
    expect(constraints[0].regulationName).toBe('数据安全法')
    expect(constraints[0].affectedCategories).toContain('数据安合规')
  })
})

// ========== 综合风险看板 ==========
describe('综合风险看板', () => {
  it('应正确计算风险仪表盘数据', () => {
    const dashboard = computeRiskDashboard()
    expect(dashboard).toBeDefined()
    expect(dashboard.totalIndicators).toBeGreaterThanOrEqual(0)
    expect(dashboard.reverseVerificationPassRate).toBeGreaterThanOrEqual(0)
    expect(dashboard.reverseVerificationPassRate).toBeLessThanOrEqual(100)
    expect(dashboard.sourceIntegrityScore).toBeGreaterThanOrEqual(0)
    expect(dashboard.sourceIntegrityScore).toBeLessThanOrEqual(100)
  })
})

// ========== 全量反向验证 ==========
describe('全量构建逆向验证', () => {
  it('应返回18个模块的验证结果', () => {
    const results = reverseVerifyAll()
    expect(results.length).toBe(18)
    for (const r of results) {
      expect(r.module).toBeTruthy()
      expect(r.checks.length).toBe(4)
    }
  })
})

// ========== 发布-归档联动 ==========
describe('发布触发归档规则', () => {
  it('已核准发布应触发归档规则', () => {
    const publishes: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '发布范围': '内部', '发布日期': '2026-09-01', status: '已核准' }),
    ]
    const rules: EntryRow[] = [
      row(1, { '报告类型': '内部报告', '保留年限': '永久', '清除方式': '归档存储', status: '已核准' }),
    ]
    const triggers = triggerArchiveRulesOnPublish(publishes, rules)
    expect(triggers.length).toBe(1)
    expect(triggers[0].archiveAction).toBe('触发归档')
  })
})

// ========== 整改对复核的影响 ==========
describe('整改进展-复核阻塞', () => {
  it('进行中的整改应阻塞复核', () => {
    const tracks: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '整改事项': '修复漏洞', '当前进展': '进行中', status: '拟稿' }),
    ]
    const reviews: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '复核意见': '待整改完成', status: '拟稿' }),
    ]
    const impacts = evaluateTrackImpactOnReview(tracks, reviews)
    expect(impacts.length).toBe(1)
    expect(impacts[0].blockReview).toBe(true)
  })

  it('已核准的整改不应阻塞复核', () => {
    const tracks: EntryRow[] = [
      row(1, { '报告编号': 'REPO-0001', '整改事项': '已修复', '当前进展': '无需', status: '已核准' }),
    ]
    const impacts = evaluateTrackImpactOnReview(tracks, [])
    expect(impacts[0].blockReview).toBe(false)
  })
})

// ========== 模板评价影响 ==========
describe('模板评价维度-分类影响', () => {
  it('应正确分析模板对分类的影响权重', () => {
    const tpls: EntryRow[] = [
      row(1, { '模板名称': '信用风险模板', '适用领域': '信贷', '评价维度': '信用评级', status: '已核准' }),
    ]
    const categories: EntryRow[] = [
      row(1, { '分类名称': '信用风险', '影响范围': '信贷部', status: '已核准' }),
    ]
    const influences = analyzeTplInfluenceOnCategory(tpls, categories)
    expect(influences.length).toBe(1)
    expect(influences[0].influenceWeight).toBeGreaterThan(0)
    expect(influences[0].influenceWeight).toBeLessThanOrEqual(1)
  })
})