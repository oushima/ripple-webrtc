import vnu from 'vnu-jar'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = await mkdtemp(join(tmpdir(), 'ripple-html-'))
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({ args: ['--mute-audio', '--use-fake-device-for-media-stream'] })
const files = ['index.html', 'dist/index.html']
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(7500)
  const click = (name) =>
    page
      .getByRole('button', {
        name: name === 'Settings' ? /^(Settings|Profile and settings)$/ : name,
        exact: true,
      })
      .first()
      .click()
  const section = (name) =>
    page.locator('.settings-rail').getByRole('button', { name, exact: true }).click()
  async function save(name) {
    const filename = join(folder, name + '.html')
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)),
        ),
    )
    await writeFile(filename, await page.content())
    files.push(filename)
  }
  await page.goto(server.resolvedUrls.local[0] + '?view=meetings')
  await page.locator('.home-empty').waitFor()
  await save('home')
  await page.getByRole('button', { name: 'New meeting' }).first().click()
  await save('meeting-form')
  await page.getByLabel('Meeting title').fill('Review')
  await click('Save')
  await page.locator('.agenda-item').waitFor()
  await click('Add to calendar')
  await save('calendar-menu')
  await page.keyboard.press('Escape')
  await click('Delete')
  await save('confirm-removal')
  await click('Cancel')
  await click('Open calendar')
  await save('calendar')
  await page.keyboard.press('Escape')
  await click('Contacts')
  await save('contacts')
  await click('Add contact')
  await save('entry')
  await click('Close')
  await click('Calls')
  await save('calls')
  await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('River')
  await save('preview')
  await click('Select microphone')
  await save('device-picker')
  await page.keyboard.press('Escape')
  await click('Settings')
  for (const name of ['Audio', 'Video', 'Captions', 'Translation', 'Reactions', 'General']) {
    await section(name)
    await save('settings-' + name)
  }
  await section('Profile')
  await save('profile')
  const pic = await page.evaluate(
    () => globalThis.document.createElement('canvas').toDataURL().split(',')[1],
  )
  await page
    .getByLabel('Profile photo file')
    .setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(pic, 'base64') })
  await page.getByAltText('Photo crop').waitFor()
  await save('crop')
  await click('Close')
  for (const name of ['Capacity', 'Use invite', 'Help and permissions', 'Background', 'Settings']) {
    await click(name)
    if (name === 'Settings') await page.getByRole('switch', { name: 'STUN or TURN' }).click()
    await save(name.replaceAll(' ', '-'))
    await click('Close')
  }
  await click('Settings')
  await click('Sounds')
  await page.getByRole('group', { name: 'Ringtones' }).waitFor()
  await save('sounds')
  await section('Audio')
  await page.locator('dialog').getByRole('button', { name: 'Select microphone' }).waitFor()
  await save('audio-devices')
  await section('Call quality')
  await page.locator('.sheet:not([inert])').getByRole('button', { name: 'Video', exact: true }).click()
  await page.getByRole('group', { name: 'Send resolution' }).waitFor()
  await save('quality-video')
  await click('Back')
  await page.locator('.sheet:not([inert])').getByRole('button', { name: 'Audio', exact: true }).click()
  await page.getByRole('group', { name: 'Microphone bitrate' }).waitFor()
  await save('quality-audio')
  await click('Close')
  await click('Settings')
  await page.getByRole('switch', { name: 'STUN or TURN' }).click()
  await click('Close')
  await click('Create invite')
  await page.getByLabel('Share code').waitFor()
  await save('invite')
  await click('Close')
  await save('call')
  await click('Meeting tools')
  await save('tools')
  await click('Timer')
  await save('timer')
  await click('Close panel')
  await click('Video options')
  await save('video-tray')
  await click('Send a reaction')
  await save('reactions')
  await click('Send a reaction')
  await click('Chat')
  await click('Stickers')
  await page.getByRole('button', { name: 'Soldier' }).waitFor()
  await save('chat')
  await click('Close')
  await click('Call options')
  await save('options')
  await click('Record call')
  await save('recording')
  await click('Close')
  await page.getByRole('button', { name: /^Call layout/ }).click()
  await save('layout')
  await click('Close')
  await click('End call')
  await click('Settings')
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await click('Close')
  await click('Nearby')
  await save('nearby')
  await click('Close Nearby')
  await save('dial')
  await click('Share link')
  await page.getByLabel('Share code').waitFor()
  await save('share-link')
  const result = await vnu.vnu.check(['--format', 'text', ...files])
  console.log(result || 'Nu HTML Checker passed for ' + files.length + ' documents.')
} finally {
  await browser.close()
  await server.close()
  await rm(folder, { recursive: true, force: true })
}
