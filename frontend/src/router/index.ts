import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import ReportDossier from '@/views/ReportDossier.vue'
import DossierIntake from '@/views/DossierIntake.vue'
import ThresholdHandoverView from '@/views/ThresholdHandoverView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/dossier/intake', name: 'dossier-intake', component: DossierIntake },
    { path: '/dossier', name: 'dossier', component: ReportDossier },
    {
      path: '/threshold-handover',
      name: 'threshold-handover',
      component: ThresholdHandoverView,
      alias: ['/threshold-handover-view', '/handover-threshold'],
    },
    { path: '/workbench/:moduleKey', name: 'workbench-alias', component: WorkbenchView, props: true },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
