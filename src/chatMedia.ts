import { validGif } from './messages'

export interface SlashCommand {
  name: string
  usage: string
  description: string
  insert: string
  immediate?: string
}

export const slashCommands: SlashCommand[] = [
  { name: 'gif', usage: '/gif [search]', description: 'Search and send a GIF', insert: '/gif ' },
  {
    name: 'sticker',
    usage: '/sticker [name]',
    description: 'Send an animated sticker',
    insert: '/sticker ',
  },
  {
    name: 'poll',
    usage: '/poll',
    description: 'Create a live call poll',
    insert: '/poll',
  },
  {
    name: 'shrug',
    usage: '/shrug',
    description: 'Send ¯\\_(ツ)_/¯',
    insert: '/shrug',
    immediate: '¯\\_(ツ)_/¯',
  },
  {
    name: 'tableflip',
    usage: '/tableflip',
    description: 'Send (╯°□°)╯︵ ┻━┻',
    insert: '/tableflip',
    immediate: '(╯°□°)╯︵ ┻━┻',
  },
  {
    name: 'unflip',
    usage: '/unflip',
    description: 'Send ┬─┬ノ( º _ ºノ)',
    insert: '/unflip',
    immediate: '┬─┬ノ( º _ ºノ)',
  },
]

export interface GifResult {
  id: string
  title: string
  previewUrl: string
  width: number
  height: number
  sendUrls: string[]
}

interface GiphyRendition {
  url?: string
  webp?: string
  width?: string
  height?: string
  size?: string
}

interface GiphyItem {
  id?: string
  title?: string
  images?: {
    fixed_width?: GiphyRendition
    fixed_width_small?: GiphyRendition
    fixed_height?: GiphyRendition
    downsized?: GiphyRendition
    downsized_medium?: GiphyRendition
  }
}

const MAX_GIF_BYTES = 2 * 1024 * 1024
const CACHE_TTL_MS = 5 * 60 * 1000
// Public Giphy demo API key (not a private secret). Only this exact value is
// allowlisted in scripts/release.mjs; any replacement key is still blocked.
const DEFAULT_GIPHY_KEY = 'GlVGYHkr3WSBnllca54iNt0yFbjz7L65'

const searchCache = new Map<string, { items: GifResult[]; at: number }>()

function giphyKey(): string {
  const configured = (import.meta.env?.VITE_GIPHY_API_KEY as string | undefined)?.trim()
  return configured || DEFAULT_GIPHY_KEY
}

function isHttpsUrl(value: string | undefined): value is string {
  if (!value) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function parseGiphyItems(raw: unknown): GifResult[] {
  if (!Array.isArray(raw)) return []
  const out: GifResult[] = []
  for (const entry of raw as GiphyItem[]) {
    if (!entry?.id || !entry.images) continue
    const imgs = entry.images
    const previewRendition = imgs.fixed_width ?? imgs.fixed_width_small ?? imgs.downsized
    const previewUrl =
      (isHttpsUrl(imgs.fixed_width?.webp) && imgs.fixed_width.webp) ||
      (isHttpsUrl(imgs.fixed_width_small?.webp) && imgs.fixed_width_small.webp) ||
      (isHttpsUrl(imgs.fixed_width?.url) && imgs.fixed_width.url) ||
      (isHttpsUrl(imgs.fixed_width_small?.url) && imgs.fixed_width_small.url) ||
      (isHttpsUrl(imgs.downsized?.url) && imgs.downsized.url) ||
      ''
    if (!previewUrl) continue

    const sendCandidates = [
      imgs.fixed_width,
      imgs.fixed_height,
      imgs.downsized,
      imgs.fixed_width_small,
      imgs.downsized_medium,
    ]
    const sendUrls: string[] = []
    for (const r of sendCandidates) {
      if (!r || !isHttpsUrl(r.url)) continue
      const size = Number(r.size || 0)
      if (size > MAX_GIF_BYTES) continue
      if (!sendUrls.includes(r.url)) sendUrls.push(r.url)
    }
    if (!sendUrls.length) continue

    out.push({
      id: entry.id,
      title: entry.title?.trim() || 'GIF',
      previewUrl,
      width: Number(previewRendition?.width) || 200,
      height: Number(previewRendition?.height) || 125,
      sendUrls,
    })
  }
  return out
}

export function peekGifCache(query: string): GifResult[] | undefined {
  const key = query.trim().toLowerCase()
  const hit = searchCache.get(key)
  if (!hit) return undefined
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    searchCache.delete(key)
    return undefined
  }
  return hit.items
}

export async function searchGifs(query: string, signal?: AbortSignal): Promise<GifResult[]> {
  const trimmed = query.trim()
  const cacheKey = trimmed.toLowerCase()
  const cached = peekGifCache(cacheKey)
  if (cached) return cached

  const params = new URLSearchParams({
    api_key: giphyKey(),
    limit: '16',
    rating: 'pg-13',
  })
  const endpoint = trimmed
    ? `https://api.giphy.com/v1/gifs/search?${params.toString()}&q=${encodeURIComponent(trimmed)}&lang=en`
    : `https://api.giphy.com/v1/gifs/trending?${params.toString()}`

  const res = await fetch(endpoint, { signal })
  if (!res.ok) throw new Error(`GIF search failed (${res.status})`)
  const body = (await res.json()) as { data?: unknown }
  const items = parseGiphyItems(body.data)

  if (searchCache.size >= 40) {
    const oldest = searchCache.keys().next().value
    if (oldest !== undefined) searchCache.delete(oldest)
  }
  searchCache.set(cacheKey, { items, at: Date.now() })
  return items
}

export async function fetchGifFile(gif: GifResult, signal?: AbortSignal): Promise<File> {
  const slug =
    gif.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || gif.id
  for (const url of gif.sendUrls) {
    try {
      const res = await fetch(url, { signal })
      if (!res.ok) continue
      const buf = await res.arrayBuffer()
      const bytes = new Uint8Array(buf)
      if (!validGif(bytes)) continue
      return new File([bytes], `${slug}.gif`, { type: 'image/gif' })
    } catch (err) {
      if (signal?.aborted) throw err
    }
  }
  throw new Error('Could not load that GIF. Try another one.')
}

const STANDALONE_GIF_URL_RE = /^https?:\/\/\S+\.gif(?:[?#]\S*)?$/i

export function isGifUrl(raw: string): boolean {
  const s = raw.trim()
  if (/^data:image\/gif;base64,/i.test(s)) return true
  if (STANDALONE_GIF_URL_RE.test(s)) return true
  try {
    const u = new URL(s)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    return /\.gif$/i.test(u.pathname)
  } catch {
    return false
  }
}

export function extractClipboardGifUrl(html: string, plain: string): string | null {
  if (html) {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const imgs = Array.from(doc.querySelectorAll('img[src]'))
      for (const img of imgs) {
        const src = img.getAttribute('src')?.trim() || ''
        if (src && isGifUrl(src)) return src
      }
    } catch {
      // ignore malformed clipboard HTML
    }
  }
  const trimmed = plain.trim()
  if (trimmed && isGifUrl(trimmed)) return trimmed
  return null
}

function gifUrlCandidates(rawUrl: string): string[] {
  const list = [rawUrl]
  try {
    const u = new URL(rawUrl)
    if (/(^|\.)giphy\.com$/i.test(u.hostname) && /\/(giphy|source)\.gif$/i.test(u.pathname)) {
      for (const alt of ['giphy-downsized.gif', '200w.gif']) {
        const next = new URL(rawUrl)
        next.pathname = next.pathname.replace(/\/(giphy|source)\.gif$/i, `/${alt}`)
        list.push(next.toString())
      }
    }
  } catch {
    // ignore
  }
  return list
}

export async function fetchRemoteGif(rawUrl: string, signal?: AbortSignal): Promise<File | null> {
  if (!isGifUrl(rawUrl)) return null
  for (const candidate of gifUrlCandidates(rawUrl)) {
    try {
      const res = await fetch(candidate, { signal })
      if (!res.ok) continue
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (!validGif(bytes)) continue
      return new File([bytes], 'pasted.gif', { type: 'image/gif' })
    } catch {
      if (signal?.aborted) return null
    }
  }
  return null
}
