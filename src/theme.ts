import { computed, ref } from 'vue'

export type ThemeMode = 'dark' | 'light' | 'auto'

const STORAGE_KEY = 'ripple-theme'
const SIDEBAR_KEY = 'ripple-sidebar'

function defaultTheme(): ThemeMode {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 800px), (pointer: coarse)').matches
  ) {
    return 'auto'
  }
  return 'dark'
}

function readStored(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'dark' || raw === 'light' || raw === 'auto') return raw
  } catch {
    /* Storage may be unavailable in restricted contexts. */
  }
  return defaultTheme()
}

function readSidebar(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'
  } catch {
    return false
  }
}

const media =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : undefined

const systemDark = ref(media ? media.matches : true)
export const themeMode = ref<ThemeMode>(readStored())
export const resolvedTheme = computed<'dark' | 'light'>(() =>
  themeMode.value === 'auto' ? (systemDark.value ? 'dark' : 'light') : themeMode.value,
)
export const sidebarCollapsed = ref<boolean>(readSidebar())

function syncDocument() {
  if (typeof document === 'undefined') return
  const theme = resolvedTheme.value
  document.documentElement.dataset.themeMode = themeMode.value
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.sidebar = sidebarCollapsed.value ? 'collapsed' : 'expanded'
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = theme === 'dark' ? '#000000' : '#f3f3f6'
}

export function setTheme(mode: ThemeMode) {
  themeMode.value = mode
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    /* Keep the in-memory selection for this tab. */
  }
  syncDocument()
}

export function setSidebarCollapsed(collapsed: boolean) {
  sidebarCollapsed.value = collapsed
  try {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded')
  } catch {
    /* Keep the in-memory selection for this tab. */
  }
  syncDocument()
}

export function toggleSidebar() {
  setSidebarCollapsed(!sidebarCollapsed.value)
}

if (media) {
  const onChange = (event: MediaQueryListEvent) => {
    systemDark.value = event.matches
    syncDocument()
  }
  media.addEventListener('change', onChange)
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      const next = readStored()
      if (next !== themeMode.value) {
        themeMode.value = next
        syncDocument()
      }
    } else if (event.key === SIDEBAR_KEY) {
      const next = readSidebar()
      if (next !== sidebarCollapsed.value) {
        sidebarCollapsed.value = next
        syncDocument()
      }
    }
  })
}

syncDocument()
