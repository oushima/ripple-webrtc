export type CodeTokenKind = 'plain' | 'kw' | 'str' | 'num' | 'cmt' | 'fn' | 'type' | 'attr' | 'op'

export interface CodeToken {
  kind: CodeTokenKind
  text: string
}

export type InlineRun =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'link'; text: string; href: string }

export type RichBlock =
  | { kind: 'paragraph'; runs: InlineRun[] }
  | { kind: 'code'; lang: string; code: string; tokens: CodeToken[] }

const KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'def',
  'defer',
  'delete',
  'do',
  'elif',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'fn',
  'for',
  'from',
  'func',
  'function',
  'go',
  'if',
  'impl',
  'import',
  'in',
  'interface',
  'is',
  'lambda',
  'let',
  'loop',
  'match',
  'mod',
  'mut',
  'new',
  'nil',
  'none',
  'not',
  'null',
  'of',
  'or',
  'package',
  'pass',
  'private',
  'protected',
  'pub',
  'public',
  'raise',
  'readonly',
  'ref',
  'return',
  'select',
  'self',
  'static',
  'struct',
  'super',
  'switch',
  'this',
  'throw',
  'trait',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'unsafe',
  'use',
  'var',
  'void',
  'where',
  'while',
  'with',
  'yield',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'ON',
  'GROUP',
  'BY',
  'ORDER',
  'LIMIT',
  'CREATE',
  'TABLE',
  'AND',
  'OR',
  'NOT',
  'AS',
  'NULL',
  'TRUE',
  'FALSE',
])

const HASH_COMMENT_LANGS = new Set([
  'py',
  'python',
  'sh',
  'bash',
  'zsh',
  'shell',
  'yaml',
  'yml',
  'toml',
  'rb',
  'ruby',
  'r',
  'perl',
])

const SQL_LANGS = new Set(['sql', 'postgres', 'postgresql', 'sqlite', 'mysql'])
const MARKUP_LANGS = new Set(['html', 'xml', 'svg', 'vue'])
const CSS_LANGS = new Set(['css', 'scss', 'less'])

export function normalizeLang(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_+-]/g, '')
  const aliases: Record<string, string> = {
    js: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    py: 'python',
    rs: 'rust',
    sh: 'bash',
    yml: 'yaml',
    md: 'markdown',
  }
  return aliases[clean] ?? clean
}

export function highlightCode(code: string, rawLang: string): CodeToken[] {
  const lang = rawLang.trim().toLowerCase()
  const tokens: CodeToken[] = []
  const push = (kind: CodeTokenKind, text: string) => {
    if (!text) return
    const prev = tokens[tokens.length - 1]
    if (prev && prev.kind === kind) prev.text += text
    else tokens.push({ kind, text })
  }

  const hashComments = HASH_COMMENT_LANGS.has(lang)
  const sqlComments = SQL_LANGS.has(lang)
  const isMarkup = MARKUP_LANGS.has(lang)
  const isCss = CSS_LANGS.has(lang)
  const isJson = lang === 'json'

  let i = 0
  const n = code.length

  while (i < n) {
    const ch = code[i]
    const next = code[i + 1]

    // Comments
    if (ch === '/' && next === '/') {
      const end = code.indexOf('\n', i)
      const slice = end === -1 ? code.slice(i) : code.slice(i, end)
      push('cmt', slice)
      i += slice.length
      continue
    }
    if (ch === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2)
      const slice = end === -1 ? code.slice(i) : code.slice(i, end + 2)
      push('cmt', slice)
      i += slice.length
      continue
    }
    if (hashComments && ch === '#') {
      const end = code.indexOf('\n', i)
      const slice = end === -1 ? code.slice(i) : code.slice(i, end)
      push('cmt', slice)
      i += slice.length
      continue
    }
    if (sqlComments && ch === '-' && next === '-') {
      const end = code.indexOf('\n', i)
      const slice = end === -1 ? code.slice(i) : code.slice(i, end)
      push('cmt', slice)
      i += slice.length
      continue
    }
    if (isMarkup && code.startsWith('<!--', i)) {
      const end = code.indexOf('-->', i + 4)
      const slice = end === -1 ? code.slice(i) : code.slice(i, end + 3)
      push('cmt', slice)
      i += slice.length
      continue
    }

    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      let j = i + 1
      while (j < n && code[j] !== quote) {
        if (code[j] === '\\' && j + 1 < n) j += 2
        else j++
      }
      if (j < n) j++
      const text = code.slice(i, j)
      if (isJson) {
        let k = j
        while (k < n && (code[k] === ' ' || code[k] === '\t')) k++
        push(code[k] === ':' ? 'attr' : 'str', text)
      } else {
        push('str', text)
      }
      i = j
      continue
    }

    // Markup tags
    if (isMarkup && ch === '<' && (next === '/' || /[a-zA-Z]/.test(next ?? ''))) {
      const m = /^<\/?[a-zA-Z][\w:-]*/.exec(code.slice(i))
      if (m) {
        push('kw', m[0])
        i += m[0].length
        continue
      }
    }

    // CSS property or selector
    if (isCss && ch === '@' && /[a-zA-Z]/.test(next ?? '')) {
      const m = /^@[a-zA-Z-]+/.exec(code.slice(i))
      if (m) {
        push('kw', m[0])
        i += m[0].length
        continue
      }
    }

    // Numbers
    if (/\d/.test(ch) && (i === 0 || !/[\w$]/.test(code[i - 1]))) {
      const m =
        /^(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)(?:px|rem|em|%|ms|s|deg|vh|vw)?/.exec(
          code.slice(i),
        )
      if (m) {
        push('num', m[0])
        i += m[0].length
        continue
      }
    }

    // Identifiers / keywords / types / functions
    if (/[a-zA-Z_$]/.test(ch)) {
      const m = /^[a-zA-Z_$][\w$-]*/.exec(code.slice(i))
      if (m) {
        const word = m[0]
        const after = code[i + word.length]
        if (isCss && after === ':') {
          push('attr', word)
        } else if (KEYWORDS.has(word) || (sqlComments && KEYWORDS.has(word.toUpperCase()))) {
          push('kw', word)
        } else if (after === '(') {
          push('fn', word)
        } else if (/^[A-Z][a-zA-Z0-9_]*$/.test(word) && word.length > 1) {
          push('type', word)
        } else {
          push('plain', word)
        }
        i += word.length
        continue
      }
    }

    // Operators
    if (/[=<>!+\-*/%&|^~?:]/.test(ch)) {
      push('op', ch)
      i++
      continue
    }

    push('plain', ch)
    i++
  }

  return tokens
}

function cleanUrl(raw: string): { href: string; trailing: string } {
  let href = raw
  let trailing = ''
  while (href.length > 8 && /[.,!?;:'"]$/.test(href)) {
    trailing = href.slice(-1) + trailing
    href = href.slice(0, -1)
  }
  while (href.endsWith(')')) {
    const opens = (href.match(/\(/g) ?? []).length
    const closes = (href.match(/\)/g) ?? []).length
    if (closes > opens) {
      trailing = ')' + trailing
      href = href.slice(0, -1)
    } else break
  }
  return { href, trailing }
}

const INLINE_RE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\*(?!\s)[^*\n]+?(?<!\s)\*)|(https?:\/\/[^\s<>]+)/g

function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  let last = 0
  INLINE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > last) {
      runs.push({ kind: 'text', text: text.slice(last, match.index) })
    }
    if (match[1]) {
      runs.push({ kind: 'code', text: match[1].slice(1, -1) })
    } else if (match[2]) {
      runs.push({ kind: 'bold', text: match[2].slice(2, -2) })
    } else if (match[3]) {
      runs.push({ kind: 'strike', text: match[3].slice(2, -2) })
    } else if (match[4]) {
      runs.push({ kind: 'italic', text: match[4].slice(1, -1) })
    } else if (match[5]) {
      const { href, trailing } = cleanUrl(match[5])
      runs.push({ kind: 'link', text: href, href })
      if (trailing) runs.push({ kind: 'text', text: trailing })
    }
    last = match.index + match[0].length
  }
  if (last < text.length) {
    runs.push({ kind: 'text', text: text.slice(last) })
  }
  return runs.length ? runs : [{ kind: 'text', text }]
}

const FENCE_RE = /```([a-zA-Z0-9_+-]*)[ \t]*\n?([\s\S]*?)```/g

export function parseRichText(text: string): RichBlock[] {
  const blocks: RichBlock[] = []
  let last = 0
  FENCE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = FENCE_RE.exec(text)) !== null) {
    const before = text.slice(last, match.index).replace(/^\n+|\n+$/g, '')
    if (before) blocks.push({ kind: 'paragraph', runs: parseInline(before) })
    const lang = normalizeLang(match[1] ?? '')
    const code = match[2].replace(/\n$/, '')
    blocks.push({ kind: 'code', lang, code, tokens: highlightCode(code, lang) })
    last = match.index + match[0].length
  }
  const rest = last === 0 ? text : text.slice(last).replace(/^\n+/, '')
  if (rest) blocks.push({ kind: 'paragraph', runs: parseInline(rest) })
  return blocks.length ? blocks : [{ kind: 'paragraph', runs: [{ kind: 'text', text }] }]
}

export function extractUrls(text: string): string[] {
  // Exclude URLs inside fenced code blocks
  const stripped = text.replace(FENCE_RE, ' ')
  const found: string[] = []
  const seen = new Set<string>()
  const re = /https?:\/\/[^\s<>]+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(stripped)) !== null) {
    const { href } = cleanUrl(m[0])
    try {
      const parsed = new URL(href)
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !seen.has(href)) {
        seen.add(href)
        found.push(href)
        if (found.length >= 2) break
      }
    } catch {
      // ignore invalid URL
    }
  }
  return found
}

export interface LinkPreview {
  url: string
  domain: string
  siteName: string
  title: string
  description: string
  accent: string
  thumbnail?: string
  favicon?: string
  isImageUrl?: boolean
}

const previewCache = new Map<string, LinkPreview>()
const pendingFetches = new Map<string, Promise<LinkPreview>>()

function youtubeId(u: URL): string | undefined {
  const host = u.hostname.replace(/^www\./, '')
  if (host === 'youtu.be') {
    const id = u.pathname.split('/').filter(Boolean)[0]
    return id && /^[\w-]{11}$/.test(id) ? id : undefined
  }
  if (host === 'youtube.com' || host === 'm.youtube.com') {
    const v = u.searchParams.get('v')
    if (v && /^[\w-]{11}$/.test(v)) return v
    const parts = u.pathname.split('/').filter(Boolean)
    if (
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      /^[\w-]{11}$/.test(parts[1] ?? '')
    ) {
      return parts[1]
    }
  }
  return undefined
}

function humanizeSlug(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildLinkPreview(url: string): LinkPreview {
  const cached = previewCache.get(url)
  if (cached) return cached
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return {
      url,
      domain: url,
      siteName: 'Link',
      title: url,
      description: '',
      accent: '#34d399',
    }
  }
  const domain = parsed.hostname.replace(/^www\./, '')
  const parts = parsed.pathname.split('/').filter(Boolean)
  const favicon =
    domain !== 'localhost' && domain !== '127.0.0.1'
      ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`
      : undefined

  let preview: LinkPreview

  const yt = youtubeId(parsed)
  if (yt) {
    preview = {
      url,
      domain,
      siteName: 'YouTube',
      title: 'YouTube Video',
      description: `youtube.com/watch?v=${yt}`,
      accent: '#ef4444',
      thumbnail: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`,
      favicon,
    }
  } else if (/\.(png|jpe?g|webp|gif|avif)$/i.test(parsed.pathname)) {
    const file = parts[parts.length - 1] ?? domain
    preview = {
      url,
      domain,
      siteName: domain,
      title: humanizeSlug(file) || file,
      description: 'Image link',
      accent: '#34d399',
      thumbnail: url,
      favicon,
      isImageUrl: true,
    }
  } else if (domain === 'github.com' && parts.length >= 2) {
    const repo = `${parts[0]}/${parts[1]}`
    const detail =
      parts[2] === 'pull' && parts[3]
        ? `Pull request #${parts[3]}`
        : parts[2] === 'issues' && parts[3]
          ? `Issue #${parts[3]}`
          : parts[2] === 'commit' && parts[3]
            ? `Commit ${parts[3].slice(0, 7)}`
            : parts.length > 2
              ? parts.slice(2).join('/')
              : 'GitHub repository'
    preview = {
      url,
      domain,
      siteName: 'GitHub',
      title: repo,
      description: detail,
      accent: '#a78bfa',
      favicon,
    }
  } else {
    const known: Record<string, { name: string; accent: string }> = {
      'figma.com': { name: 'Figma', accent: '#f472b6' },
      'linear.app': { name: 'Linear', accent: '#818cf8' },
      'notion.so': { name: 'Notion', accent: '#e5e7eb' },
      'developer.mozilla.org': { name: 'MDN Web Docs', accent: '#38bdf8' },
      'wikipedia.org': { name: 'Wikipedia', accent: '#94a3b8' },
      'en.wikipedia.org': { name: 'Wikipedia', accent: '#94a3b8' },
      'npmjs.com': { name: 'npm', accent: '#f87171' },
      'x.com': { name: 'X', accent: '#94a3b8' },
      'twitter.com': { name: 'X', accent: '#94a3b8' },
    }
    const brand = known[domain]
    const lastSeg = parts[parts.length - 1]
    const title = lastSeg
      ? humanizeSlug(lastSeg).replace(/^\w/, (c) => c.toUpperCase())
      : (brand?.name ?? domain)
    const desc = parts.length ? `/${parts.join('/')}` : parsed.origin
    preview = {
      url,
      domain,
      siteName: brand?.name ?? domain,
      title,
      description: desc,
      accent: brand?.accent ?? '#34d399',
      favicon,
    }
  }

  previewCache.set(url, preview)
  return preview
}

function readMeta(doc: Document, selectors: string[]): string {
  for (const sel of selectors) {
    const el = doc.querySelector(sel)
    const val = el?.getAttribute('content')?.trim()
    if (val) return val
  }
  return ''
}

export async function hydrateLinkPreview(url: string): Promise<LinkPreview> {
  const base = buildLinkPreview(url)
  if (base.isImageUrl) return base
  const inflight = pendingFetches.get(url)
  if (inflight) return inflight

  const task = (async () => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 3200)
    try {
      const parsed = new URL(url)
      // Use YouTube oEmbed (CORS-friendly) for real YouTube titles + thumbnails
      if (youtubeId(parsed)) {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
          { signal: controller.signal },
        )
        if (res.ok) {
          const data = (await res.json()) as {
            title?: string
            author_name?: string
            thumbnail_url?: string
          }
          const enriched: LinkPreview = {
            ...base,
            title: data.title?.trim() || base.title,
            description: data.author_name ? `by ${data.author_name}` : base.description,
            thumbnail: data.thumbnail_url || base.thumbnail,
          }
          previewCache.set(url, enriched)
          return enriched
        }
      }
      // Same-origin or CORS-enabled HTML metadata hydration
      if (parsed.origin === window.location.origin) {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'text/html' },
        })
        if (res.ok && res.headers.get('content-type')?.includes('text/html')) {
          const html = (await res.text()).slice(0, 65536)
          const doc = new DOMParser().parseFromString(html, 'text/html')
          const ogTitle =
            readMeta(doc, ['meta[property="og:title"]', 'meta[name="twitter:title"]']) ||
            doc.title?.trim()
          const ogDesc = readMeta(doc, [
            'meta[property="og:description"]',
            'meta[name="description"]',
            'meta[name="twitter:description"]',
          ])
          const ogImg = readMeta(doc, ['meta[property="og:image"]', 'meta[name="twitter:image"]'])
          const resolvedImg = ogImg ? new URL(ogImg, url).toString() : base.thumbnail
          const enriched: LinkPreview = {
            ...base,
            title: ogTitle || base.title,
            description: ogDesc || base.description,
            thumbnail: resolvedImg,
          }
          previewCache.set(url, enriched)
          return enriched
        }
      }
    } catch {
      // Offline, blocked, or non-CORS: keep crisp structured preview
    } finally {
      clearTimeout(timer)
      pendingFetches.delete(url)
    }
    return base
  })()

  pendingFetches.set(url, task)
  return task
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function fileBadge(filename: string, mime?: string): { label: string; tone: string } {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'pdf' || mime === 'application/pdf') return { label: 'PDF', tone: '#f87171' }
  if (['doc', 'docx', 'rtf', 'odt', 'pages'].includes(ext)) return { label: 'DOC', tone: '#60a5fa' }
  if (['xls', 'xlsx', 'csv', 'numbers'].includes(ext)) return { label: 'CSV', tone: '#34d399' }
  if (['ppt', 'pptx', 'key'].includes(ext)) return { label: 'SLIDE', tone: '#fb923c' }
  if (['zip', 'tar', 'gz', '7z', 'rar'].includes(ext)) return { label: 'ZIP', tone: '#c084fc' }
  if (
    [
      'js',
      'ts',
      'tsx',
      'jsx',
      'py',
      'rs',
      'go',
      'json',
      'html',
      'css',
      'md',
      'sql',
      'sh',
      'yaml',
      'yml',
    ].includes(ext)
  )
    return { label: ext.toUpperCase().slice(0, 4), tone: '#38bdf8' }
  if (['mp4', 'webm', 'mov', 'ogv', 'm4v'].includes(ext) || mime?.startsWith('video/'))
    return { label: 'VIDEO', tone: '#a78bfa' }
  return { label: (ext || 'FILE').toUpperCase().slice(0, 4), tone: '#94a3b8' }
}
