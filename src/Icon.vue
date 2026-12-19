<script setup lang="ts" vapor>
import { ref, watchEffect } from 'vue'
import { createElement, type IconNode } from 'lucide'
import { easeOut, runMotion } from './motion'
const props = defineProps<{ icon: IconNode }>()
const el = ref<HTMLElement>()
// Animate only when the glyph changes (mute to unmute), never on mount: every
// sheet opened with up to 14 icon blinks stacked on its entrance (motion-08).
let shown: IconNode | undefined
watchEffect(
  () => {
    const node = el.value
    if (!node) return
    node.replaceChildren(
      createElement(props.icon, { 'stroke-width': '2.1', width: '100%', height: '100%' }),
    )
    const changed = shown !== undefined && shown !== props.icon
    shown = props.icon
    if (changed)
      runMotion(
        node,
        { opacity: [0.2, 1], transform: ['scale(0.8)', 'scale(1)'] },
        { duration: 0.26, ease: easeOut },
      )
  },
  { flush: 'post' },
)
</script>
<template><span ref="el" class="icon" aria-hidden="true"></span></template>
