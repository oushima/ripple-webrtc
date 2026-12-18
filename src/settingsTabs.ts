import { Volume2, Video, Settings, Captions, Languages, Smile } from 'lucide'
// The Settings sections, shared by the sidebar inside Settings and the fixed side rail that stays
// in place while a nested Settings page slides in beside it.
export const settingsTabs = [
  ['Audio', Volume2],
  ['Video', Video],
  ['General', Settings],
  ['Captions', Captions],
  ['Translation', Languages],
  ['Reactions', Smile],
] as const
