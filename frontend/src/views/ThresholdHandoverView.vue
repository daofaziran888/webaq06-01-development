<template>
  <section class="page th-view" data-testid="threshold-handover-view">
    <header class="page-head">
      <div>
        <h2>阈值交接视图</h2>
        <p class="page-desc">
          补上报告证据包没有的配置依据与预警待办对照：同一监测点并列展示常规上限 50 与试用上限 40 的适用时段和原检测去向，
          接班人核对后从原交接单办理。
        </p>
      </div>
      <div class="page-actions th-head-actions">
        <label class="filter-item th-report-pick">场景报告
          <select v-model="report" data-testid="th-report-select">
            <option v-for="fx in reports" :key="fx.report" :value="fx.report">
              {{ fx.report }} · {{ fx.pointName }}
            </option>
          </select>
        </label>
        <RouterLink class="btn" to="/handover" data-testid="th-goto-handover">原交接单 · 任务交接</RouterLink>
        <RouterLink class="btn" to="/dossier" data-testid="th-goto-dossier">报告证据包</RouterLink>
      </div>
    </header>

    <p
      v-if="message"
      role="status"
      class="th-status"
      :class="{ 'is-error': messageKind === 'error', 'is-duplicate': messageKind === 'duplicate' }"
      data-testid="th-message"
    >
      {{ message }}
    </p>

    <!-- 原交接单上下文 -->
    <section class="th-card" data-testid="th-handover-context">
      <h3>
        原交接单 {{ state.handoverCode }} · {{ state.report }}
        <span class="th-context-sub">值班人从这张交接单提交迟到试用签认</span>
      </h3>
      <dl class="th-context-grid">
        <div><dt>监测点</dt><dd data-testid="th-point">{{ state.pointName }}</dd></div>
        <div><dt>同一指标</dt><dd data-testid="th-metric">{{ state.metricName }}</dd></div>
        <div><dt>交出 → 接手</dt><dd>{{ state.fromAnalyst }} → {{ state.toAnalyst }}</dd></div>
        <div><dt>交接时刻</dt><dd data-testid="th-handover-at">{{ state.handoverAt }}（同一小时两份上限都有效）</dd></div>
      </dl>
    </section>

    <!-- 两份配置依据 + 并列检测 -->
    <section class="th-card" aria-label="阈值配置依据对照" data-testid="th-bases">
      <h3>两份配置依据对照（含适用时段）</h3>
      <div class="th-basis-grid">
        <article
          v-for="basis in state.bases"
          :key="basis.id"
          class="th-basis"
          :class="`is-${basis.id}`"
          :data-testid="`basis-${basis.id}`"
        >
          <header class="th-basis-head">
            <span class="th-badge" :class="basis.id === 'regular' ? 'badge-regular' : 'badge-trial'">
              {{ basis.kind === 'regular' ? '既有依据' : '试用依据' }}
            </span>
            <strong class="th-basis-upper" :data-testid="`basis-upper-${basis.id}`">上限 {{ basis.upper }}</strong>
          </header>
          <h4>{{ basis.label }}</h4>
          <dl class="th-facts">
            <div><dt>配置编号</dt><dd>{{ basis.code }}（阈值配置记录 #{{ basis.configRowId }}）</dd></div>
            <div><dt>下限 / 上限</dt><dd>{{ basis.lower }} / {{ basis.upper }}</dd></div>
            <div>
              <dt>适用时段</dt>
              <dd :data-testid="`basis-period-${basis.id}`">{{ basis.effectiveFrom }} ～ {{ basis.effectiveTo }}</dd>
            </div>
            <div><dt>登记负责</dt><dd>{{ basis.owner }}</dd></div>
            <div v-if="basis.signCode">
              <dt>迟到签认</dt>
              <dd>{{ basis.signCode }} · {{ basis.signer }} · {{ basis.signedAt }}</dd>
            </div>
            <div><dt>依据说明</dt><dd>{{ basis.source }}</dd></div>
          </dl>
          <RouterLink class="link" to="/threshold" :data-testid="`basis-link-threshold-${basis.id}`">
            在「阈值配置」查看同指标并列登记 →
          </RouterLink>
        </article>
      </div>

      <div class="th-parallel" data-testid="parallel-panel">
        <h4>同一读数对并列上限的检测（当前配置，两条依据各出一条）</h4>
        <form class="th-probe" @submit.prevent="runProbe">
          <label class="th-probe-label">
            检测读数
            <input v-model="probeValue" data-testid="probe-input" inputmode="decimal" aria-label="并列比对读数" />
          </label>
          <button class="btn primary" type="submit" data-testid="probe-run">并列比对</button>
          <button class="btn ghost" type="button" data-testid="probe-fill-60" @click="probeValue = '60'">填入 60</button>
          <button class="btn ghost" type="button" data-testid="probe-fill-45" @click="probeValue = '45'">填入 45</button>
        </form>
        <div class="table-scroll">
          <table class="data-table th-compare-table" data-testid="parallel-table">
            <thead>
              <tr><th>检测读数</th><th>配置依据</th><th>上限</th><th>比对结果</th></tr>
            </thead>
            <tbody>
              <tr
                v-for="item in probeResults"
                :key="item.basisId"
                :data-testid="`parallel-row-${item.basisId}`"
                :data-breach="String(item.breached)"
              >
                <td :data-testid="`parallel-value-${item.basisId}`">{{ item.value }}</td>
                <td>{{ item.code }} · {{ item.label }}</td>
                <td>{{ item.upper }}</td>
                <td
                  :class="item.breached ? 'th-breach-text' : 'th-ok-text'"
                  :data-testid="`parallel-result-${item.basisId}`"
                >
                  <strong>{{ item.breached ? '超限' : '未超限' }}</strong> · {{ item.reason }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="th-parallel-summary" data-testid="parallel-summary">
          读数 <strong>{{ probeValue }}</strong> 共命中
          <strong :class="probeBreachCount ? 'th-breach-text' : 'th-ok-text'">{{ probeBreachCount }}</strong>
          条超限
          <template v-if="probeValue.trim() === '60'">
            ：读数 60 对常规上限 <strong>50</strong>、试用上限 <strong>40</strong> 会<strong>同时列为两条超限</strong>。
          </template>
          <template v-else-if="probeValue.trim() === '45'">
            ：45 对上限 50 未超限，对上限 40 超限（恰是交班前待办的对照）。
          </template>
        </p>
      </div>
    </section>

    <!-- 原检测去向 + 旧 60 当时配置核对 -->
    <section class="th-card" aria-label="原检测去向" data-testid="th-destinations">
      <h3>原检测登记与去向</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="destination-table">
          <thead>
            <tr><th>原检测来件</th><th>读数 / 时间</th><th>对照配置</th><th>原检测去向</th></tr>
          </thead>
          <tbody>
            <tr v-for="detection in state.detections" :key="detection.key" :data-testid="`detection-row-${detection.rowId}`">
              <td>
                {{ detection.label }}
                <br /><span class="th-muted">登记 #{{ detection.rowId }} · {{ detection.shift }}</span>
              </td>
              <td>
                <strong class="th-reading" :data-testid="`reading-value-${detection.value}`">{{ detection.value }}</strong>
                <br /><span class="th-muted">{{ detection.at }}</span>
              </td>
              <td>{{ destinationBasisText(detection) }}</td>
              <td
                class="th-destination-cell"
                :data-testid="`destination-${detection.rowId}`"
                :data-dest="destinationKind(detection)"
              >
                {{ destinationText(detection) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="th-history" data-testid="history-60">
        <button
          class="btn"
          type="button"
          data-testid="toggle-history-60"
          :aria-expanded="historyOpen"
          @click="historyOpen = !historyOpen"
        >
          {{ historyOpen ? '收起旧 60 核对' : '核对旧 60 当时的配置' }}
        </button>
        <div v-if="historyOpen" class="th-history-body" data-testid="history-60-body">
          <p>{{ history60.conclusion }}</p>
          <ul class="th-history-list">
            <li v-for="item in history60.comparisons" :key="item.basisId" :data-testid="`history-compare-${item.basisId}`">
              {{ item.code }}（上限 {{ item.upper }}）：读数 {{ history60.value }} →
              <strong :class="item.breached ? 'th-breach-text' : 'th-ok-text'">{{ item.breached ? '超限' : '未超限' }}</strong>
              （{{ item.reason }}）
            </li>
          </ul>
          <p class="th-muted" data-testid="history-snapshot">
            当时配置快照：{{ history60.snapshot?.code ?? '无' }} · 上限 {{ history60.snapshot?.upper ?? '—' }}；
            核对时刻 {{ history60.at }} 只纳入适用时段已覆盖该时刻的依据，试用 40 自 {{ state.bases[1].effectiveFrom }} 起生效，不追溯 14:20 的旧 60。
          </p>
        </div>
      </div>
    </section>

    <!-- 预警待办对照（点进分辨受理归属） -->
    <section class="th-card" aria-label="预警待办对照" data-testid="th-todos">
      <h3>预警待办对照（点进待办，分辨原读数已归谁受理）</h3>
      <p class="th-muted">同一登记的受理归属唯一：不能同时领常规与试用两边资格，也不能仅因试用尚未到期就拿原 45 办另一笔。</p>
      <div class="th-todo-list">
        <article
          v-for="todo in state.todos"
          :key="todo.key"
          class="th-todo"
          :class="{ 'is-open': expandedKey === todo.key }"
          :data-testid="`todo-card-${todo.detectionKey}`"
        >
          <button
            type="button"
            class="th-todo-head"
            :data-testid="`todo-head-${todo.detectionKey}`"
            :aria-expanded="expandedKey === todo.key"
            @click="toggleTodo(todo.key)"
          >
            <span class="th-todo-title">{{ todo.title }}</span>
            <span class="th-todo-badges">
              <span
                class="th-badge"
                :class="ownerBadgeClass(todo.owner)"
                :data-testid="`todo-owner-${todo.detectionKey}`"
              >受理：{{ ownerLabel(todo.owner) }}</span>
              <span class="th-badge" :class="stateBadgeClass(todo.state)" :data-testid="`todo-state-${todo.detectionKey}`">
                {{ stateLabel(todo.state) }}
              </span>
              <span class="th-todo-chevron">{{ expandedKey === todo.key ? '收起 ▲' : '点进办理 ▼' }}</span>
            </span>
          </button>

          <div
            v-if="expandedKey === todo.key"
            class="th-todo-body"
            :data-testid="`todo-detail-${todo.detectionKey}`"
          >
            <!-- 待办读数对两份依据的对照 -->
            <div class="table-scroll">
              <table class="data-table th-compare-table" :data-testid="`todo-compare-${todo.detectionKey}`">
                <thead><tr><th>待办读数</th><th>依据</th><th>上限</th><th>对照</th></tr></thead>
                <tbody>
                  <tr v-for="item in todoComparisons(todo)" :key="item.basisId" :data-breach="String(item.breached)">
                    <td>{{ item.value }}</td>
                    <td>{{ item.code }}</td>
                    <td>{{ item.upper }}</td>
                    <td :class="item.breached ? 'th-breach-text' : 'th-ok-text'">
                      {{ item.breached ? '超限' : '未超限' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p class="th-todo-result" :data-testid="`todo-result-${todo.detectionKey}`">{{ todo.result }}</p>

            <!-- 白班已核结的 60 -->
            <div v-if="todo.state === 'closed_day'" class="th-action-row" data-testid="todo-closed-60">
              <span class="th-pill th-pill-ok">已按常规 50 核结 · 预警 {{ todo.alertCode }}</span>
              <RouterLink
                class="btn"
                :to="{ path: '/dossier', query: { report: state.report, kind: 'alert', source: String(todo.alertId), from: 'threshold-handover' } }"
                :data-testid="`goto-dossier-${todo.detectionKey}`"
              >在报告证据包查看 {{ todo.alertCode }}</RouterLink>
            </div>

            <!-- 原 45：尚未提交签认 → 从交接单提交二选一签认 -->
            <form
              v-if="isOriginal45(todo) && !currentSignoff"
              class="th-signoff-form"
              data-testid="signoff-form"
              @submit.prevent="submitSignoffForm"
            >
              <h4>值班人从原交接单 {{ state.handoverCode }} 提交迟到试用签认（二选一）</h4>
              <div class="th-choice-grid" role="radiogroup" aria-label="签认去向">
                <label
                  class="th-choice"
                  :class="{ selected: choice === 'trial_original' }"
                  data-testid="choice-trial-original"
                >
                  <input v-model="choice" type="radio" name="signoff-choice" value="trial_original" />
                  <span>
                    <strong>方案 A：原检测 45 计入试用（按上限 40）</strong>
                    <small>签认后下一班按原检测来件以 40 标记预警；证据包可实收原 45 的预警依据。</small>
                  </span>
                </label>
                <label
                  class="th-choice"
                  :class="{ selected: choice === 'regular_resample' }"
                  data-testid="choice-regular-resample"
                >
                  <input v-model="choice" type="radio" name="signoff-choice" value="regular_resample" />
                  <span>
                    <strong>方案 B：原登记继续按上限 50 核结，试用另取一次样</strong>
                    <small>原 45 按 50 核结（不超限、不发预警）；另采样本实际超过 40 后才能确认试用预警。</small>
                  </span>
                </label>
              </div>
              <label class="th-field">
                <span>回执正文（保留段落、强调与引文标记；提交后按安全白名单渲染）</span>
                <textarea
                  v-model="receiptBody"
                  rows="5"
                  data-testid="signoff-body"
                  placeholder="可写 <p>段落</p>、<strong>强调</strong>、<blockquote>引文</blockquote>"
                ></textarea>
                <button class="link th-template-btn" type="button" data-testid="fill-receipt-template" @click="applyTemplate(choice)">
                  填入所选去向的标准回执模板
                </button>
              </label>
              <label class="th-field">
                <span>普通附注（只保留字句，不解释 HTML 标记）</span>
                <input v-model="receiptNote" data-testid="signoff-note" placeholder="例如：已电话告知接班人注意同一小时双上限" />
              </label>
              <div class="th-action-row">
                <button class="btn primary" type="submit" data-testid="submit-signoff">提交签认（从原交接单办理）</button>
                <span class="th-muted">同一登记重复提交只记一次</span>
              </div>
            </form>

            <!-- 原 45：已有签认（方案 A） -->
            <div v-if="isOriginal45(todo) && currentSignoff?.choice === 'trial_original'" class="th-branch" data-testid="branch-trial-original">
              <div class="th-signoff-summary">
                <span class="th-pill th-pill-trial">签认 {{ currentSignoff.id }} · 原 45 唯一归试用（40）</span>
                <span class="th-muted">{{ currentSignoff.actor }} · {{ currentSignoff.at }}</span>
                <button class="btn ghost" type="button" data-testid="resubmit-signoff" @click="resubmitSignoff">
                  再次提交同一登记（幂等核对）
                </button>
              </div>
              <div class="th-receipt-inline" :data-testid="`signoff-receipt-${currentSignoff.id}`">
                <DossierContent :body="currentSignoff.body" audience="review" />
                <p v-if="currentSignoff.note" class="th-receipt-note">
                  <span class="th-note-label">普通附注（仅保留字句）：</span>{{ currentSignoff.note }}
                </p>
              </div>

              <div v-if="todo.state === 'await_mark'" class="th-action-row" data-testid="mark-area-45">
                <button class="btn primary" type="button" data-testid="mark-warning-45" @click="markTodo(todo)">
                  按试用上限 40 标记预警（原检测 45 来件）
                </button>
                <span class="th-muted">下一班按原检测来件点标记；标记后预警才实际发出</span>
              </div>

              <div v-if="todo.state === 'marked'" class="th-evidence-flow" data-testid="evidence-flow-45">
                <p class="th-marked-line">
                  已发出预警 <strong data-testid="marked-alert-code-45">{{ todo.alertCode }}</strong>
                  （预警信号记录 #{{ todo.alertId }}），办理结果已回写本待办，办理次数 {{ todo.handlingCount }}。
                </p>
                <div class="th-action-row">
                  <button
                    v-if="!todo.evidenceSectionId"
                    class="btn"
                    type="button"
                    data-testid="send-evidence-45"
                    @click="sendEvidence(todo)"
                  >
                    把原 45 预警依据送入报告证据包
                  </button>
                  <RouterLink
                    class="btn primary"
                    :to="{ path: '/dossier', query: { report: state.report, kind: 'alert', source: String(todo.alertId), from: 'threshold-handover' } }"
                    data-testid="goto-dossier-confirm-45"
                  >
                    到报告证据包点确认材料
                  </RouterLink>
                  <button class="btn ghost" type="button" data-testid="remark-warning-45" @click="markTodo(todo)">
                    再次标记（重复提交只记一次）
                  </button>
                  <span class="th-evidence-decision" :data-testid="`evidence-decision-45`">
                    证据包材料：{{ evidenceLabel(todo) }}
                  </span>
                </div>
              </div>
            </div>

            <!-- 原 45：已有签认（方案 B） -->
            <div v-if="isOriginal45(todo) && currentSignoff?.choice === 'regular_resample'" class="th-branch" data-testid="branch-regular-resample">
              <div class="th-signoff-summary">
                <span class="th-pill th-pill-regular">签认 {{ currentSignoff.id }} · 原 45 按常规 50 核结</span>
                <span class="th-muted">{{ currentSignoff.actor }} · {{ currentSignoff.at }}</span>
                <button class="btn ghost" type="button" data-testid="resubmit-signoff-b" @click="resubmitSignoff">
                  再次提交同一登记（幂等核对）
                </button>
              </div>
              <div class="th-receipt-inline">
                <DossierContent :body="currentSignoff.body" audience="review" />
                <p v-if="currentSignoff.note" class="th-receipt-note">
                  <span class="th-note-label">普通附注（仅保留字句）：</span>{{ currentSignoff.note }}
                </p>
              </div>
              <p class="th-guard" data-testid="blocked-original45-trial">
                ⚠ 原读数 45 已归常规上限 50 受理并核结，不能让同一登记再领试用资格；
                也不能仅因试用尚未到期就拿原 45 办另一笔。试用预警只能针对下方「另采样本」。
              </p>

              <form v-if="!resampleDetection" class="th-signoff-form" data-testid="resample-form" @submit.prevent="submitResample">
                <h4>为试用另取一次样（实际采样后登记读数）</h4>
                <label class="th-field th-inline-field">
                  <span>另采读数（须超过试用上限 40 才超限）</span>
                  <input v-model="resampleValue" inputmode="decimal" data-testid="resample-value" placeholder="例如 48" />
                </label>
                <div class="th-action-row">
                  <button class="btn primary" type="submit" data-testid="register-resample">登记另采读数并检测</button>
                  <button class="btn ghost" type="button" data-testid="resample-fill-48" @click="resampleValue = '48'">填入超限样例 48</button>
                  <button class="btn ghost" type="button" data-testid="resample-fill-38" @click="resampleValue = '38'">填入未超限样例 38</button>
                </div>
              </form>
              <p v-else class="th-muted" data-testid="resample-done-hint">
                另采样本已登记：{{ resampleDetection.label }}（见下方独立预警待办卡片，已自动展开）。
              </p>
            </div>

            <!-- 另采样本待办 -->
            <div v-if="isResampleTodo(todo)" class="th-branch" data-testid="branch-resample">
              <div v-if="todo.state === 'await_mark_resample'" class="th-action-row" data-testid="mark-area-resample">
                <button class="btn primary" type="button" data-testid="mark-warning-resample" @click="markTodo(todo)">
                  按试用上限 40 标记试用预警（另采读数 {{ todo.value }}）
                </button>
                <span class="th-muted">实际另采且超限后才能标记；本次签认不能把原 45 确认成已发预警</span>
              </div>
              <p v-if="todo.state === 'normal_resample'" class="th-guard" data-testid="resample-not-breached">
                另采读数 {{ todo.value }} ≤ 40，未超限，不能标记或确认试用预警；请重新实际采样。
              </p>
              <div v-if="todo.state === 'marked'" class="th-evidence-flow" data-testid="evidence-flow-resample">
                <p class="th-marked-line">
                  试用预警已发出 <strong data-testid="marked-alert-code-resample">{{ todo.alertCode }}</strong>
                  （预警信号记录 #{{ todo.alertId }}），办理次数 {{ todo.handlingCount }}。
                </p>
                <div class="th-action-row">
                  <button
                    v-if="!todo.evidenceSectionId"
                    class="btn"
                    type="button"
                    data-testid="send-evidence-resample"
                    @click="sendEvidence(todo)"
                  >
                    把另采试用预警依据送入证据包
                  </button>
                  <RouterLink
                    class="btn primary"
                    :to="{ path: '/dossier', query: { report: state.report, kind: 'alert', source: String(todo.alertId), from: 'threshold-handover' } }"
                    data-testid="goto-dossier-confirm-resample"
                  >
                    到报告证据包点确认材料
                  </RouterLink>
                  <button class="btn ghost" type="button" data-testid="remark-warning-resample" @click="markTodo(todo)">
                    再次标记（重复提交只记一次）
                  </button>
                  <span class="th-evidence-decision" data-testid="evidence-decision-resample">
                    证据包材料：{{ evidenceLabel(todo) }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </article>
      </div>
    </section>

    <!-- 回执（富文本保留规则） -->
    <section class="th-card" aria-label="办理回执" data-testid="th-receipts">
      <h3>办理回执</h3>
      <p class="th-muted">回执正文保留段落、强调与引文（经安全白名单消毒）；普通附注只保留字句，不解释标记。</p>
      <article v-for="receipt in state.receipts" :key="receipt.id" class="th-receipt" :data-testid="`receipt-card-${receipt.id}`">
        <header class="th-receipt-head">
          <strong>{{ receipt.title }}</strong>
          <span class="th-muted">{{ receipt.id }} · {{ receipt.at }} · 关联 {{ receipt.refKey }}</span>
        </header>
        <div class="th-receipt-body" :data-testid="`receipt-body-${receipt.id}`">
          <DossierContent :body="receipt.body" audience="review" />
        </div>
        <p v-if="receipt.note" class="th-receipt-note" :data-testid="`receipt-note-${receipt.id}`">
          <span class="th-note-label">普通附注（仅保留字句）：</span>{{ receipt.note }}
        </p>
      </article>
    </section>

    <!-- 办理台账 -->
    <section class="th-card" aria-label="办理台账" data-testid="th-ledger">
      <h3>办理台账（结果回写预警待办与共享数据）</h3>
      <ol v-if="state.handlings.length" class="th-ledger-list">
        <li v-for="handling in state.handlings" :key="handling.id" :data-testid="`handling-${handling.id}`">
          <time>{{ handling.at }}</time>
          <span>{{ handling.message }}</span>
        </li>
      </ol>
      <p v-else class="th-muted">尚无办理动作；提交签认、登记另采、标记预警、送入证据均在此留痕，重复提交不新增办理。</p>
      <ul class="th-event-list">
        <li v-for="(event, index) in state.events" :key="index"><time>{{ event.at }}</time><span>{{ event.text }}</span></li>
      </ul>
    </section>

    <footer class="th-footer">
      <span>数据保存在本机浏览器；阈值配置、指标采集、预警信号、任务交接与报告证据包共享同一本地数据层。</span>
      <button class="btn ghost" type="button" data-testid="th-reset" @click="onReset">
        {{ resetArmed ? '再点一次确认重置本班演练' : '重置本班演练数据' }}
      </button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import DossierContent from './DossierContent.vue'
import { readDossier } from '@/dossier/records'
import {
  checkHistoricalConfig,
  evaluateParallel,
  loadScenario,
  markWarning,
  registerResample,
  resetScenario,
  scenarioReports,
  sendWarningToDossier,
  signoffReceiptBody,
  submitSignoff,
  type ActionOutcome,
  type BasisComparison,
  type SignoffChoice,
  type ThDetection,
  type ThTodo,
  type ThScenarioState,
} from '@/domain/threshold-handover'
import { thFixture } from '@/data/threshold-handover-fixture'

const route = useRoute()
const reports = scenarioReports()
const initialReport = typeof route.query.report === 'string' && thFixture(route.query.report)
  ? route.query.report
  : reports[0].report
const report = ref(initialReport)
const state = ref<ThScenarioState>(loadScenario(report.value))

const message = ref('')
const messageKind = ref<'info' | 'error' | 'duplicate'>('info')

// 待办展开状态按报告持久化：从证据包返回 / 刷新后仍停留在刚才点进的待办。
const UI_STORE_KEY = 'risk-report-desk:threshold-handover:ui'
function readExpandedKey(reportId: string, scenario: ThScenarioState): string | null {
  try {
    const raw = localStorage.getItem(UI_STORE_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    const key = map?.[reportId]
    if (typeof key === 'string' && scenario.todos.some(todo => todo.key === key)) return key
  } catch {
    // 存储不可用时回落到默认展开的原 45 待办。
  }
  return null
}
function persistExpandedKey(reportId: string, key: string | null): void {
  try {
    const raw = localStorage.getItem(UI_STORE_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, string | null>) : {}
    if (key) map[reportId] = key
    else delete map[reportId]
    localStorage.setItem(UI_STORE_KEY, JSON.stringify(map))
  } catch {
    // 忽略持久化失败。
  }
}
const defaultExpandedKey = `todo-indicator:${thFixture(report.value).reading45.rowId}`
const expandedKey = ref<string | null>(readExpandedKey(report.value, state.value) ?? defaultExpandedKey)
const historyOpen = ref(true)
const probeValue = ref('60')

const choice = ref<SignoffChoice>('trial_original')
const receiptBody = ref(signoffReceiptBody('trial_original', state.value))
const receiptNote = ref('')
const resampleValue = ref('')
const resetArmed = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

const dossierVersion = ref(0)
const dossier = computed(() => {
  void dossierVersion.value
  return readDossier(report.value)
})

const probeResults = computed<BasisComparison[]>(() => {
  const value = Number.parseFloat(probeValue.value)
  if (!Number.isFinite(value)) return []
  return evaluateParallel(value, state.value.bases)
})
const probeBreachCount = computed(() => probeResults.value.filter((item) => item.breached).length)

const d60 = computed<ThDetection>(() => state.value.detections.find((item) => item.kind === 'original60')!)
const d45 = computed<ThDetection>(() => state.value.detections.find((item) => item.kind === 'original45')!)
const history60 = computed(() => checkHistoricalConfig(d60.value, state.value.bases))

const currentSignoff = computed(() =>
  state.value.signoffs.find((item) => item.registrationKey === d45.value.key),
)
const resampleDetection = computed(() =>
  state.value.detections.find((item) => item.kind === 'resample' && item.parentKey === d45.value.key),
)

function isOriginal45(todo: ThTodo): boolean {
  return todo.detectionKey === d45.value.key
}

function isResampleTodo(todo: ThTodo): boolean {
  return state.value.detections.find((item) => item.key === todo.detectionKey)?.kind === 'resample'
}

function todoComparisons(todo: ThTodo): BasisComparison[] {
  return evaluateParallel(todo.value, state.value.bases)
}

function ownerLabel(owner: ThTodo['owner']): string {
  if (owner === 'regular') return '常规 50 已受理'
  if (owner === 'trial') return '试用 40 已受理'
  return '尚未受理'
}
function ownerBadgeClass(owner: ThTodo['owner']): string {
  if (owner === 'regular') return 'badge-regular'
  if (owner === 'trial') return 'badge-trial'
  return 'badge-none'
}
function stateLabel(status: ThTodo['state']): string {
  const map: Record<ThTodo['state'], string> = {
    closed_day: '白班已核结',
    open_unhandled: '未办理',
    await_mark: '待下一班按 40 标记',
    settled_regular: '已按 50 核结',
    await_mark_resample: '另采超限·待标记',
    normal_resample: '另采未超限',
    marked: '预警已发出',
  }
  return map[status]
}
function stateBadgeClass(status: ThTodo['state']): string {
  if (status === 'marked' || status === 'closed_day') return 'badge-ok'
  if (status === 'open_unhandled' || status === 'await_mark' || status === 'await_mark_resample') return 'badge-warn'
  return 'badge-muted'
}

function destinationBasisText(detection: ThDetection): string {
  if (detection.kind === 'original60') return '核对时刻适用：常规 TH-HD-REG-50（上限 50）'
  if (detection.kind === 'original45') return '交接小时双依据：常规 50 / 试用 40'
  return '试用依据 TH-HD-TRIAL-40（上限 40）'
}
function destinationKind(detection: ThDetection): string {
  if (detection.kind === 'original60') return 'regular-settled'
  const todo = state.value.todos.find((item) => item.detectionKey === detection.key)
  if (detection.kind === 'resample') return todo?.state === 'marked' ? 'trial-resample-alert' : 'trial-resample'
  if (todo?.owner === 'trial') return todo.state === 'marked' ? 'trial-original-alert' : 'trial-original'
  if (todo?.owner === 'regular') return 'regular-settled-45'
  return 'pending'
}
function destinationText(detection: ThDetection): string {
  const todo = state.value.todos.find((item) => item.detectionKey === detection.key)
  if (detection.kind === 'original60') return '白班已按常规上限 50 核结（预警 ALERT-20260911-060），当时配置可核对'
  if (detection.kind === 'original45') {
    if (!todo || todo.state === 'open_unhandled') return '尚未办理：待值班人提交签认，二选一确定去向'
    if (todo.owner === 'trial') {
      return todo.state === 'marked'
        ? `原检测归试用：已按 40 标记 ${todo.alertCode}，证据包可实收原 45 依据`
        : '原检测归试用：签认已提交，待下一班按 40 标记预警'
    }
    if (todo.owner === 'regular') return '原登记继续按常规上限 50 核结（45≤50，未超限）；试用改由另采样本承接'
  }
  if (detection.kind === 'resample') {
    if (todo?.state === 'marked') return `试用另起采样：另采 ${detection.value} 超限，已按 40 发出 ${todo.alertCode}`
    if (todo?.state === 'normal_resample') return `试用另采 ${detection.value} 未超 40，不发预警`
    return `试用另起采样：另采 ${detection.value} 已登记且超限，待按 40 标记`
  }
  return '—'
}

function evidenceLabel(todo: ThTodo): string {
  const section = dossier.value.sectionList.find(
    (item) => (todo.evidenceSectionId && item.id === todo.evidenceSectionId)
      || (item.kind === 'alert' && Number(item.source) === Number(todo.alertId)),
  )
  if (!section) return '尚未送入'
  if (section.decision === 'accepted') return '证据包已确认材料'
  if (section.decision === 'returned') return '证据包已退回'
  return '已入复核队列·待点确认'
}
function refreshDossier(): void {
  dossierVersion.value += 1
}

function setExpanded(key: string | null): void {
  expandedKey.value = key
  persistExpandedKey(report.value, key)
}

function toggleTodo(key: string): void {
  setExpanded(expandedKey.value === key ? null : key)
}

function applyTemplate(choiceValue: SignoffChoice): void {
  receiptBody.value = signoffReceiptBody(choiceValue, state.value)
}

function showOutcome(outcome: ActionOutcome): void {
  state.value = outcome.state
  message.value = outcome.message
  messageKind.value = outcome.ok ? (outcome.duplicate ? 'duplicate' : 'info') : 'error'
  if (outcome.ok) refreshDossier()
}

function submitSignoffForm(): void {
  const outcome = submitSignoff({
    report: report.value,
    choice: choice.value,
    body: receiptBody.value,
    note: receiptNote.value,
  })
  showOutcome(outcome)
  if (outcome.ok && !outcome.duplicate) {
    // 方案 B 后自动展开另采待办所在卡片（另采待办在登记后才出现，这里先保持 45 卡片）。
    receiptNote.value = ''
  }
}

function resubmitSignoff(): void {
  const outcome = submitSignoff({
    report: report.value,
    choice: choice.value,
    body: receiptBody.value,
    note: receiptNote.value,
  })
  showOutcome(outcome)
}

function runProbe(): void {
  // computed 已随输入更新；按钮仅用于表单提交语义与可测试性。
}

function submitResample(): void {
  const outcome = registerResample({ report: report.value, value: resampleValue.value })
  showOutcome(outcome)
  if (outcome.ok && !outcome.duplicate) {
    resampleValue.value = ''
    const created = outcome.state.detections.find((item) => item.kind === 'resample')
    if (created) setExpanded(`todo-${created.key}`)
  }
}

function markTodo(todo: ThTodo): void {
  const outcome = markWarning({ report: report.value, todoKey: todo.key })
  showOutcome(outcome)
  if (outcome.ok) {
    // 保持当前待办展开，结果按钮就地回写。
    setExpanded(todo.key)
  }
}

function sendEvidence(todo: ThTodo): void {
  const outcome = sendWarningToDossier(report.value, todo.key)
  showOutcome(outcome)
}

function onReset(): void {
  if (!resetArmed.value) {
    resetArmed.value = true
    if (resetTimer) clearTimeout(resetTimer)
    resetTimer = setTimeout(() => { resetArmed.value = false }, 4000)
    return
  }
  if (resetTimer) clearTimeout(resetTimer)
  resetArmed.value = false
  state.value = resetScenario(report.value)
  message.value = '本班演练数据已重置为初始场景。'
  messageKind.value = 'info'
  choice.value = 'trial_original'
  receiptBody.value = signoffReceiptBody('trial_original', state.value)
  receiptNote.value = ''
  resampleValue.value = ''
  setExpanded(`todo-indicator:${thFixture(report.value).reading45.rowId}`)
  refreshDossier()
}

watch(report, (value) => {
  state.value = loadScenario(value)
  message.value = ''
  messageKind.value = 'info'
  choice.value = 'trial_original'
  receiptBody.value = signoffReceiptBody('trial_original', state.value)
  receiptNote.value = ''
  resampleValue.value = ''
  probeValue.value = '60'
  historyOpen.value = true
  const fallback = `todo-indicator:${thFixture(value).reading45.rowId}`
  expandedKey.value = readExpandedKey(value, state.value) ?? fallback
  refreshDossier()
})

function onFocus(): void {
  refreshDossier()
}
onMounted(() => window.addEventListener('focus', onFocus))
onUnmounted(() => window.removeEventListener('focus', onFocus))
</script>

<style scoped>
.th-view { display: grid; gap: 16px; }
.th-head-actions { align-items: flex-end; }
.th-report-pick select { min-width: 280px; font: inherit; padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; }
.th-status { margin: 0; padding: 10px 14px; border-radius: 8px; background: #e6ede7; border: 1px solid #cfdbd5; font-size: 13px; line-height: 1.6; }
.th-status.is-error { background: #fef2f2; border-color: #f3b4ad; color: #b42318; }
.th-status.is-duplicate { background: #fff7e6; border-color: #e7c98f; color: #8a5a12; }
.th-card { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 18px 20px; display: grid; gap: 14px; }
.th-card h3 { margin: 0; font-size: 17px; color: #163e32; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.th-context-sub { font-size: 12px; color: #50665e; font-weight: 400; }
.th-context-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 18px; margin: 0; }
.th-context-grid dt { font-size: 12px; color: #50665e; margin-bottom: 2px; }
.th-context-grid dd { margin: 0; font-size: 14px; font-weight: 600; }
.th-basis-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
.th-basis { border: 1px solid #cfdbd5; border-radius: 10px; padding: 14px 16px; display: grid; gap: 8px; background: #fafcf9; }
.th-basis.is-regular { border-top: 4px solid #175849; }
.th-basis.is-trial { border-top: 4px solid #ab6e29; }
.th-basis-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.th-basis-upper { font-size: 22px; font-family: "IBM Plex Mono", monospace; color: #163e32; }
.th-basis h4 { margin: 0; font-size: 15px; }
.th-facts { margin: 0; display: grid; gap: 6px; }
.th-facts > div { display: grid; grid-template-columns: 84px 1fr; gap: 8px; font-size: 13px; line-height: 1.5; }
.th-facts dt { color: #50665e; }
.th-facts dd { margin: 0; }
.th-badge { display: inline-block; font-size: 12px; padding: 2px 10px; border-radius: 999px; white-space: nowrap; background: #eef2f7; color: #344e40; border: 1px solid transparent; }
.badge-regular { background: #dce9cc; color: #163e32; }
.badge-trial { background: #f7e4c8; color: #8a5a12; }
.badge-none { background: #eef2f7; color: #64748b; }
.badge-ok { background: #dcf3e3; color: #166534; }
.badge-warn { background: #fdeecd; color: #92600a; }
.badge-muted { background: #eceff1; color: #546e7a; }
.th-parallel { border-top: 1px dashed #cfdbd5; padding-top: 14px; display: grid; gap: 10px; }
.th-parallel h4 { margin: 0; font-size: 14px; color: #344e40; }
.th-probe { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
.th-probe-label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #50665e; }
.th-probe-label input { width: 120px; font: inherit; padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; }
.th-compare-table td, .th-compare-table th { font-size: 13px; }
.th-breach-text { color: #b42318; }
.th-ok-text { color: #166534; }
.th-parallel-summary { margin: 0; font-size: 14px; line-height: 1.7; background: #f8faf8; border: 1px solid #e2e8e2; border-radius: 8px; padding: 10px 14px; }
.th-muted { color: #50665e; font-size: 12px; }
.th-reading { font-size: 17px; font-family: "IBM Plex Mono", monospace; }
.th-destination-cell { font-size: 13px; line-height: 1.6; }
.th-history { border: 1px solid #cfdbd5; border-radius: 10px; padding: 12px 14px; display: grid; gap: 10px; background: #fbfcfb; }
.th-history-body { font-size: 13px; line-height: 1.7; display: grid; gap: 8px; }
.th-history-body p { margin: 0; }
.th-history-list { margin: 0; padding-left: 20px; display: grid; gap: 4px; }
.th-todo-list { display: grid; gap: 10px; }
.th-todo { border: 1px solid #cfdbd5; border-radius: 10px; background: #fff; overflow: hidden; }
.th-todo.is-open { border-color: #175849; box-shadow: 0 4px 14px rgb(23 60 50 / 8%); }
.th-todo-head { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 16px; background: #f8faf8; border: none; cursor: pointer; text-align: left; font: inherit; flex-wrap: wrap; }
.th-todo-title { font-weight: 600; font-size: 14px; color: #192e27; }
.th-todo-badges { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.th-todo-chevron { font-size: 12px; color: #175849; }
.th-todo-body { padding: 14px 16px; display: grid; gap: 12px; border-top: 1px solid #e2e8e2; }
.th-todo-result { margin: 0; font-size: 13px; line-height: 1.7; background: #f4f8f4; border-radius: 8px; padding: 10px 12px; }
.th-action-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.th-pill { display: inline-block; font-size: 12px; padding: 4px 12px; border-radius: 999px; }
.th-pill-ok { background: #dcf3e3; color: #166534; }
.th-pill-trial { background: #f7e4c8; color: #8a5a12; }
.th-pill-regular { background: #dce9cc; color: #163e32; }
.th-signoff-form { display: grid; gap: 12px; border: 1px dashed #9eafa4; border-radius: 10px; padding: 14px; background: #fcfdfc; }
.th-signoff-form h4 { margin: 0; font-size: 14px; color: #163e32; }
.th-choice-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; }
.th-choice { display: flex; gap: 10px; align-items: flex-start; border: 1px solid #cfdbd5; border-radius: 10px; padding: 12px; cursor: pointer; background: #fff; }
.th-choice.selected { border-color: #175849; background: #f0f6f0; box-shadow: inset 0 0 0 1px #175849; }
.th-choice input { margin-top: 3px; }
.th-choice strong { display: block; font-size: 13px; margin-bottom: 4px; }
.th-choice small { color: #50665e; font-size: 12px; line-height: 1.6; }
.th-field { display: grid; gap: 6px; font-size: 13px; color: #344e40; }
.th-field textarea, .th-field input { width: 100%; font: inherit; padding: 8px 10px; border: 1px solid #9eafa4; border-radius: 6px; }
.th-field textarea { min-height: 84px; }
.th-inline-field { max-width: 320px; }
.th-template-btn { justify-self: start; font-size: 12px; }
.th-branch { display: grid; gap: 10px; }
.th-signoff-summary { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.th-receipt-inline { border-left: 3px solid #708c70; background: #f8faf8; padding: 10px 14px; border-radius: 0 8px 8px 0; font-size: 13px; line-height: 1.7; }
.th-guard { margin: 0; font-size: 13px; line-height: 1.7; color: #8a5a12; background: #fff7e6; border: 1px solid #e7c98f; border-radius: 8px; padding: 10px 12px; }
.th-evidence-flow { display: grid; gap: 10px; border: 1px solid #d8e4d8; border-radius: 10px; padding: 12px; background: #fbfdfb; }
.th-marked-line { margin: 0; font-size: 13px; line-height: 1.7; }
.th-evidence-decision { font-size: 12px; color: #344e40; background: #e6ede7; border-radius: 999px; padding: 4px 12px; }
.th-receipt { border: 1px solid #cfdbd5; border-radius: 10px; padding: 12px 16px; display: grid; gap: 8px; background: #fcfdfc; }
.th-receipt-head { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 14px; }
.th-receipt-body { font-size: 13px; line-height: 1.8; }
.th-receipt-body :deep(p) { margin: 0 0 8px; }
.th-receipt-body :deep(strong) { color: #163e32; }
.th-receipt-body :deep(blockquote) { margin: 8px 0; padding: 8px 14px; border-left: 4px solid #ab6e29; background: #f7e4c8; border-radius: 0 8px 8px 0; color: #5c4413; }
.th-receipt-inline :deep(p) { margin: 0 0 8px; }
.th-receipt-inline :deep(blockquote) { margin: 8px 0; padding: 6px 12px; border-left: 3px solid #ab6e29; background: #f7e4c8; border-radius: 0 8px 8px 0; color: #5c4413; }
.th-receipt-note { margin: 0; font-size: 12px; color: #50665e; line-height: 1.7; border-top: 1px dashed #cfdbd5; padding-top: 8px; }
.th-note-label { font-weight: 600; color: #344e40; }
.th-ledger-list, .th-event-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.th-ledger-list li, .th-event-list li { display: grid; grid-template-columns: 132px 1fr; gap: 10px; font-size: 13px; line-height: 1.6; padding: 6px 0; border-bottom: 1px solid #f0f2f5; }
.th-ledger-list time, .th-event-list time { color: #50665e; font-family: "IBM Plex Mono", monospace; font-size: 12px; }
.th-event-list { margin-top: 10px; }
.th-footer { display: flex; justify-content: space-between; gap: 12px; align-items: center; flex-wrap: wrap; font-size: 12px; color: #50665e; }
@media (max-width: 720px) {
  .th-card { padding: 14px; }
  .th-report-pick select { min-width: 0; width: 100%; }
  .th-ledger-list li, .th-event-list li { grid-template-columns: 1fr; gap: 2px; }
}
</style>
