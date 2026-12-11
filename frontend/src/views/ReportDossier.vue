<template>
  <section class="page dossier">
    <header class="page-head">
      <div>
        <h2>报告证据包</h2>
        <p class="page-desc">从报告相关记录摘录证据，复核后签发公开副本。</p>
      </div>
      <div class="page-actions">
        <RouterLink v-if="fromHandover" class="btn" to="/threshold-handover" data-testid="dossier-back-handover">
          返回阈值交接视图
        </RouterLink>
        <RouterLink to="/dossier/intake">报告来件登记</RouterLink>
      </div>
    </header>
    <p v-if="fromHandover" class="dossier-handover-hint" role="status" data-testid="dossier-handover-hint">
      来自阈值交接视图：实际发出的预警依据已定位到对应预警信号，核对材料后请点「确认材料」。
    </p>
    <label class="filter-item">报告编号
      <select v-model="report">
        <option v-for="row in reports" :key="row.id" :value="String(row['报告编号'])">{{ row['报告编号'] }} · {{ row['报告标题'] }}</option>
      </select>
    </label>
    <form v-if="report" class="evidence-form" @submit.prevent="addSection">
      <h3>选取业务记录</h3>
      <label>证据类型 <select v-model="kind"><option v-for="(item, name) in evidenceKinds" :key="name" :value="name">{{ item.label }}</option></select></label>
      <label>来源条目 <select v-model="source" required>
        <option value="">选择同报告条目</option>
        <option v-for="row in availableRows" :key="row.id" :value="String(row.id)">{{ row[evidenceKinds[kind].title] }} · {{ row[evidenceKinds[kind].detail] }}</option>
      </select></label>
      <label>使用范围 <select v-model="audience"><option value="review">内部复核</option><option value="public">公开副本</option></select></label>
      <label>证据说明 <textarea v-model="body" placeholder="支持段落和重点标记" required></textarea></label>
      <button class="btn primary" type="submit">加入复核材料</button>
    </form>
    <p role="status">{{ message }}</p>
    <section aria-label="复核材料">
      <h3>复核材料</h3>
      <p v-if="!dossier.sectionList.length">本报告还没有复核材料。</p>
      <article v-for="item in dossier.sectionList" :key="item.id" class="evidence-card">
        <h4>{{ evidenceKinds[item.kind].label }} · {{ item.title }}</h4>
        <p>{{ item.audience === 'public' ? '公开副本' : '内部复核' }} · {{ decisions[item.decision] }}</p>
        <DossierContent :body="item.body" audience="review" />
        <button class="btn" type="button" @click="decide(item.id, 'accepted')">确认材料</button>
        <button class="btn" type="button" @click="decide(item.id, 'returned')">退回材料</button>
      </article>
    </section>
    <section aria-label="公开预览">
      <h3>公开预览</h3>
      <p v-if="!publicSections.length">暂无可签发的公开证据。</p>
      <article v-for="item in publicSections" :key="item.id" class="evidence-card">
        <h4>{{ item.title }}</h4>
        <DossierContent :body="item.body" audience="public" />
      </article>
      <button class="btn primary" type="button" :disabled="!publicSections.length" @click="issue">签发公开副本</button>
    </section>
    <section aria-label="签发记录">
      <h3>签发记录</h3>
      <p v-if="!dossier.editions.length">本报告尚未签发。</p>
      <article v-for="edition in dossier.editions" :key="edition.number" class="evidence-card">
        <h4>第 {{ edition.number }} 版 · {{ edition.state === 'issued' ? '已签发' : '已归档' }}</h4>
        <p>含 {{ edition.sections.length }} 条证据</p>
        <button class="btn" type="button" @click="download(edition)">下载公开副本</button>
        <button v-if="edition.state === 'issued'" class="btn" type="button" @click="archive(edition.number)">归档此版本</button>
      </article>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import { publicEditionDocument } from '@/dossier/edition'
import { addEvidence, archiveEdition, eligibleSections, evidenceKinds, issueEdition, readDossier, saveDossier } from '@/dossier/records'
import type { Edition, EvidenceKind, Section } from '@/dossier/records'

const route = useRoute()
const reports = listRows('report')
const queryReport = typeof route.query.report === 'string' ? route.query.report : ''
const initialReport = reports.some(row => String(row['报告编号']) === queryReport)
  ? queryReport
  : String(reports[0]?.['报告编号'] ?? '')
const queryKind = typeof route.query.kind === 'string' && Object.prototype.hasOwnProperty.call(evidenceKinds, route.query.kind)
  ? (route.query.kind as EvidenceKind)
  : 'indicator'
const initialSource = typeof route.query.source === 'string' ? route.query.source : ''
const fromHandover = computed(() => route.query.from === 'threshold-handover')

function defaultBodyForSource(kindValue: EvidenceKind, sourceId: string, reportId: string): string {
  const row = listRows(kindValue).find(item => String(item.id) === sourceId && String(item['报告编号']) === reportId)
  if (!row) return ''
  const fields = evidenceKinds[kindValue]
  const title = String(row[fields.title] ?? '')
  const detail = String(row[fields.detail] ?? '')
  return `<p>阈值交接预警依据核对：<strong>${title}</strong>；${detail}。</p>` +
    '<blockquote>来源为阈值交接视图中实际发出的预警，原检测受理归属唯一，交班时不再重选阈值。</blockquote>'
}

const report = ref(initialReport)
const kind = ref<EvidenceKind>(queryKind)
const source = ref(initialSource)
const body = ref(initialSource ? defaultBodyForSource(queryKind, initialSource, initialReport) : '')
const audience = ref<Section['audience']>('review')
const dossier = ref(readDossier(report.value))
const message = ref('')
const decisions = { pending: '待复核', accepted: '已确认', returned: '已退回' }
const availableRows = computed(() => listRows(kind.value).filter(row => String(row['报告编号'] ?? '') === report.value))
const publicSections = computed(() => eligibleSections(dossier.value))

watch(kind, () => { source.value = '' })
watch(report, value => {
  dossier.value = readDossier(value)
  source.value = ''
  body.value = ''
  message.value = ''
})

function persist(next: typeof dossier.value, status: string) {
  saveDossier(report.value, next)
  dossier.value = next
  message.value = status
}

function addSection() {
  const row = availableRows.value.find(item => String(item.id) === source.value)
  if (!row) return
  try {
    persist(addEvidence(dossier.value, kind.value, row, body.value, audience.value), '材料已加入复核。')
    body.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料未保存。'
  }
}

function decide(id: string, decision: Section['decision']) {
  const sectionList = dossier.value.sectionList.map(section => section.id === id ? { ...section, decision } : section)
  persist({ ...dossier.value, sectionList }, decisions[decision])
}

function issue() {
  const next = issueEdition(dossier.value)
  persist(next, `第 ${next.sequence} 版已签发。`)
}

function archive(number: number) {
  persist(archiveEdition(dossier.value, number), `第 ${number} 版已归档。`)
}

function download(edition: Edition) {
  const blob = new Blob([publicEditionDocument(report.value, edition)], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `公开证据包-第${edition.number}版.html`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>

<style scoped>
.dossier { display: grid; gap: 1rem; }
.dossier-handover-hint { margin: 0; padding: 10px 14px; border-radius: 8px; background: #f7e4c8; border: 1px solid #e7c98f; color: #8a5a12; font-size: 13px; line-height: 1.6; }
.evidence-form { display: grid; gap: .6rem; justify-items: start; }
.evidence-form label { display: flex; gap: .6rem; align-items: start; }
.evidence-form textarea { width: min(38rem, 65vw); min-height: 5rem; }
.evidence-card { border: 1px solid #c3c8d2; padding: .8rem; margin: .5rem 0; }
.evidence-card .btn { margin-right: .4rem; }
</style>
