<script setup lang="ts" vapor>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Camera } from 'lucide'
import Icon from './Icon.vue'
// Take a profile photo with the camera: a live view and one button. The picture then goes to the
// normal photo editor for cropping. The camera is released as soon as this page closes.
const emit = defineEmits<{ photo: [file: File] }>()
const view = ref<HTMLVideoElement>()
const problem = ref('')
let stream: MediaStream | undefined
onMounted(async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    if (view.value) view.value.srcObject = stream
  } catch {
    problem.value = 'The camera is not available. Check camera access in Permissions.'
  }
})
onBeforeUnmount(() => stream?.getTracks().forEach((t) => t.stop()))
function take() {
  const video = view.value
  if (!video?.videoWidth) return
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const ctx = canvas.getContext('2d')!
  // Saved as people see you, not mirrored like the live view.
  ctx.drawImage(video, 0, 0)
  canvas.toBlob(
    (blob) => blob && emit('photo', new File([blob], 'photo.jpg', { type: 'image/jpeg' })),
    'image/jpeg',
    0.92,
  )
}
</script>
<template>
  <div class="take-photo">
    <video ref="view" autoplay playsinline muted aria-label="Camera"></video>
    <p v-if="problem" class="error" role="status">{{ problem }}</p>
    <button type="button" class="pill primary" :disabled="!!problem" @click="take">
      <Icon :icon="Camera" /><span>Take photo</span>
    </button>
  </div>
</template>
