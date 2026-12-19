import {
  Volume2,
  Video,
  Settings,
  Captions,
  Languages,
  Smile,
  Sparkles,
  Bell,
  Gauge,
  Headphones,
  UserRound,
} from 'lucide'

export type SettingsIcon = typeof Settings

// The Settings tabs handled by CallSettings.vue.
export const settingsTabs = [
  ['Audio', Volume2],
  ['Video', Video],
  ['General', Settings],
  ['Captions', Captions],
  ['Translation', Languages],
  ['Reactions', Smile],
] as const

export type SettingsTabName = (typeof settingsTabs)[number][0]

export type SettingsPageName = 'Your name' | 'Background' | 'Sounds' | 'Call quality' | 'Audio devices'

export interface SettingsEntry {
  id: string
  label: string
  group: 'Preferences' | 'Calls & Media' | 'Meeting'
  icon: SettingsIcon
  badge: string
  description: string
  tab?: SettingsTabName
  page?: SettingsPageName
  mobileOnly?: boolean
  requiresSound?: boolean
  keywords: readonly string[]
}

export const settingsGroups = ['Preferences', 'Calls & Media', 'Meeting'] as const

export const settingsEntries: readonly SettingsEntry[] = [
  {
    id: 'general',
    label: 'General',
    group: 'Preferences',
    icon: Settings,
    badge: '#48484a',
    description: 'Configure appearance, notifications, and connection defaults.',
    tab: 'General',
    keywords: [
      'appearance',
      'theme',
      'dark',
      'light',
      'automatic',
      'call notifications',
      'desktop notifications',
      'alerts',
      'install app',
      'home screen',
      'background calls',
      'leave empty meetings',
      'connection',
      'self-hosted signaling',
      'stun',
      'turn',
      'server',
      'relay',
    ],
  },
  {
    id: 'audio',
    label: 'Audio',
    group: 'Preferences',
    icon: Volume2,
    badge: '#0a84ff',
    description: 'Choose your microphone, speaker, and audio processing.',
    tab: 'Audio',
    keywords: [
      'microphone',
      'speaker',
      'test speaker',
      'noise suppression',
      'push to talk',
      'spacebar',
      'input',
      'output',
    ],
  },
  {
    id: 'video',
    label: 'Video',
    group: 'Preferences',
    icon: Video,
    badge: '#10a36f',
    description: 'Select your camera, lighting adjustments, and resolution limits.',
    tab: 'Video',
    keywords: [
      'camera',
      'adjust video lighting',
      'send resolution',
      'receive resolution',
      '360p',
      '720p',
      '1080p',
    ],
  },
  {
    id: 'effects',
    label: 'Effects',
    group: 'Preferences',
    icon: Sparkles,
    badge: '#af52de',
    description: 'Background blur, custom photo backdrops, and camera filters.',
    page: 'Background',
    keywords: [
      'background',
      'blur',
      'photo',
      'mirror for others',
      'filters',
      'golden',
      'glow',
      'lighting',
      'effects',
    ],
  },
  {
    id: 'sounds',
    label: 'Sounds',
    group: 'Calls & Media',
    icon: Bell,
    badge: '#ff2d55',
    description: 'Customize incoming ringtones, volume, and call chimes.',
    page: 'Sounds',
    requiresSound: true,
    keywords: ['ringtone', 'ring', 'silent', 'volume', 'sound', 'chime', 'skyline', 'chat'],
  },
  {
    id: 'quality',
    label: 'Call quality',
    group: 'Calls & Media',
    icon: Gauge,
    badge: '#ff9500',
    description: 'Fine-tune video quality, audio processing, and live call stats.',
    page: 'Call quality',
    keywords: [
      'video quality',
      'audio quality',
      'live stats',
      'frame rate',
      'echo cancellation',
      'auto gain',
      'bandwidth',
    ],
  },
  {
    id: 'audio-devices',
    label: 'Audio devices',
    group: 'Calls & Media',
    icon: Headphones,
    badge: '#32ade6',
    description: 'Switch between speakers, headphones, and microphones.',
    page: 'Audio devices',
    mobileOnly: true,
    keywords: ['speaker', 'headphones', 'airpods', 'bluetooth', 'microphone', 'output'],
  },
  {
    id: 'captions',
    label: 'Captions',
    group: 'Meeting',
    icon: Captions,
    badge: '#5856d6',
    description: 'Live on-device captions, meeting language, and caption styling.',
    tab: 'Captions',
    keywords: ['live captions', 'subtitles', 'meeting language', 'font', 'size', 'color'],
  },
  {
    id: 'translation',
    label: 'Translation',
    group: 'Meeting',
    icon: Languages,
    badge: '#00a6fb',
    description: 'Translate incoming captions locally on your device.',
    tab: 'Translation',
    keywords: ['translate captions', 'language', 'local translation'],
  },
  {
    id: 'reactions',
    label: 'Reactions',
    group: 'Meeting',
    icon: Smile,
    badge: '#ff9f0a',
    description: 'Manage emoji reactions, motion, sounds, and accessibility.',
    tab: 'Reactions',
    keywords: ['show reactions', 'emoji', 'animation', 'sound', 'accessibility', 'announce reactions'],
  },
] as const

export const profileMeta = {
  label: 'Profile',
  icon: UserRound,
  description: 'Manage your display name, role, and profile photo.',
  keywords: [
    'profile',
    'display name',
    'your name',
    'surname',
    'last name',
    'role',
    'photo',
    'avatar',
    'picture',
    'account',
  ],
} as const

export function matchSetting(
  query: string,
  label: string,
  description: string,
  keywords: readonly string[],
): { matched: boolean; hint: string } {
  const q = query.trim().toLowerCase()
  if (!q) return { matched: true, hint: '' }
  if (label.toLowerCase().includes(q)) return { matched: true, hint: '' }
  const hit = keywords.find((k) => k.toLowerCase().includes(q))
  if (hit) return { matched: true, hint: hit }
  if (description.toLowerCase().includes(q)) return { matched: true, hint: '' }
  return { matched: false, hint: '' }
}
