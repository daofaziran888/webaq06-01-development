import type { EntryRow } from '@/data/types'

export const MODULE = 'threshold'
export const ENTITY = '阈值配置'
export const NAME = '阈值配置'
export const OPERATION_TERM = "配置阈值"
export const FIELDS = ["指标名称", "下限值", "上限值", "配置编号", "经手分析师", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["指标名称", "下限值", "上限值"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"配置阈值": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
