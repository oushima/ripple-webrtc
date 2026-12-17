<script setup lang="ts" vapor>
import { ref, watchEffect } from 'vue'
import { createElement, type IconNode } from 'lucide'
const props = defineProps<{ icon: IconNode }>()
const el = ref<HTMLElement>()
watchEffect(
  () => {
    const node = el.value
    if (!node) return
    node.replaceChildren(
      createElement(props.icon, { 'stroke-width': '2.1', width: '100%', height: '100%' }),
    )
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      node.animate(
        [
          { opacity: 0.3, transform: 'scale(.93)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 150, easing: 'linear' },
      )
  },
  { flush: 'post' },
)
</script>
<template><span ref="el" class="icon" aria-hidden="true"></span></template>
