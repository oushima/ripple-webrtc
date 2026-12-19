import { test, expect, setup, button, type Page } from './fixtures'

async function enableSignaling(p: Page) {
  await button(p, 'Profile and settings').click()
  await p.locator('.settings-rail-list button', { hasText: 'General' }).click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Close').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}

async function setProfile(p: Page, firstName: string, role: string) {
  await button(p, 'Profile and settings').click()
  await p.locator('.settings-profile-footer').click()
  await p.getByLabel('Display name', { exact: true }).fill(firstName)
  await p.getByLabel('Role', { exact: true }).fill(role)
  await button(p, 'Close').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}

test('self-call identity, camera notice, SVG sticker reactions, hand badge, morphed dock, corner pill, layout, and inline Meeting tools', async ({
  page: p,
}) => {
  await setup(p)
  await p.setViewportSize({ width: 1280, height: 820 })
  await p.goto('/?view=meetings')
  await p.locator('.home-empty').waitFor()
  if (await button(p, 'Not now').isVisible()) await button(p, 'Not now').click()

  await setProfile(p, 'River', 'Designer')
  await enableSignaling(p)

  // Go to Calls preview and dial own 6-digit code
  await button(p, 'Calls').click()
  const codeEl = p.locator('.call-shortcuts b').first()
  await expect(codeEl).toHaveText(/^\d{6}$/)
  const ownCode = await codeEl.innerText()
  await p.getByLabel('Six-digit code or invite link').fill(ownCode)
  await p.getByLabel('Six-digit code or invite link').press('Enter')

  // 1. Incoming call shows 'Incoming call' + real user name + code (NOT Test call) and clear camera notice
  await expect(p.locator('.phone-state')).toHaveText('Incoming call')
  await expect(p.locator('.phone-screen h1')).toHaveText('River')
  await expect(p.locator('.phone-address')).toHaveText(ownCode)
  await expect(p.locator('.phone-camera')).toHaveText(
    'Your camera won’t be visible to others when you connect',
  )

  // Answer own call -> enters 2-tile desktop conference stage
  await button(p, 'Answer').click()
  await expect(p.locator('.call-dock')).toBeVisible()
  await expect(p.locator('.tile:not(.local)')).toHaveCount(1)

  // 2. Remote self-call tile shows real name + role (NOT Test call / TC)
  const remoteTile = p.locator('.tile:not(.local)')
  await expect(remoteTile.locator('.tag-name')).toHaveText('River')
  await expect(remoteTile.locator('.tag small')).toHaveText('Designer')
  await expect(remoteTile.locator('.avatar strong')).toHaveText('R')

  // 3. Corner tools pill has NO empty third-slot gap when Chat is absent
  const cornerWidth = await p.evaluate(() => {
    const shell = document.querySelector('.shell.conference')!
    return parseFloat(getComputedStyle(shell, '::after').width)
  })
  expect(cornerWidth).toBe(104)

  // 4. Sticker reactions: morphed dock row -> expand to all 63 stickers -> float on sender tile
  await button(p, 'Send a reaction').click()
  await expect(p.locator('.call-dock.morphed .reaction-strip button')).toHaveCount(13)
  await button(p, 'All stickers').click()
  await expect(p.locator('.call-dock.morphed .reaction-grid button')).toHaveCount(63)
  await button(p, 'React Heart').click()
  const localSticker = p.locator('.tile.local .tile-reaction')
  await expect(localSticker).toHaveAttribute('data-reaction', 'Heart')
  expect(
    await localSticker
      .locator('svg.sticker')
      .evaluate((el) => (el as SVGGraphicsElement).getBBox().width),
  ).toBeGreaterThan(40)

  // 5. Raised hand badge sits in bottom-left of tile (clear of top-left tag and dock) and is clickable to lower
  await button(p, 'Raise hand').click()
  const localHand = p.locator('.tile.local .tile-hand')
  await expect(localHand).toBeVisible()
  const handBox = (await localHand.boundingBox())!
  const tagBox = (await p.locator('.tile.local .tag').boundingBox())!
  const dockBox = (await p.locator('.call-dock').boundingBox())!
  const overlapsDock =
    handBox.x < dockBox.x + dockBox.width &&
    handBox.x + handBox.width > dockBox.x &&
    handBox.y < dockBox.y + dockBox.height &&
    handBox.y + handBox.height > dockBox.y
  expect(handBox.y).toBeGreaterThan(tagBox.y + tagBox.height)
  expect(overlapsDock).toBe(false)
  await localHand.click()
  await expect(localHand).toHaveCount(0)

  // 6. Call options morphs the dock itself (tray inside dock, zero floating dialog.call-menu)
  await button(p, 'Call options').click()
  await expect(p.locator('.call-dock.morphed .dock-more-grid')).toBeVisible()
  await expect(p.locator('dialog.call-menu')).toHaveCount(0)
  await p.waitForTimeout(340)
  const morphedDock = (await p.locator('.call-dock.morphed').boundingBox())!
  const moreTray = (await p.locator('.call-dock.morphed .dock-tray').boundingBox())!
  expect(moreTray.y).toBeGreaterThanOrEqual(morphedDock.y)
  expect(moreTray.y + moreTray.height).toBeLessThanOrEqual(morphedDock.y + morphedDock.height)

  // 7. Redesigned Call layout dialog matches Settings cards
  await button(p, 'Adjust view').click()
  await expect(p.locator('dialog[open] .call-layout-panel')).toBeVisible()
  await button(p, 'Done').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)

  // 8. Meeting tools side panel slides inline without opening Settings modal
  await button(p, 'Meeting tools').click()
  await expect(p.locator('.meeting-panel .rail-group')).toBeVisible()
  await p.locator('.meeting-panel button', { hasText: 'Adjust view' }).click()
  await expect(p.locator('.meeting-panel .call-layout-panel')).toBeVisible()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
  await p.locator('.meeting-panel .rail-back').click()
  await p.locator('.meeting-panel button', { hasText: 'Call settings' }).click()
  await expect(p.locator('.meeting-panel .rail-group button', { hasText: 'Video' })).toBeVisible()
  await p.locator('.meeting-panel .rail-group button', { hasText: 'Video' }).click()
  await expect(p.locator('.meeting-panel .rail-settings')).toBeVisible()
  await expect(p.locator('dialog[open]')).toHaveCount(0)

  await button(p, 'End call').click()
})
