<script setup lang="ts" vapor>
import { ref, watchEffect } from 'vue'
import { createElement, type IconNode } from 'lucide'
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
    if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      node.animate(
        [
          { opacity: 0.2, transform: 'scale(.8)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      )
  },
  { flush: 'post' },
)
</script>
<template><span ref="el" class="icon" aria-hidden="true"></span></template>
