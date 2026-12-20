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
  if (!opened.value || !a || !p?.isConnected) return
  // KEEP: the agenda wrapper stretched 335px beyond the trigger (meeting-actions.spec.ts).
  const b = (a.querySelector(':scope > button') ?? a).getBoundingClientRect()
  if (!b.width || !b.height) {
    close()
    return
  }
  if (p.showPopover && !p.matches(':popover-open')) p.showPopover()
  // A wide field-style trigger gets a menu exactly as wide as itself; small buttons keep their own width.
  // KEEP: measure the trigger button, not the anchor box. The anchor can stretch across its row,
  // which made the tile's small options menu as wide as the tile (owner, 18 Dec 2026).
  if (b.width >= 200 && !props.calendar) {
    p.style.width = b.width + 'px'
    p.style.minWidth = b.width + 'px'
    p.style.maxWidth = b.width + 'px'
  } else {
    p.style.width = ''
    p.style.minWidth = ''
    p.style.maxWidth = ''
  }
  const w = p.offsetWidth
  const x =
    props.align === 'end' ? b.right - w : props.align === 'center' ? b.x + (b.width - w) / 2 : b.x
  const viewport = window.visualViewport
  const top = viewport?.offsetTop ?? 0,
    left = viewport?.offsetLeft ?? 0
  const right = left + (viewport?.width ?? innerWidth),
    bottom = top + (viewport?.height ?? innerHeight)
  const gap = 8,
    edge = 12
  const below = bottom - b.bottom - edge - gap,
    above = b.top - top - edge - gap
  const flip = props.above
    ? above >= p.scrollHeight || above > below
    : below < p.scrollHeight && above > below
  if (Math.max(above, below) < 48 || b.bottom < top || b.top > bottom) {
    close()
    return
  }
  const start = Math.max(left + edge, Math.min(right - w - edge, x))
  const origin = Math.min(w, Math.max(0, b.left + b.width / 2 - start))
  p.style.setProperty('--reveal', flip ? '6px' : '-6px')
  Object.assign(p.style, {
    left: start + 'px',
    top: flip ? 'auto' : b.bottom + gap + 'px',
    bottom: flip ? innerHeight - b.top + gap + 'px' : 'auto',
    maxHeight: Math.max(48, flip ? above : below) + 'px',
    transformOrigin: origin + 'px ' + (flip ? 'bottom' : 'top'),
  })
}
function close(focus = false) {
  opened.value = false
  if (focus) anchor.value?.querySelector('button')?.focus({ preventScroll: true })
}
function outside(e: Event) {
  // KEEP: WebKit focuses the enclosing dialog between pointerdown and
  // pointerup on menu buttons. Closing then sends the click to the form
  // underneath (meeting-actions.spec.ts, Choose photo).
  if (e.type === 'focusin' && e.target === anchor.value?.closest('dialog')) return
  if (e.target instanceof Node && !anchor.value?.contains(e.target) && !panel.value?.contains(e.target))
    close()
}
const enabledItems = 'button:not(:disabled), a[href]'
function keyboard(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close(true)
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const items = Array.from(panel.value?.querySelectorAll<HTMLElement>(enabledItems) ?? [])
  if (!items.length) return
  e.preventDefault()
  const i = items.indexOf(document.activeElement as HTMLElement)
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
    if (!opened.value) return
    place()
    if (document.documentElement.dataset.keyboard === 'true') {
      const p = panel.value
      ;(
        p?.querySelector<HTMLButtonElement>('[aria-checked=true]') ??
        p?.querySelector<HTMLElement>(enabledItems)
      )?.focus({ preventScroll: true })
    }
  })
}
function onDocKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && opened.value) {
    e.preventDefault()
    e.stopImmediatePropagation()
    close(true)
  }
}
let observer: ResizeObserver | undefined
function clear() {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('focusin', outside, true)
  document.removeEventListener('keydown', onDocKeydown, true)
  window.removeEventListener('resize', place)
  window.visualViewport?.removeEventListener('resize', place)
  window.visualViewport?.removeEventListener('scroll', place)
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
  document.addEventListener('keydown', onDocKeydown, true)
  window.addEventListener('resize', place)
  window.visualViewport?.addEventListener('resize', place)
  window.visualViewport?.addEventListener('scroll', place)
  document.addEventListener('scroll', place, true)
  await nextTick()
  if (panel.value && visible && opened.value) observer?.observe(panel.value)
})
onBeforeUnmount(clear)
</script>
<template>
  <div class="menu-anchor" ref="anchor" @keydown.esc.stop="close(true)">
    <slot name="trigger" :toggle="toggle" :expanded="opened" />
    <Transition name="picker">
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
