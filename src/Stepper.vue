<script setup lang="ts" vapor>
import { Minus, Plus } from 'lucide'
import Icon from './Icon.vue'

const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    label?: string
    editable?: boolean
    inputId?: string
    full?: boolean
  }>(),
  {
    min: 0,
    max: 99,
    step: 1,
    label: 'Value',
    editable: false,
    inputId: undefined,
    full: false,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

function clamp(v: number) {
  return Math.max(props.min, Math.min(props.max, Math.round(v)))
}

function dec() {
  if (props.modelValue > props.min) emit('update:modelValue', clamp(props.modelValue - props.step))
}

function inc() {
  if (props.modelValue < props.max) emit('update:modelValue', clamp(props.modelValue + props.step))
}

function onInput(e: Event) {
  const el = e.target as HTMLInputElement
  const raw = el.value.replace(/[^\d]/g, '')
  if (!raw) {
    emit('update:modelValue', props.min)
    return
  }
  const next = clamp(Number(raw))
  emit('update:modelValue', next)
  if (el.value !== String(next)) el.value = String(next)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowUp' || (!props.editable && e.key === 'ArrowRight')) {
    e.preventDefault()
    inc()
  } else if (e.key === 'ArrowDown' || (!props.editable && e.key === 'ArrowLeft')) {
    e.preventDefault()
    dec()
  } else if (!props.editable && e.key === 'Home') {
    e.preventDefault()
    emit('update:modelValue', props.min)
  } else if (!props.editable && e.key === 'End') {
    e.preventDefault()
    emit('update:modelValue', props.max)
  }
}
</script>
<template>
  <div
    class="ripple-stepper"
    :class="{ full }"
    :role="editable ? undefined : 'spinbutton'"
    :tabindex="editable ? undefined : 0"
    :aria-label="editable ? undefined : label"
    :aria-valuemin="editable ? undefined : min"
    :aria-valuemax="editable ? undefined : max"
    :aria-valuenow="editable ? undefined : modelValue"
    @keydown="onKeydown"
  >
    <button
      type="button"
      class="ripple-stepper-btn"
      tabindex="-1"
      :aria-label="'Decrease ' + label.toLowerCase()"
      :disabled="modelValue <= min"
      @click="dec"
    >
      <Icon :icon="Minus" />
    </button>
    <input
      v-if="editable"
      :id="inputId"
      class="ripple-stepper-input"
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      :aria-label="label"
      :value="String(modelValue)"
      @input="onInput"
    />
    <span v-else class="ripple-stepper-val">{{ modelValue }}</span>
    <button
      type="button"
      class="ripple-stepper-btn"
      tabindex="-1"
      :aria-label="'Increase ' + label.toLowerCase()"
      :disabled="modelValue >= max"
      @click="inc"
    >
      <Icon :icon="Plus" />
    </button>
  </div>
</template>
