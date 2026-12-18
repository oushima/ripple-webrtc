<script setup lang="ts" vapor>
import { onMounted, ref } from 'vue'
import { ClipboardPaste, X } from 'lucide'
import Icon from './Icon.vue'
// Six boxes for a six-digit Ripple code. One real input sits over the boxes, so typing, paste,
// backspace and one-time-code autofill all work natively; only digits are kept, at most six.
const code = defineModel<string>({ required: true })
defineProps<{ label: string }>()
const input = ref<HTMLInputElement>()
const focused = ref(false)
const pasteFailed = ref(false)
// The boxes take the cursor as soon as they appear, so typing or Command + V works straight away.
onMounted(() => requestAnimationFrame(() => input.value?.focus({ preventScroll: true })))
function digits(value: string) {
  return value.replace(/\D/g, '').slice(0, 6)
}
function typed(e: Event) {
  const el = e.target as HTMLInputElement
  const clean = digits(el.value)
  if (el.value !== clean) el.value = clean
  code.value = clean
}
// KEEP: no maxlength on the input. It cut a pasted "Code: 123 456" to "Code: " before the digits
// were picked out, so Ctrl or Command + V did nothing.
function pasted(e: ClipboardEvent) {
  const text = e.clipboardData?.getData('text') ?? ''
  e.preventDefault()
  code.value = digits(text)
  if (input.value) input.value.value = code.value
}
async function paste() {
  pasteFailed.value = false
  try {
    code.value = digits(await navigator.clipboard.readText())
  } catch {
    pasteFailed.value = true
  }
  input.value?.focus()
}
function clear() {
  code.value = ''
  input.value?.focus()
}
</script>
<template>
  <div class="code-entry">
    <div class="code-boxes" :class="{ focused }" @pointerdown.prevent="input?.focus()">
      <input
        ref="input"
        class="code-input"
        :value="code"
        :aria-label="label"
        inputmode="numeric"
        pattern="[0-9]*"
        autocomplete="one-time-code"
        @input="typed"
        @paste="pasted"
        @focus="focused = true"
        @blur="focused = false"
      />
      <span
        v-for="i in 6"
        :key="i"
        class="code-box"
        :class="{ filled: code.length >= i, current: focused && code.length === i - 1 }"
        aria-hidden="true"
        >{{ code[i - 1] ?? '' }}</span
      >
    </div>
    <div class="code-actions">
      <button type="button" class="code-action" @click="paste">
        <Icon :icon="ClipboardPaste" />Paste
      </button>
      <button type="button" class="code-action" :disabled="!code" @click="clear">
        <Icon :icon="X" />Clear
      </button>
    </div>
    <p v-if="pasteFailed" class="code-hint" role="status">
      The browser did not allow reading the clipboard. Press and hold a box to paste.
    </p>
  </div>
</template>
