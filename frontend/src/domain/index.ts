import * as report from './report'
import * as indicator from './indicator'
import * as alert from './alert'
import * as measure from './measure'
import * as review from './review'
import * as stress from './stress'
import * as category from './category'
import * as source from './source'
import * as threshold from './threshold'
import * as history from './history'
import * as tpl from './tpl'
import * as regulation from './regulation'
import * as track from './track'
import * as publish from './publish'
import * as rule from './rule'
import * as handover from './handover'
import * as board from './board'
import * as audit from './audit'

const DOMAINS = {
  report,
  indicator,
  alert,
  measure,
  review,
  stress,
  category,
  source,
  threshold,
  history,
  tpl,
  regulation,
  track,
  publish,
  rule,
  handover,
  board,
  audit,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
