<script setup lang="ts" vapor>
import { onMounted, onBeforeUnmount, ref, nextTick, watch } from 'vue'
const props = defineProps<{
  label: string
  align?: 'start' | 'end' | 'center'
  above?: boolean
  calendar?: boolean
}>()
const emit = defineEmits<{ open: [] }>()
const opened = ref(false),
  anchor = ref<HTMLElement>(),
  panel = ref<HTMLElement>()
function place() {
  const a = anchor.value,
    p = panel.value
  if (!a || !p) return
  const b = a.getBoundingClientRect()
  if (p.showPopover && !p.matches(':popover-open')) p.showPopover()
  const w = p.offsetWidth
  const x =
    props.align === 'end' ? b.right - w : props.align === 'center' ? b.x + (b.width - w) / 2 : b.x
  const below = innerHeight - b.bottom - 12,
    above = b.top - 12
  const flip = props.above
    ? above >= p.scrollHeight || above > below
    : below < p.scrollHeight && above > below
  Object.assign(p.style, {
    left: Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px',
    top: flip ? 'auto' : b.bottom + 'px',
    bottom: flip ? innerHeight - b.top + 'px' : 'auto',
    maxHeight: Math.max(72, flip ? above : below) + 'px',
    transformOrigin: flip ? 'bottom' : 'top',
  })
}
function close(focus = false) {
  opened.value = false
  if (focus) anchor.value?.querySelector('button')?.focus({ preventScroll: true })
}
function outside(e: Event) {
  if (e.target instanceof Node && !anchor.value?.contains(e.target) && !panel.value?.contains(e.target))
    close()
}
function keyboard(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close(true)
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const items = Array.from(
    panel.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
  )
  if (!items.length) return
  e.preventDefault()
  const i = items.indexOf(document.activeElement as HTMLButtonElement)
  const index =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? items.length - 1
        : (i + items.length + (e.key === 'ArrowDown' ? 1 : -1)) % items.length
  items[index].focus()
}
function toggle() {
  opened.value = !opened.value
  if (!opened.value) return
  emit('open')
  void nextTick(() => {
    place()
    const p = panel.value
    ;(
      p?.querySelector<HTMLButtonElement>('[aria-checked=true]') ??
      p?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    )?.focus({ preventScroll: true })
  })
}
let observer: ResizeObserver | undefined
function clear() {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('focusin', outside, true)
  window.removeEventListener('resize', place)
  document.removeEventListener('scroll', place, true)
  observer?.disconnect()
}
onMounted(() => {
  observer = new ResizeObserver(place)
})
watch(opened, async (visible) => {
  clear()
  if (!visible) return
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('focusin', outside, true)
  window.addEventListener('resize', place)
  document.addEventListener('scroll', place, true)
  await nextTick()
  if (panel.value && visible && opened.value) observer?.observe(panel.value)
})
onBeforeUnmount(clear)
</script>
<template>
  <div class="menu-anchor" ref="anchor" @keydown.esc.stop="close(true)">
    <slot name="trigger" :toggle="toggle" :expanded="opened" />
    <Transition name="menu">
      <div
        v-if="opened"
        ref="panel"
        popover="manual"
        class="menu-list"
        :role="calendar ? 'group' : 'menu'"
        :aria-label="props.label"
        @keydown="keyboard"
        @click="close()"
      >
        <slot />
      </div>
    </Transition>
  </div>
</template>
