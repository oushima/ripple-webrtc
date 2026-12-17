<script setup lang="ts" vapor>
import { onMounted, onUnmounted, ref, watch, nextTick } from 'vue'
import { Smile, ArrowUp, ImagePlay } from 'lucide'
import Icon from './Icon.vue'
import { stickers, type Messages } from './messages'
import symbols from './faces.svg?raw'

const props = defineProps<{ messages: Messages }>()
const { log, draft, error, sending, unread, open } = props.messages
const tray = ref(false)
const scroll = ref<HTMLElement>(),
  file = ref<HTMLInputElement>()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const still = ref(reduced.matches)
const reveal = ref(new Set<number>())
function play(key: number) {
  if (reveal.value.has(key)) reveal.value.delete(key)
  else reveal.value.add(key)
}
function updateMotion() {
  still.value = reduced.matches
  reveal.value.clear()
}
function bottom(instant = false) {
  void nextTick(() => {
    const s = scroll.value
    if (s) s.scrollTo({ top: s.scrollHeight, behavior: instant || still.value ? 'instant' : 'smooth' })
  })
}
onMounted(() => {
  open.value = true
  unread.value = 0
  reduced.addEventListener('change', updateMotion)
  bottom(true)
})
onUnmounted(() => {
  open.value = false
  reduced.removeEventListener('change', updateMotion)
})
watch(log, () => {
  const s = scroll.value
  if (!s || s.scrollHeight - s.scrollTop - s.clientHeight < 70 || log.value.at(-1)?.mine) bottom()
})
watch(tray, () => bottom())
function imageReady(e: Event) {
  const s = scroll.value
  if (
    s &&
    e.target instanceof HTMLImageElement &&
    s.scrollHeight - s.scrollTop - s.clientHeight < 70 + e.target.clientHeight
  )
    bottom()
}
function submit() {
  const text = draft.value.trim()
  if (!text) return
  void props.messages.send({ text })
}
function choose() {
  const f = file.value?.files?.[0]
  if (!f || !file.value) return
  file.value.value = ''
  void props.messages.send({}, f)
}
function face(index: number) {
  void props.messages.send({ face: index })
  tray.value = false
}
</script>
<template>
  <div class="chat">
    <!-- Only the hash-pinned local sprite is inserted. Peer text is interpolated. -->
    <div class="symbols" aria-hidden="true" v-html="symbols"></div>
    <div ref="scroll" class="conversation" role="log" aria-label="Call messages" aria-live="polite">
      <p v-if="!log.length" class="chat-empty">
        Only people in this call receive messages. Chat clears when you leave.
      </p>
      <TransitionGroup name="pop">
        <div v-for="m in log" :key="m.key" class="message" :class="{ mine: m.mine }">
          <small v-if="!m.mine">{{ m.name }}</small>
          <span class="bubble" v-if="m.text" dir="auto">{{ m.text }}</span>
          <svg
            v-else-if="m.face !== undefined"
            class="sticker"
            :class="'pose-' + (m.face % 4)"
            viewBox="0 0 100 100"
            role="img"
            :aria-label="stickers[m.face]"
          >
            <use :href="'#face-' + m.face" />
          </svg>
          <button
            v-else-if="m.url"
            type="button"
            class="gif"
            @click="play(m.key)"
            :aria-label="still === reveal.has(m.key) ? 'Hide GIF' : 'Play GIF'"
          >
            <img v-if="still === reveal.has(m.key)" :src="m.url" alt="Shared GIF" @load="imageReady" />
            <span v-else>Play GIF</span>
          </button>
        </div>
      </TransitionGroup>
    </div>
    <Transition name="pop">
      <div class="sticker-tray" v-if="tray" role="group" aria-label="Animated stickers">
        <button
          v-for="(label, i) in stickers"
          :key="label"
          type="button"
          :aria-label="label"
          :disabled="sending"
          @click="face(i)"
        >
          <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (i % 4)" aria-hidden="true">
            <use :href="'#face-' + i" />
          </svg>
        </button>
      </div>
    </Transition>
    <Transition name="pop"
      ><p class="error" role="alert" v-if="error">{{ error }}</p></Transition
    >
    <form class="compose" @submit.prevent="submit">
      <button
        type="button"
        class="round"
        :aria-pressed="tray"
        aria-label="Stickers"
        @click="tray = !tray"
      >
        <Icon :icon="Smile" />
      </button>
      <button
        type="button"
        class="round"
        aria-label="Send GIF"
        :disabled="sending"
        @click="file?.click()"
      >
        <Icon :icon="ImagePlay" />
      </button>
      <input ref="file" type="file" hidden accept="image/gif" aria-label="Choose GIF" @change="choose" />
      <input
        type="text"
        maxlength="2000"
        aria-label="Message"
        enterkeyhint="send"
        autocomplete="off"
        placeholder="Message"
        v-model="draft"
        :disabled="sending"
      />
      <button class="round" type="submit" :disabled="sending || !draft.trim()" aria-label="Send message">
        <Icon :icon="ArrowUp" />
      </button>
    </form>
    <small>{{ sending ? 'Sending to the call' : 'Session only · GIFs up to 2 MB' }}</small>
  </div>
</template>
