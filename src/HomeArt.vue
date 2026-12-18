<script setup lang="ts" vapor>
defineProps<{ calls: boolean }>()
</script>

<template>
  <!-- KEEP: each viewBox is cropped to the drawing (measured ink bounds), so the empty state is
       centred on what you see, not on blank margins inside the picture (owner, 18 Dec 2026). -->
  <svg v-if="calls" class="home-art" width="352" height="141" viewBox="0 5 352 141" aria-hidden="true">
    <image href="/calls-09c33902.webp" width="352" height="150" />
    <path
      class="greeting"
      d="M253 37l4-8M267 57l10 1"
      stroke="#e74837"
      stroke-width="2"
      stroke-linecap="round"
      opacity="0"
    />
  </svg>
  <svg
    v-else
    class="home-art meetings-art"
    width="320"
    height="158"
    viewBox="0 12 320 158"
    aria-hidden="true"
  >
    <image href="/meetings-cd1425dc.webp" width="320" height="180" />
    <path class="plum-petal" d="M60 52q-6 2-6 7c5 0 7-3 6-7Z" fill="#ec5341" opacity="0" />
  </svg>
</template>

<style scoped>
/* KEEP: the floating tabs covered the bottom of the laptop at 320 × 568.
   The home-art browser test checks the actual bounds of both. */
@media (max-width: 430px) and (max-height: 610px) and (orientation: portrait) {
  .meetings-art {
    max-height: 14svh;
  }
}

/* KEEP: animate only the accent twice, then leave the page idle. */
@media (prefers-reduced-motion: no-preference) {
  .plum-petal {
    transform-box: fill-box;
    transform-origin: center;
    animation: fall 5s ease-in-out 2;
  }
  .greeting {
    animation: hello 5s ease-out 2;
  }
}
@keyframes fall {
  0%,
  78%,
  100% {
    opacity: 0;
  }
  0% {
    transform: translate(0, 0) rotate(0deg);
  }
  20% {
    opacity: 1;
    transform: translate(8px, 11px) rotate(32deg);
  }
  53% {
    opacity: 1;
    transform: translate(-2px, 24px) rotate(-35deg);
  }
  78%,
  100% {
    transform: translate(7px, 36px) rotate(15deg);
  }
}
@keyframes hello {
  0%,
  18%,
  36%,
  100% {
    opacity: 0;
    transform: translate(0, 0);
  }
  8%,
  26% {
    opacity: 1;
    transform: translate(2px, -1px);
  }
}
</style>
