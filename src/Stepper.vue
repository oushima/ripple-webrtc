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
  }>(),
  {
    min: 0,
    max: 99,
    step: 1,
    label: 'Value',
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

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
    e.preventDefault()
    inc()
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
    e.preventDefault()
    dec()
  } else if (e.key === 'Home') {
    e.preventDefault()
    emit('update:modelValue', props.min)
  } else if (e.key === 'End') {
    e.preventDefault()
    emit('update:modelValue', props.max)
  }
}
</script>
<template>
  <div
    class="ripple-stepper"
    role="spinbutton"
    tabindex="0"
    :aria-label="label"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="modelValue"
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
    <span class="ripple-stepper-val">{{ modelValue }}</span>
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
