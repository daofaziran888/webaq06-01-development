<template><div ref="root" /></template>

<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { reportContent, type Audience } from '@/dossier/content'

const props = defineProps<{ body: string; audience: Audience }>()
const root = ref<HTMLDivElement>()
watchEffect(() => root.value?.replaceChildren(reportContent(props.body, props.audience)))
</script>
