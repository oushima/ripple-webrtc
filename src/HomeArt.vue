<script setup lang="ts" vapor>
defineProps<{ calls: boolean; contacts?: boolean }>()
</script>

<template>
  <!-- Pure inline vector optical emblems: zero raster assets, native light/dark adaptation,
       and a bounded two-pulse ripple accent that settles idle (audit H14). -->
  <svg
    v-if="calls && contacts"
    class="home-art contacts-art"
    width="184"
    height="128"
    viewBox="0 0 184 128"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="art-c-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--art-glow)" stop-opacity="var(--art-glow-alpha)" />
        <stop offset="68%" stop-color="var(--art-glow)" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="art-c-tile" x1="92" y1="36" x2="92" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--art-tile-top)" />
        <stop offset="100%" stop-color="var(--art-tile-bottom)" />
      </linearGradient>
      <linearGradient id="art-c-rim" x1="92" y1="36" x2="92" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--art-rim-top)" />
        <stop offset="100%" stop-color="var(--art-rim-bottom)" />
      </linearGradient>
      <radialGradient id="art-c-fade" cx="92" cy="64" r="82" gradientUnits="userSpaceOnUse">
        <stop offset="45%" stop-color="#fff" stop-opacity="1" />
        <stop offset="100%" stop-color="#fff" stop-opacity="0" />
      </radialGradient>
      <mask id="art-c-mask">
        <rect x="0" y="0" width="184" height="128" fill="url(#art-c-fade)" />
      </mask>
    </defs>

    <!-- Atmospheric concentric ripple field -->
    <g mask="url(#art-c-mask)">
      <ellipse cx="92" cy="64" rx="74" ry="54" fill="url(#art-c-glow)" />
      <line x1="12" y1="64" x2="172" y2="64" stroke="var(--art-axis)" stroke-width="1" />
      <line x1="92" y1="6" x2="92" y2="122" stroke="var(--art-axis)" stroke-width="1" />
      <circle cx="92" cy="64" r="39" stroke="var(--art-ring-1)" stroke-width="1" />
      <circle cx="92" cy="64" r="54" stroke="var(--art-ring-2)" stroke-width="1" />
      <circle
        cx="92"
        cy="64"
        r="70"
        stroke="var(--art-ring-3)"
        stroke-width="1"
        stroke-dasharray="2 4"
      />
    </g>

    <!-- Peer satellite nodes on the outer orbit -->
    <g>
      <circle
        cx="40"
        cy="80"
        r="11"
        fill="var(--art-sat-bg)"
        stroke="var(--art-sat-stroke)"
        stroke-width="1"
      />
      <circle cx="40" cy="77.5" r="2.6" stroke="var(--art-muted)" stroke-width="1.35" />
      <path
        d="M35.4 84.8c1.1-2 2.7-3 4.6-3s3.5 1 4.6 3"
        stroke="var(--art-muted)"
        stroke-width="1.35"
        stroke-linecap="round"
      />
      <circle
        cx="144"
        cy="48"
        r="11"
        fill="var(--art-sat-bg)"
        stroke="var(--art-sat-stroke)"
        stroke-width="1"
      />
      <circle cx="144" cy="45.5" r="2.6" stroke="var(--art-muted)" stroke-width="1.35" />
      <path
        d="M139.4 52.8c1.1-2 2.7-3 4.6-3s3.5 1 4.6 3"
        stroke="var(--art-muted)"
        stroke-width="1.35"
        stroke-linecap="round"
      />
      <circle cx="135" cy="87" r="2" fill="var(--art-dot)" />
      <circle cx="52" cy="39" r="1.75" fill="var(--art-dot)" />
    </g>

    <!-- Bounded two-cycle ripple accent -->
    <path
      class="ripple-pulse"
      d="M92 36a28 28 0 1 0 0 56a28 28 0 1 0 0-56Z"
      stroke="var(--art-accent)"
      stroke-width="1.4"
      opacity="0"
    />

    <!-- Centered frosted optical squircle -->
    <rect x="64" y="38" width="56" height="56" rx="16" fill="var(--art-shadow)" />
    <rect
      x="64"
      y="36"
      width="56"
      height="56"
      rx="16"
      fill="url(#art-c-tile)"
      stroke="url(#art-c-rim)"
      stroke-width="1"
    />
    <path d="M78 37h28" stroke="var(--art-specular)" stroke-width="1" stroke-linecap="round" />

    <!-- Precision contact glyph + live presence dot -->
    <circle cx="92" cy="57.5" r="5.5" stroke="var(--art-ink)" stroke-width="1.7" />
    <path
      d="M80.5 75.5c1.8-4.7 6-7.5 11.5-7.5s9.7 2.8 11.5 7.5"
      stroke="var(--art-ink)"
      stroke-width="1.7"
      stroke-linecap="round"
    />
    <circle cx="109" cy="47" r="3.5" fill="var(--art-accent)" />
    <circle cx="109" cy="47" r="6" fill="var(--art-accent)" fill-opacity="0.18" />
  </svg>

  <svg
    v-else-if="calls"
    class="home-art calls-art"
    width="184"
    height="128"
    viewBox="0 0 184 128"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="art-d-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--art-glow)" stop-opacity="var(--art-glow-alpha)" />
        <stop offset="68%" stop-color="var(--art-glow)" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="art-d-tile" x1="92" y1="36" x2="92" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--art-tile-top)" />
        <stop offset="100%" stop-color="var(--art-tile-bottom)" />
      </linearGradient>
      <linearGradient id="art-d-rim" x1="92" y1="36" x2="92" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--art-rim-top)" />
        <stop offset="100%" stop-color="var(--art-rim-bottom)" />
      </linearGradient>
      <radialGradient id="art-d-fade" cx="92" cy="64" r="82" gradientUnits="userSpaceOnUse">
        <stop offset="45%" stop-color="#fff" stop-opacity="1" />
        <stop offset="100%" stop-color="#fff" stop-opacity="0" />
      </radialGradient>
      <mask id="art-d-mask">
        <rect x="0" y="0" width="184" height="128" fill="url(#art-d-fade)" />
      </mask>
    </defs>

    <!-- Atmospheric concentric ripple field -->
    <g mask="url(#art-d-mask)">
      <ellipse cx="92" cy="64" rx="74" ry="54" fill="url(#art-d-glow)" />
      <line x1="12" y1="64" x2="172" y2="64" stroke="var(--art-axis)" stroke-width="1" />
      <line x1="92" y1="6" x2="92" y2="122" stroke="var(--art-axis)" stroke-width="1" />
      <circle cx="92" cy="64" r="39" stroke="var(--art-ring-1)" stroke-width="1" />
      <circle cx="92" cy="64" r="54" stroke="var(--art-ring-2)" stroke-width="1" />
      <circle
        cx="92"
        cy="64"
        r="70"
        stroke="var(--art-ring-3)"
        stroke-width="1"
        stroke-dasharray="2 4"
      />
    </g>

    <!-- Flanking directional signal arcs -->
    <path
      d="M52 50a20 20 0 0 0 0 28M44 43a30 30 0 0 0 0 42"
      stroke="var(--art-sat-stroke)"
      stroke-width="1.3"
      stroke-linecap="round"
    />
    <path
      d="M132 50a20 20 0 0 1 0 28M140 43a30 30 0 0 1 0 42"
      stroke="var(--art-sat-stroke)"
      stroke-width="1.3"
      stroke-linecap="round"
    />

    <!-- Bounded two-cycle ripple accent -->
    <path
      class="ripple-pulse"
      d="M92 36a28 28 0 1 0 0 56a28 28 0 1 0 0-56Z"
      stroke="var(--art-accent)"
      stroke-width="1.4"
      opacity="0"
    />

    <!-- Centered frosted optical squircle -->
    <rect x="64" y="38" width="56" height="56" rx="16" fill="var(--art-shadow)" />
    <rect
      x="64"
      y="36"
      width="56"
      height="56"
      rx="16"
      fill="url(#art-d-tile)"
      stroke="url(#art-d-rim)"
      stroke-width="1"
    />
    <path d="M78 37h28" stroke="var(--art-specular)" stroke-width="1" stroke-linecap="round" />

    <!-- Six-dot Ripple code dial matrix -->
    <circle cx="82" cy="58" r="2.6" fill="var(--art-ink)" />
    <circle cx="92" cy="58" r="2.6" fill="var(--art-ink)" />
    <circle cx="102" cy="58" r="2.6" fill="var(--art-accent)" />
    <circle cx="82" cy="70" r="2.6" fill="var(--art-ink)" opacity="0.55" />
    <circle cx="92" cy="70" r="2.6" fill="var(--art-ink)" opacity="0.55" />
    <circle cx="102" cy="70" r="2.6" fill="var(--art-ink)" opacity="0.55" />
  </svg>

  <svg
    v-else
    class="home-art meetings-art"
    width="184"
    height="128"
    viewBox="0 0 184 128"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="art-m-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--art-glow)" stop-opacity="var(--art-glow-alpha)" />
        <stop offset="68%" stop-color="var(--art-glow)" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="art-m-tile" x1="92" y1="36" x2="92" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--art-tile-top)" />
        <stop offset="100%" stop-color="var(--art-tile-bottom)" />
      </linearGradient>
      <linearGradient id="art-m-rim" x1="92" y1="36" x2="92" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--art-rim-top)" />
        <stop offset="100%" stop-color="var(--art-rim-bottom)" />
      </linearGradient>
      <radialGradient id="art-m-fade" cx="92" cy="64" r="82" gradientUnits="userSpaceOnUse">
        <stop offset="45%" stop-color="#fff" stop-opacity="1" />
        <stop offset="100%" stop-color="#fff" stop-opacity="0" />
      </radialGradient>
      <mask id="art-m-mask">
        <rect x="0" y="0" width="184" height="128" fill="url(#art-m-fade)" />
      </mask>
    </defs>

    <!-- Atmospheric concentric ripple field -->
    <g mask="url(#art-m-mask)">
      <ellipse cx="92" cy="64" rx="74" ry="54" fill="url(#art-m-glow)" />
      <line x1="12" y1="64" x2="172" y2="64" stroke="var(--art-axis)" stroke-width="1" />
      <line x1="92" y1="6" x2="92" y2="122" stroke="var(--art-axis)" stroke-width="1" />
      <circle cx="92" cy="64" r="39" stroke="var(--art-ring-1)" stroke-width="1" />
      <circle cx="92" cy="64" r="54" stroke="var(--art-ring-2)" stroke-width="1" />
      <circle
        cx="92"
        cy="64"
        r="70"
        stroke="var(--art-ring-3)"
        stroke-width="1"
        stroke-dasharray="2 4"
      />
    </g>

    <!-- Quiet orbital markers -->
    <circle cx="44" cy="48" r="2" fill="var(--art-dot)" />
    <circle cx="141" cy="79" r="2" fill="var(--art-dot)" />
    <circle cx="131" cy="36" r="1.6" fill="var(--art-accent)" opacity="0.7" />

    <!-- Recessed ghost schedule sheet behind the hero tile -->
    <g transform="rotate(-7 92 64)">
      <rect
        x="62"
        y="36"
        width="56"
        height="56"
        rx="16"
        fill="var(--art-ghost-bg)"
        stroke="var(--art-ghost-stroke)"
        stroke-width="1"
      />
    </g>

    <!-- Bounded two-cycle ripple accent -->
    <path
      class="ripple-pulse"
      d="M92 36a28 28 0 1 0 0 56a28 28 0 1 0 0-56Z"
      stroke="var(--art-accent)"
      stroke-width="1.4"
      opacity="0"
    />

    <!-- Centered frosted optical squircle -->
    <rect x="64" y="38" width="56" height="56" rx="16" fill="var(--art-shadow)" />
    <rect
      x="64"
      y="36"
      width="56"
      height="56"
      rx="16"
      fill="url(#art-m-tile)"
      stroke="url(#art-m-rim)"
      stroke-width="1"
    />
    <path d="M78 37h28" stroke="var(--art-specular)" stroke-width="1" stroke-linecap="round" />

    <!-- Precision calendar frame with live emerald open-slot dot -->
    <rect x="80" y="53" width="24" height="22" rx="5" stroke="var(--art-ink)" stroke-width="1.65" />
    <path
      d="M86 49.5v4.5M98 49.5v4.5M80 60h24"
      stroke="var(--art-ink)"
      stroke-width="1.65"
      stroke-linecap="round"
    />
    <circle cx="86.5" cy="65.5" r="1.45" fill="var(--art-muted)" />
    <circle cx="92" cy="65.5" r="1.45" fill="var(--art-muted)" />
    <circle cx="97.5" cy="65.5" r="1.45" fill="var(--art-muted)" />
    <circle cx="86.5" cy="70.5" r="1.45" fill="var(--art-muted)" />
    <circle cx="92" cy="70.5" r="2.2" fill="var(--art-accent)" />
    <circle cx="97.5" cy="70.5" r="1.45" fill="var(--art-muted)" />
  </svg>
</template>

<style scoped>
.home-art {
  overflow: visible;
  display: block;
}

/* KEEP: the floating tabs covered the bottom of the art at 320 x 568.
   The home-art browser test checks the actual bounds of both. */
@media (max-width: 430px) and (max-height: 610px) and (orientation: portrait) {
  .home-art {
    max-height: 18svh;
    width: auto;
  }
}

/* KEEP: animate only the bounded ripple pulse twice, then leave the page idle (audit H14). */
@media (prefers-reduced-motion: no-preference) {
  .ripple-pulse {
    transform-box: fill-box;
    transform-origin: center;
    animation: ripple-expand 2.8s cubic-bezier(0.22, 1, 0.36, 1) 2;
  }
}

@keyframes ripple-expand {
  0% {
    opacity: 0;
    transform: scale(0.96);
  }
  18% {
    opacity: 0.42;
  }
  100% {
    opacity: 0;
    transform: scale(1.92);
  }
}
</style>

<style>
.home-art {
  --art-ink: #1d1d1f;
  --art-muted: rgb(29 29 31 / 0.44);
  --art-accent: var(--brand, #0c875c);
  --art-glow: #0c875c;
  --art-glow-alpha: 0.1;
  --art-tile-top: #ffffff;
  --art-tile-bottom: #f3f6f4;
  --art-rim-top: rgb(29 29 31 / 0.13);
  --art-rim-bottom: rgb(29 29 31 / 0.07);
  --art-specular: rgb(255 255 255 / 0.96);
  --art-shadow: rgb(18 26 23 / 0.07);
  --art-ghost-bg: rgb(242 245 243 / 0.8);
  --art-ghost-stroke: rgb(29 29 31 / 0.1);
  --art-sat-bg: #ffffff;
  --art-sat-stroke: rgb(29 29 31 / 0.14);
  --art-ring-1: rgb(29 29 31 / 0.13);
  --art-ring-2: rgb(29 29 31 / 0.09);
  --art-ring-3: rgb(29 29 31 / 0.07);
  --art-axis: rgb(29 29 31 / 0.06);
  --art-dot: rgb(29 29 31 / 0.26);
}

:root[data-theme='dark'] .home-art {
  --art-ink: #f5f5f7;
  --art-muted: rgb(255 255 255 / 0.42);
  --art-accent: var(--brand-light, #34d399);
  --art-glow: #34d399;
  --art-glow-alpha: 0.16;
  --art-tile-top: #222228;
  --art-tile-bottom: #141418;
  --art-rim-top: rgb(255 255 255 / 0.22);
  --art-rim-bottom: rgb(255 255 255 / 0.08);
  --art-specular: rgb(255 255 255 / 0.3);
  --art-shadow: rgb(0 0 0 / 0.6);
  --art-ghost-bg: rgb(255 255 255 / 0.04);
  --art-ghost-stroke: rgb(255 255 255 / 0.1);
  --art-sat-bg: #18181d;
  --art-sat-stroke: rgb(255 255 255 / 0.16);
  --art-ring-1: rgb(255 255 255 / 0.14);
  --art-ring-2: rgb(255 255 255 / 0.095);
  --art-ring-3: rgb(255 255 255 / 0.07);
  --art-axis: rgb(255 255 255 / 0.06);
  --art-dot: rgb(255 255 255 / 0.28);
}
</style>
