<script setup lang="ts" vapor>
defineProps<{ calls: boolean }>()
</script>
<template>
  <svg
    v-if="!calls"
    class="home-art"
    width="320"
    height="180"
    viewBox="0 0 320 180"
    fill="none"
    stroke="currentColor"
    stroke-width="1.1"
    stroke-linejoin="round"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="cup" x1="0" x2="1" y2="0">
        <stop stop-color="#ffe441" />
        <stop offset="1" stop-color="#69df99" />
      </linearGradient>
    </defs>
    <path
      d="M7 170H308M118 98C117 79 73 83 73 59C73 37 135 55 138 23M175 23Q190 3 207 11Q221 17 203 51Q230 21 256 21"
    />
    <circle cx="269" cy="21" r="13" fill="#22d782" stroke="none" />
    <path d="M257 15a13 13 0 0 1 24 3" />
    <path d="M18 170C5 170 6 160 6 151V115Q6 92 32 109C60 125 86 165 65 170Z" fill="#f3c7ef" />
    <path d="M135 124C179 112 177 155 140 149M139 130C167 122 163 147 141 142" />
    <path d="M92 113H150L146 140Q139 170 120 170Q100 170 96 138Z" fill="url(#cup)" />
    <path d="M185 170L214 84H302Q315 87 310 102L286 170Z" fill="#ebbbeb" />
    <path d="M181 170L211 84H303L273 170Z" fill="white" />
    <path
      d="M222 143L234 114Q236 108 243 108H262Q269 108 267 114L254 146Q252 150 246 150H225Q219 150 222 143M266 123L278 114Q283 112 281 118L273 139Q272 143 270 140L262 132"
    />
    <circle cx="232" cy="141" r="4" />
    <path d="M183 170L166 65L179 94L194 170Z" fill="#fff55c" />
    <path d="M169 82L174 80L179 94L171 96Z" fill="white" />
  </svg>
  <svg
    v-else
    class="home-art"
    width="352"
    height="150"
    viewBox="0 0 352 150"
    fill="none"
    stroke="currentColor"
    stroke-width="1.1"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect
      x="4"
      y="106"
      width="48"
      height="48"
      rx="6"
      transform="rotate(-45 4 106)"
      fill="#ffb932"
      stroke="none"
    />
    <circle cx="49" cy="25" r="18" />
    <circle cx="109" cy="38" r="27" fill="#f87665" />
    <circle cx="113" cy="34" r="9" fill="white" />
    <path d="M102 32Q102 18 115 24L121 30L113 29L110 32Z" fill="#222" />
    <path d="M89 56Q109 29 129 56Q109 74 89 56" fill="white" />
    <circle cx="113" cy="102" r="26" fill="#b9efd4" />
    <circle cx="113" cy="96" r="9" fill="white" />
    <path d="M93 118Q113 93 133 118Q113 138 93 118" fill="white" />
    <path d="M105 94Q104 80 114 87Q126 84 121 94Z" fill="#222" />
    <circle cx="221" cy="54" r="47" fill="#ffbe32" />
    <path
      d="M184 118L167 98Q180 56 211 69L214 58L235 45L240 68Q259 62 266 73Q255 103 211 98L194 94Z"
      fill="#f4d8c0"
    />
    <path d="M172 82Q187 57 207 71Q214 104 249 67Q259 64 266 73Q252 109 202 95L187 117Z" fill="#fff" />
    <path
      d="M213 43Q188 31 200 16Q206 7 217 16Q233 4 242 20Q265 24 239 62L235 53L239 37Z"
      fill="#963d23"
    />
    <path
      d="M212 34Q219 23 233 33L235 49Q246 31 244 44L236 57Q230 72 211 64L209 48L214 44Z"
      fill="#f4d8c0"
    />
    <path d="M209 54Q214 43 227 55L235 50L230 65Q208 75 209 54Z" fill="#963d23" />
    <path d="M221 40h1M215 61l5-1M223 110l-2 9M238 107l4 14M252 102l8 10" />
    <path
      d="M183 90Q156 60 162 89L169 45L180 26Q182 19 173 25L170 30L171 13Q170 6 166 11L165 27L162 7Q158 3 158 11L159 29L154 14Q150 10 151 19L153 37L157 46L141 88Q126 144 183 103Z"
      fill="#f4d8c0"
    />
    <path d="M294 24C329 -7 367 31 335 62Q293 107 283 58Z" fill="#26b673" stroke="none" />
    <rect x="261" y="6" width="55" height="43" rx="6" fill="white" />
    <path d="M276 19H293V25L302 20V35L293 29V36H276Z" fill="#8ce2b5" />
    <rect x="273" y="100" width="53" height="39" rx="20" fill="#f16f64" stroke="none" />
    <path d="M283 121C279 108 316 107 315 121L307 123L306 117H292L291 123Z" fill="white" />
  </svg>
</template>
