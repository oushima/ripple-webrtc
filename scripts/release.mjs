// Public snapshots are assembled from reviewed blobs only. No local commit,
// tag, branch, remote, user identity or working directory is copied.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  lstatSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const manifest = 'public.sha256'
const locked = new Map([
  ['public/portrait-34f631a9.webp', '34f631a9afe66555a2da0954667e5a54eb96a19f37d883889d3d5b2c756c362d'],
  [
    'public/portrait-matte-2ca9fa97.png',
    '2ca9fa974b907891bbcef917a975b72657ad294d0a8196a6a11ac90035fb6bb1',
  ],
  ['public/google-sans.woff2', '70ed13275972448c0ae41790dd989c8dda3d04b704bac9608d77de2f60b11117'],
  ['public/OFL.txt', '87df66a27df6c9a3a463f0d13c4852dafba7e315dc7c6b41a351deddd6d71bc3'],
  ['public/icon-192.png', '80c24c40ad66192733a7f25b1f2fdd3fdabd58f9ce8d884c93923ced1f0f16bb'],
  ['public/icon-512.png', 'e3d4a98f8e807fc7fbe6e2ef5667ec97205d494f7e9221086f610bca4f1c088b'],
  ['public/ripple-b5b62f90.mp3', 'b5b62f900e10fe3cc1ad48bd625102245fd920c73db8ceb045a0ac441dd80d58'],
  ['public/soda-pop-fe692672.mp3', 'fe692672008139b95a2a8e1f4b57489dfa6dfa5785a63484f06074c9926c90cf'],
  ['public/sunroom-9f622e6d.mp3', '9f622e6dbf1eee7db46ca03aeef968fe834ab3e0f765ee9f83022bc1eacc5c48'],
  [
    'public/paper-plane-4cb28142.mp3',
    '4cb28142d201adad358dfdd74bdf9527bd88b9c1ea5d663189329da23829e117',
  ],
  [
    'public/pocket-arcade-e2021b8e.mp3',
    'e2021b8e3a9d336ae32e8891aef33eb06855d415cf0056bdcce9b402a9bad344',
  ],
  ['public/bamboo-dac910e8.mp3', 'dac910e804b76d29d515c5b357a9a3047527d21cc0a3e4f12c6e05575c10fa49'],
  ['public/cloud-nine-54a36f97.mp3', '54a36f9779b722a74a242f2405cccefdca0d067e8965e13713b17d3a689b92d7'],
  ['public/orbit-f803a378.mp3', 'f803a3786088023d365764b6e244326f6ab225fb0db4bc4843f60dcf5161cf0c'],
  [
    'public/night-train-e0344b71.mp3',
    'e0344b71b5103f4ac5b16af0bb56b53a8470088fa489ac92642fbb776c0122ce',
  ],
  ['public/skyline-b3d34a7d.mp3', 'b3d34a7da3649e6789c409be678b1d1124f1c45e2f388dced5bc675263482bf6'],
  ['src/faces.svg', '5316158c7735cda2bb27ff33bfc109157cc9b0ddca82e3b2436e020a113be0b7'],
  ['public/NOTICE.txt', '169dc7e9f620f8edcca1be25e4b86d278a6aecf5422328c3961c830c06e7bfc5'],
  ['public/allow.png', 'd6cf4c22f492d50b8ad21eb79ddb58f2c17ec940078681a9f1bc322ede8bc833'],
  ['public/block.png', '0237319b43577f5502bd33c9cc72044b248dc441a3934c1bd03d69e395481304'],
  ['public/group1-shard1of1.bin', '2d23f96bc1be36a9a1d321d6141c0143fa7b4e949d786b257a31dbdc67e3e5d9'],
  [
    'public/bg-glass-office-6f4053db.webp',
    '6f4053db1ce539c94697ce1c4d1d6e20543ee54bad4aeea007f94d80a39ae659',
  ],
  [
    'public/bg-oak-study-db5e7adc.webp',
    'db5e7adc213f3c0cd9a0e3be092df51327a08bd422402a70bde0a5d15e9e9095',
  ],
  [
    'public/bg-minimal-studio-c16b7723.webp',
    'c16b7723401a393d13fbec18d7d5c06ff633a8514196db034d2cc3927c91812f',
  ],
  [
    'public/bg-modern-cafe-951a0105.webp',
    '951a0105ec1af3d50712b86ef3eec9a49719bf6d96f6c5fe58038d5ff817e5d0',
  ],
  [
    'public/bg-garden-loft-f02c4cec.webp',
    'f02c4cec84358f87931a01e96deb3ee99b513223d809e09006612da5043d0543',
  ],
])
const digest = (data) => createHash('sha256').update(data).digest('hex')
const git = (...args) => execFileSync('git', args, { maxBuffer: 8 * 1024 * 1024 })
const reject = (message) => {
  throw Error(message)
}
const allowed =
  /^(?:(?:src|tests)\/[\w.-]+\.(?:css|vue|ts)|scripts\/[\w.-]+\.mjs|signal\/(?:go\.(?:mod|sum)|(?:lines|main|moderation|nearby|push|turn|webhook)(?:_test)?\.go|fly\.toml|Dockerfile|\.dockerignore)|desktop\/(?:Cargo\.toml|build\.rs|tauri\.conf\.json|Entitlements\.plist|README\.md|src\/[\w.-]+\.rs|capabilities\/[\w.-]+\.json)|extension\/[\w.-]+\.(?:json|html|css|js)|public\/(?:NOTICE\.txt|model\.json|grain\.svg|ripple\.svg|manifest\.webmanifest|sw\.js)|\.github\/workflows\/pages\.yml|\.gitignore|\.prettier(?:rc|ignore)|LICENSE|README\.md|package(?:-lock)?\.json|index\.html|tsconfig\.json|(?:vite|playwright)\.config\.ts|eslint\.config\.js|public\.sha256)$/
const sensitive =
  /(?:\/(?:Users|home|var\/folders)\/[^/\s]+\/|[a-z]:[\\/]Users[\\/]|-----BEGIN [\w ]*PRIVATE KEY-----|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/[^/\s]*:[^/\s]*@)/i
function inspect(name, bytes) {
  if (locked.has(name)) {
    if (digest(bytes) !== locked.get(name)) reject('Unreviewed binary')
    return
  }
  if (!allowed.test(name) || name.includes('..') || bytes.includes(0))
    reject('Unapproved path or binary')
  const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const user = basename(homedir())
  if (sensitive.test(body) || (user.length >= 5 && body.includes('/' + user + '/')))
    reject('Possible private data')
}
export function readSnapshot(staged = false) {
  const rows = git(...(staged ? ['ls-files', '--stage', '-z'] : ['ls-tree', '-rz', 'HEAD']))
    .toString()
    .split('\0')
    .filter(Boolean)
  const files = new Map()
  for (const row of rows) {
    const parts = /^100644 (?:blob )?([a-f0-9]{40,64})(?: 0)?\t([^\n\t]+)$/.exec(row)
    if (!parts) reject('Only regular, resolved files can be released')
    const [, id, name] = parts
    const bytes = git('cat-file', 'blob', id)
    inspect(name, bytes)
    files.set(name, bytes)
  }
  return files
}
export function inventory(files) {
  return [...files.keys()]
    .filter((name) => name !== manifest)
    .sort()
    .map((name) => digest(files.get(name)) + '  ' + name + '\n')
    .join('')
}
function reviewed(files) {
  const data = inventory(files)
  if (!data || files.get(manifest)?.toString() !== data)
    reject('Snapshot differs from the reviewed manifest')
  return digest(data)
}
function temporary(run) {
  const base = mkdtempSync(join(tmpdir(), 'ripple-review-'))
  try {
    return run(base)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
}
function extract(files, base) {
  for (const [name, bytes] of files) {
    if (name.includes('..') || !/^[\w./-]+$/.test(name) || name.startsWith('/')) reject('Unsafe path')
    const path = join(base, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes, { flag: 'wx' })
  }
}
function scan(files) {
  temporary((base) => {
    const folder = join(base, 'source')
    extract(files, folder)
    const config = join(base, 'default.toml')
    writeFileSync(
      config,
      [
        '[extend]',
        'useDefault = true',
        '',
        '# Allowlist only the public Giphy demo key in src/chatMedia.ts (and its built bundle).',
        '# Any changed key or other secret is still blocked.',
        '[[allowlists]]',
        'description = "Public Giphy demo key"',
        "paths = ['''^(?:src/chatMedia\\.ts|scripts/release\\.mjs|assets/index-[\\w-]{8}\\.js)$''']",
        'regexTarget = "secret"',
        "regexes = ['''^GlVGYHkr3WSBnllca54iNt0yFbjz7L65$''']",
        '',
      ].join('\n'),
    )
    try {
      execFileSync(
        'gitleaks',
        [
          'dir',
          folder,
          '--config',
          config,
          '--no-banner',
          '--redact=100',
          '--ignore-gitleaks-allow',
          '--gitleaks-ignore-path',
          base,
        ],
        { cwd: base, stdio: 'pipe' },
      )
    } catch {
      reject('Secret scan failed or Gitleaks is unavailable. Nothing was sent.')
    }
  })
}
function gitPath(name) {
  return git('rev-parse', '--git-path', name).toString().trim()
}
const prepush =
  '#!/bin/sh\necho "Raw pushes are disabled. Use the reviewed release command." >&2\nexit 1\n'
const precommit = '#!/bin/sh\nexec node scripts/release.mjs staged\n'
function install(hash, approval) {
  if (approval !== hash) reject('Pass the reviewed manifest digest explicitly')
  if (
    git('config', '--get-regexp', '^(core\\.hookspath|core\\.repositoryformatversion)$')
      .toString()
      .toLowerCase()
      .includes('core.hookspath')
  )
    reject('Inspect the pre-existing hooks path before installing')
  mkdirSync(gitPath('hooks'), { recursive: true })
  const hooks = [
    ['hooks/pre-push', prepush],
    ['hooks/pre-commit', precommit],
  ]
  for (const [name, content] of hooks)
    if (existsSync(gitPath(name)) && readFileSync(gitPath(name), 'utf8') !== content)
      reject('An existing hook would be overwritten')
  for (const [name] of hooks)
    if (lstatSync(gitPath(name), { throwIfNoEntry: false })?.isSymbolicLink()) reject('Unsafe hook')
  for (const [name, content] of hooks) {
    writeFileSync(gitPath(name), content, { mode: 0o755 })
    chmodSync(gitPath(name), 0o755)
  }
  writeFileSync(gitPath('ripple-approved'), hash + '\n')
}
function checkLocal(hash) {
  if (
    git('config', '--get-regexp', '^(core\\.hookspath|core\\.repositoryformatversion)$')
      .toString()
      .toLowerCase()
      .includes('core.hookspath')
  )
    reject('Local hooks path changed')
  const approval = gitPath('ripple-approved')
  if (!existsSync(approval) || readFileSync(approval, 'utf8').trim() !== hash)
    reject('This release has no local approval')
  for (const [name, content] of [
    ['hooks/pre-push', prepush],
    ['hooks/pre-commit', precommit],
  ]) {
    const info = lstatSync(gitPath(name))
    if (!info.isFile() || !(info.mode & 0o100) || readFileSync(gitPath(name), 'utf8') !== content)
      reject('Local guard missing')
  }
}
// Static hosting gets an independently reviewed build, with no source maps,
// local configuration, extra public assets or symlinks.
function siteFiles(source) {
  const files = new Map()
  if (!lstatSync('dist').isDirectory()) reject('Missing build directory')
  function visit(folder) {
    for (const entry of readdirSync(join('dist', folder), { withFileTypes: true })) {
      const name = folder + entry.name
      if (entry.isDirectory() && ['assets', 'calls', 'meetings', 'contacts'].includes(name)) {
        visit(name + '/')
        continue
      }
      if (!entry.isFile()) reject('Only regular site files are permitted')
      const bytes = readFileSync(join('dist', name))
      const original = source.get('public/' + name)
      if (/^(calls|meetings|contacts)\/index\.html$/.test(name)) {
        const html = readFileSync('dist/index.html', 'utf8')
        if (bytes.toString() !== html.replace('<head>', '<head><base href="../">'))
          reject('Unexpected tab page')
      } else if (original) {
        if (!original.equals(bytes)) reject('Unreviewed public asset')
      } else if (/^assets\/tfjs-backend-wasm(?:-simd|-threaded-simd)?-[\w-]{8}\.wasm$/.test(name)) {
        const module = entry.name.slice(0, -14) + '.wasm'
        if (!bytes.equals(readFileSync(join('node_modules/@tensorflow/tfjs-backend-wasm/dist', module))))
          reject('Unknown WebAssembly module')
      } else {
        if (
          name !== 'index.html' &&
          !/^assets\/(?:index|aura\.worker|portrait\.worker|sample\.worker)-[\w-]{8}\.(?:js|css)$/.test(
            name,
          )
        )
          reject('Unexpected static file')
        if (sensitive.test(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
          reject('Possible private data in build')
      }
      files.set(name, bytes)
    }
  }
  visit('')
  const mainBundle = [...files.entries()].find(
    ([n]) => n.startsWith('assets/index-') && n.endsWith('.js'),
  )
  if (!files.has('index.html') || !mainBundle) reject('Incomplete static build')
  if (
    !process.env.RIPPLE_ALLOW_SERVERLESS_PAGES &&
    mainBundle[1].toString('utf8').includes('ripple-unconfigured-signal-origin')
  )
    reject('Pages build is missing RIPPLE_SIGNAL_ORIGIN (run: npm run build:pages)')
  for (const name of source.keys())
    if (name.startsWith('public/') && !files.has(name.slice(7))) reject('Missing public asset')
  files.set('.nojekyll', Buffer.alloc(0))
  return files
}

// KEEP: never push from the development repo. The history test commits and
// removes a private marker, then checks every object in the public graph.
function publish(source, owner, pages = false, approval) {
  checkLocal(reviewed(source))
  const files = pages ? siteFiles(source) : source
  scan(files)
  if (pages) {
    const value = digest(inventory(files))
    if (!approval) return { dryRun: true, staticDigest: value, files: files.size }
    if (value !== approval) reject('Static build changed after review')
  }
  const ref = pages ? 'refs/heads/gh-pages' : 'refs/heads/main'
  if (owner && !/^[a-z0-9][a-z0-9-]{0,38}$/i.test(owner)) reject('Invalid repository owner')
  return temporary((dir) => {
    const env = {
      PATH: process.env.PATH,
      TZ: 'UTC',
      HOME: homedir(),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(dir, 'no-config'),
      GIT_AUTHOR_NAME: 'Ripple',
      GIT_COMMITTER_NAME: 'Ripple',
      GIT_AUTHOR_EMAIL: ['ripple', 'users.invalid'].join('@'),
      GIT_COMMITTER_EMAIL: ['ripple', 'users.invalid'].join('@'),
      GIT_TERMINAL_PROMPT: '0',
    }
    const run = (args, input) =>
      execFileSync('git', ['-c', 'credential.helper=!gh auth git-credential', ...args], {
        cwd: dir,
        env,
        input,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
        .toString()
        .trim()
    run(['init', '--bare', '--template=', '--initial-branch=main'])
    const target = 'https://github.com/' + owner + '/ripple-webrtc.git'
    const receipt = gitPath(pages ? 'ripple-pages-tip' : 'ripple-public-tip')
    const parent = []
    if (owner) {
      const remote = run(['ls-remote', '--heads', target, ref])
      const last = existsSync(receipt) ? readFileSync(receipt, 'utf8').trim() : ''
      if (remote) {
        const tip = remote.split(/\s/)[0]
        if (last !== target + ' ' + tip) reject('Unrecognized public history. Refusing to overwrite.')
        run(['fetch', '--no-tags', target, tip])
        parent.push('-p', tip)
      } else if (last || (!pages && run(['ls-remote', '--refs', target])))
        reject('Expected a new empty repository')
    }
    const scratch = join(dir, 'blob')
    for (const [name, bytes] of files) {
      writeFileSync(scratch, bytes)
      const oid = run(['hash-object', '-w', scratch])
      run(['update-index', '--add', '--cacheinfo', '100644,' + oid + ',' + name])
    }
    rmSync(scratch, { force: true })
    const tree = run(['write-tree'])
    if (parent.length && tree === run(['rev-parse', parent[1] + '^{tree}']))
      return { tree, commit: parent[1], unchanged: true }
    const commit = run(['commit-tree', tree, ...parent, '-m', 'Publish reviewed Ripple snapshot'])
    if (run(['rev-parse', commit + '^{tree}']) !== tree) reject('Tree verification failed')
    const metadata = run(['cat-file', 'commit', commit])
      .split('\n')
      .filter((line) => /^(author|committer) /.test(line))
    if (
      metadata.length !== 2 ||
      metadata.some(
        (line) => !/^(author|committer) Ripple <ripple@users[.]invalid> [0-9]+ [+]0000$/.test(line),
      )
    )
      reject('Commit identity verification failed')
    run(['fsck', '--strict', '--no-dangling', commit])
    if (owner) {
      run(['push', '--no-follow-tags', target, commit + ':' + ref])
      writeFileSync(receipt, target + ' ' + commit + '\n')
    }
    return {
      tree,
      commit,
      history: run(['rev-list', '--count', commit]),
      objects: run(['rev-list', '--objects', commit]).split('\n').length,
    }
  })
}

function deploy(files, app, origin) {
  checkLocal(reviewed(files))
  scan(files)
  if (
    !/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(app ?? '') ||
    !/^https:\/\/[a-z0-9.-]+$/.test(origin ?? '') ||
    new URL(origin).origin !== origin
  )
    reject('Pass the Fly app name and one HTTPS Pages origin')
  temporary((dir) => {
    const context = new Map(
      [
        'Dockerfile',
        '.dockerignore',
        'go.mod',
        'go.sum',
        'main.go',
        'lines.go',
        'nearby.go',
        'push.go',
        'turn.go',
        'moderation.go',
        'webhook.go',
        'fly.toml',
      ].map((name) => [name, files.get('signal/' + name)]),
    )
    extract(context, dir)
    execFileSync(
      'fly',
      ['deploy', '--app', app, '--ha=false', '--local-only', '--env', 'RIPPLE_WEB_ORIGIN=' + origin],
      { cwd: dir, stdio: 'inherit' },
    )
  })
}

function main([cmd, arg, origin]) {
  const files = readSnapshot(cmd === 'staged' || cmd === 'manifest')
  if (cmd === 'manifest') {
    scan(files)
    process.stdout.write(inventory(files))
    return
  }
  if (cmd === 'staged') {
    scan(files)
    return
  }
  const hash = reviewed(files)
  if (cmd === 'verify') {
    console.log('Verified reviewed snapshot', hash)
    return
  }
  if (cmd === 'protect') {
    scan(files)
    install(hash, arg)
    return
  }
  if (cmd === 'pages' && arg) {
    console.log(publish(files, arg, true, origin))
    return
  }
  if (cmd === 'fly') {
    deploy(files, arg, origin)
    return
  }
  if (cmd === 'check' || (cmd === 'github' && arg)) {
    console.log(
      cmd === 'check' ? 'Local dry run' : 'Published',
      publish(files, cmd === 'check' ? undefined : arg),
    )
    return
  }
  reject('Specify a release command')
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(
      error instanceof Error && !('code' in error)
        ? error.message
        : 'Release check failed. Inspect the local inputs and tool access.',
    )
    process.exitCode = 1
  }
}
