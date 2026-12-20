// Lightweight zero-dependency i18n & RTL support for Ripple ($0 to run).
import { computed, ref } from 'vue'

export type LocaleId = 'en' | 'es' | 'fr' | 'de' | 'nl' | 'pt' | 'ja' | 'ko' | 'zh' | 'ar'

export interface LocaleInfo {
  id: LocaleId
  label: string
  dir: 'ltr' | 'rtl'
}

export const LOCALES: readonly LocaleInfo[] = [
  { id: 'en', label: 'English', dir: 'ltr' },
  { id: 'es', label: 'Español', dir: 'ltr' },
  { id: 'fr', label: 'Français', dir: 'ltr' },
  { id: 'de', label: 'Deutsch', dir: 'ltr' },
  { id: 'nl', label: 'Nederlands', dir: 'ltr' },
  { id: 'pt', label: 'Português', dir: 'ltr' },
  { id: 'ja', label: '日本語', dir: 'ltr' },
  { id: 'ko', label: '한국어', dir: 'ltr' },
  { id: 'zh', label: '中文', dir: 'ltr' },
  { id: 'ar', label: 'العربية (RTL)', dir: 'rtl' },
]

type Dict = {
  calls: string
  meetings: string
  contacts: string
  recents: string
  settings: string
  dial: string
  shareLink: string
  nearby: string
  whiteboard: string
  notes: string
  watch: string
  endCall: string
  installApp: string
  language: string
  languageDesc: string
}

const MESSAGES: Record<LocaleId, Dict> = {
  en: {
    calls: 'Calls',
    meetings: 'Meetings',
    contacts: 'Contacts',
    recents: 'Recents',
    settings: 'Settings',
    dial: 'Dial',
    shareLink: 'Share link',
    nearby: 'Nearby',
    whiteboard: 'Whiteboard',
    notes: 'Shared notes',
    watch: 'Watch together',
    endCall: 'End call',
    installApp: 'Install app',
    language: 'Language',
    languageDesc: 'Choose interface language (supports right-to-left layouts).',
  },
  es: {
    calls: 'Llamadas',
    meetings: 'Reuniones',
    contacts: 'Contactos',
    recents: 'Recientes',
    settings: 'Ajustes',
    dial: 'Llamar',
    shareLink: 'Compartir enlace',
    nearby: 'Cerca',
    whiteboard: 'Pizarra',
    notes: 'Notas',
    watch: 'Ver juntos',
    endCall: 'Finalizar',
    installApp: 'Instalar app',
    language: 'Idioma',
    languageDesc: 'Elige el idioma de la interfaz.',
  },
  fr: {
    calls: 'Appels',
    meetings: 'Réunions',
    contacts: 'Contacts',
    recents: 'Récents',
    settings: 'Paramètres',
    dial: 'Appeler',
    shareLink: 'Partager le lien',
    nearby: 'À proximité',
    whiteboard: 'Tableau blanc',
    notes: 'Notes',
    watch: 'Regarder ensemble',
    endCall: 'Raccrocher',
    installApp: "Installer l'app",
    language: 'Langue',
    languageDesc: "Choisissez la langue de l'interface.",
  },
  de: {
    calls: 'Anrufe',
    meetings: 'Besprechungen',
    contacts: 'Kontakte',
    recents: 'Verlauf',
    settings: 'Einstellungen',
    dial: 'Wählen',
    shareLink: 'Link teilen',
    nearby: 'In der Nähe',
    whiteboard: 'Whiteboard',
    notes: 'Notizen',
    watch: 'Zusammen ansehen',
    endCall: 'Beenden',
    installApp: 'App installieren',
    language: 'Sprache',
    languageDesc: 'Sprache der Benutzeroberfläche wählen.',
  },
  nl: {
    calls: 'Gesprekken',
    meetings: 'Vergaderingen',
    contacts: 'Contacten',
    recents: 'Recent',
    settings: 'Instellingen',
    dial: 'Bellen',
    shareLink: 'Link delen',
    nearby: 'Dichtbij',
    whiteboard: 'Whiteboard',
    notes: 'Notities',
    watch: 'Samen kijken',
    endCall: 'Ophangen',
    installApp: 'App installeren',
    language: 'Taal',
    languageDesc: 'Kies de taal van de interface.',
  },
  pt: {
    calls: 'Chamadas',
    meetings: 'Reuniões',
    contacts: 'Contatos',
    recents: 'Recentes',
    settings: 'Configurações',
    dial: 'Ligar',
    shareLink: 'Compartilhar link',
    nearby: 'Por perto',
    whiteboard: 'Quadro',
    notes: 'Notas',
    watch: 'Assistir juntos',
    endCall: 'Encerrar',
    installApp: 'Instalar app',
    language: 'Idioma',
    languageDesc: 'Escolha o idioma da interface.',
  },
  ja: {
    calls: '通話',
    meetings: 'ミーティング',
    contacts: '連絡先',
    recents: '履歴',
    settings: '設定',
    dial: '発信',
    shareLink: 'リンクを共有',
    nearby: '近く',
    whiteboard: 'ホワイトボード',
    notes: '共有メモ',
    watch: '一緒に見る',
    endCall: '通話を終了',
    installApp: 'アプリを追加',
    language: '言語',
    languageDesc: 'インターフェースの表示言語を選択します。',
  },
  ko: {
    calls: '통화',
    meetings: '회의',
    contacts: '연락처',
    recents: '최근 기록',
    settings: '설정',
    dial: '전화 걸기',
    shareLink: '링크 공유',
    nearby: '주변',
    whiteboard: '화이트보드',
    notes: '공유 메모',
    watch: '함께 보기',
    endCall: '통화 종료',
    installApp: '앱 설치',
    language: '언어',
    languageDesc: '인터페이스 언어를 선택하세요.',
  },
  zh: {
    calls: '通话',
    meetings: '会议',
    contacts: '联系人',
    recents: '最近',
    settings: '设置',
    dial: '拨打',
    shareLink: '分享链接',
    nearby: '附近',
    whiteboard: '白板',
    notes: '共享笔记',
    watch: '一起观看',
    endCall: '结束通话',
    installApp: '安装应用',
    language: '语言',
    languageDesc: '选择界面语言。',
  },
  ar: {
    calls: 'المكالمات',
    meetings: 'الاجتماعات',
    contacts: 'جهات الاتصال',
    recents: 'الأخيرة',
    settings: 'الإعدادات',
    dial: 'اتصال',
    shareLink: 'مشاركة الرابط',
    nearby: 'بالقرب',
    whiteboard: 'السبورة',
    notes: 'ملاحظات مشتركة',
    watch: 'مشاهدة معاً',
    endCall: 'إنهاء',
    installApp: 'تثبيت التطبيق',
    language: 'اللغة',
    languageDesc: 'اختر لغة الواجهة (يدعم الاتجاه من اليمين إلى اليسار).',
  },
}

const STORAGE_KEY = 'ripple-locale'

function initialLocale(): LocaleId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as LocaleId | null
    if (saved && saved in MESSAGES) return saved
  } catch {
    /* ignore */
  }
  return 'en'
}

export const locale = ref<LocaleId>(initialLocale())

export function applyLocale(id: string) {
  const valid: LocaleId = id in MESSAGES ? (id as LocaleId) : 'en'
  locale.value = valid
  try {
    localStorage.setItem(STORAGE_KEY, valid)
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') {
    const info = LOCALES.find((l) => l.id === valid) ?? LOCALES[0]
    document.documentElement.lang = info.id
    document.documentElement.dir = info.dir
  }
}

// Apply on initial boot
applyLocale(locale.value)

export const t = computed(() => MESSAGES[locale.value] ?? MESSAGES.en)
export const isRtl = computed(() => locale.value === 'ar')
