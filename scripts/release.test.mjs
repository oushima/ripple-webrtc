import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash, randomBytes } from 'node:crypto'

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'release-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const path = (name) => join(cwd, name)
  function run(cmd, args, pass = true) {
    const res = spawnSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: path('no-config'), GIT_CONFIG_NOSYSTEM: '1' },
    })
    const output = res.stdout + res.stderr
    assert.equal(res.status === 0, pass, output)
    return output
  }
  const git = (...args) => run('git', args)
  const gate = (...args) =>
    run(process.execPath, ['scripts/release.mjs', ...args], args.at(-1) !== 'fail')
  const write = (file, body) => writeFileSync(path(file), body)
  git('init', '--initial-branch=main', '--template=')
  git('config', 'user.name', 'Local Identity')
  git('config', 'user.email', ['fixture', 'example.invalid'].join('@'))
  mkdirSync(path('scripts'))
  write('scripts/release.mjs', readFileSync(fileURLToPath(new URL('./release.mjs', import.meta.url))))
  const marker = randomBytes(20).toString('hex')
  write('README.md', marker)
  git('add', '.')
  git('commit', '-m', marker)
  write('README.md', 'Reviewed')
  git('add', 'README.md')
  const manifest = gate('manifest')
  write('public.sha256', manifest)
  git('add', 'public.sha256')
  git('commit', '-m', 'Clean tree')
  const hash = createHash('sha256').update(manifest).digest('hex')
  gate('protect', hash)
  return { git, gate, write, path, run, hash, marker }
}
test('dry run has a single root and only the approved tree, even with private history', (t) => {
  const { git, gate, write, path, run, hash, marker } = project(t)
  write('.env', marker)
  write('README.md', marker)
  const output = gate('check')
  assert.ok(!output.includes(marker))
  assert.match(output, /history: '1'/)
  assert.match(output, /objects: 6/)
  assert.ok(output.includes(git('rev-parse', 'HEAD^{tree}').trim()))
  git('init', '--bare', 'sink')
  assert.match(run('git', ['push', 'sink', 'main'], false), /Raw pushes are disabled/)
  assert.equal(git('--git-dir=sink', 'rev-list', '--all'), '')
  chmodSync(path('.git/hooks/pre-push'), 0o644)
  assert.match(gate('check', 'fail'), /guard missing/)
  gate('protect', hash)
  git('config', 'core.hooksPath', 'missing')
  assert.match(gate('check', 'fail'), /hooks path/)
})
test('unapproved path, link, binary, local path, address and synthetic token stop publication', (t) => {
  const { git, gate, write, path } = project(t)
  for (const [name, value] of [
    ['.env', 'example'],
    ['private.txt', 'unreviewed'],
    ['README.md', Buffer.from([0, 5, 7])],
    ['README.md', ['', 'Users', 'example', 'file'].join('/')],
    ['README.md', ['fixture', 'example.invalid'].join('@')],
    ['README.md', 'gh' + 'p_' + randomBytes(18).toString('hex')],
  ]) {
    write(name, value)
    git('add', '-f', name)
    const output = gate('staged', 'fail')
    assert.ok(!output.includes(value.toString()))
    git('read-tree', 'HEAD')
  }
  symlinkSync('README.md', path('scripts/link.mjs'))
  git('add', 'scripts/link.mjs')
  assert.match(gate('staged', 'fail'), /regular/)
})
test('the ringtone pin rejects replaced audio or an extra file', (t) => {
  const { path, gate, write, git } = project(t)
  mkdirSync(path('public'))
  const pins = [
    ...readFileSync(path('scripts/release.mjs'), 'utf8').matchAll(/'(public\/[\w-]+\.mp3)'/g),
  ].map((m) => m[1])
  assert.equal(pins.length, 10)
  for (const name of pins) {
    write(name, Buffer.from([1, 0, 2]))
    git('add', name)
    assert.match(gate('staged', 'fail'), /Unreviewed binary/)
    git('read-tree', 'HEAD')
  }
  write('public/other.mp3', Buffer.from([1, 0, 2]))
  git('add', 'public/other.mp3')
  assert.match(gate('staged', 'fail'), /Unapproved path/)
})
test('home screen icons are pinned and only the reviewed manifest path is allowed', (t) => {
  const { path, gate, write, git } = project(t)
  mkdirSync(path('public'))
  for (const name of ['icon-192.png', 'icon-512.png', 'extra.webmanifest']) {
    write('public/' + name, 'changed')
    git('add', 'public/' + name)
    assert.match(gate('staged', 'fail'), name.endsWith('png') ? /Unreviewed binary/ : /Unapproved path/)
    git('read-tree', 'HEAD')
  }
})
test('modified bytes and self-approved manifests fail before any upload', (t) => {
  const { git, gate, write } = project(t)
  write('README.md', 'Unreviewed change')
  git('add', 'README.md')
  git('commit', '-m', 'Edit')
  assert.match(gate('check', 'fail'), /differs/)
  write('public.sha256', gate('manifest'))
  git('add', 'public.sha256')
  git('commit', '-m', 'New manifest')
  assert.match(gate('check', 'fail'), /no local approval/)
})

test('Pages dry run checks a separate digest and denies extra files and changed assets', (t) => {
  const { path, gate, write } = project(t)
  mkdirSync(path('dist/assets'), { recursive: true })
  write('dist/index.html', '<title>Test</title>')
  write('dist/assets/index-Abcd1234.js', 'void 0')
  mkdirSync(path('dist/calls'))
  write('dist/calls/index.html', 'unreviewed')
  assert.match(gate('pages', 'example', 'fail'), /Unexpected tab page/)
  write('dist/calls/index.html', '<title>Test</title>')
  const review = gate('pages', 'example')
  const digest = /staticDigest: '([a-f0-9]{64})'/.exec(review)[1]
  assert.match(review, /dryRun: true/)
  write('dist/index.html', 'changed')
  write('dist/calls/index.html', 'changed')
  assert.match(gate('pages', 'example', digest, 'fail'), /changed after review/)
  write('dist/extra.log', 'extra')
  assert.match(gate('pages', 'example', 'fail'), /Unexpected static file/)
})

test('Pages dry run rejects a build missing RIPPLE_SIGNAL_ORIGIN unless explicitly allowed', (t) => {
  const { path, gate, write } = project(t)
  mkdirSync(path('dist/assets'), { recursive: true })
  write('dist/index.html', '<title>Test</title>')
  write('dist/assets/index-Abcd1234.js', 'const tag="ripple-unconfigured-signal-origin";void tag')
  assert.match(gate('pages', 'example', 'fail'), /missing RIPPLE_SIGNAL_ORIGIN/)
  write('dist/assets/index-Abcd1234.js', 'const s="https://ripple-webrtc.fly.dev";void s')
  assert.match(gate('pages', 'example'), /dryRun: true/)
})
