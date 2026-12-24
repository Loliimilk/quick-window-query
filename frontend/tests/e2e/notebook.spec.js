import { expect, test } from '@playwright/test'
import { checkPage, isolateServices } from './fixtures.js'

test.beforeEach(isolateServices)
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('appLanguage', 'en'))
  await page.goto('/')
  await page.locator('#buttonnote').click()
  await page.locator('.notes-root-row').click()
})
test.afterEach(checkPage)

const file = (page, name) => page.locator('.notes-file-open').getByText(name, { exact: true })
const toolbar = (page, name) => page.locator('.notes-explorer-actions').getByRole('button', { name })
const folder = (page, name) => page.locator('.notes-folder-name').filter({ hasText: name })

async function reopen(page) {
  await page.reload()
  await page.locator('#buttonnote').click()
  await expect(page.locator('.notes-page')).toBeVisible()
}

async function newNote(page, name, markdown) {
  await toolbar(page, 'New note').click()
  await page.locator('.notes-title-input').fill(name)
  if (markdown) await page.locator('.cm-content').fill(markdown)
  await expect(file(page, name)).toBeVisible()
}

async function createNamed(page, kind, name) {
  await toolbar(page, 'New ' + kind).click()
  const draft = page.locator('.notes-tree-draft input')
  await draft.fill(name)
  await draft.press('Enter')
}

async function addCard(page, name) {
  await page.locator('.notes-canvas-add > button').click()
  await page.locator('.notes-canvas-menu').getByTitle(name, { exact: true }).click()
  await expect(page.getByRole('article', { name, exact: true })).toBeVisible()
}

async function requestDelete(page, target) {
  // Scrolling the explorer closes its menu. Bring the row into view before opening it.
  await target.hover()
  await target.click({ button: 'right' })
  await page.locator('.notes-tree-menu').getByRole('button', { name: /^Delete/ }).click()
  return page.locator('.notes-delete-confirm')
}

test('Markdown survives reload and renders in a read-only Canvas card', async ({ page }) => {
  const markdown = '## Chapter\n**Bold** *Italic* ~~Removed~~\n`inline` [[Index|Go back]]\n```\n**literal**\n```\nEnd'
  await newNote(page, 'Formatting', markdown)
  await reopen(page)
  await file(page, 'Formatting').click()
  const editor = page.locator('.cm-content')
  await editor.press('Control+End')
  for (const [style, text] of [
    ['heading-2', 'Chapter'], ['strongemphasis', 'Bold'], ['emphasis', 'Italic'],
    ['strikethrough', 'Removed'], ['inlinecode', 'inline'], ['wikilink', 'Go back'],
  ]) {
    await expect(editor.locator('.cm-md-' + style)).toContainText(text)
  }
  await createNamed(page, 'canvas', 'Board')
  await addCard(page, 'Formatting')
  const preview = page.locator('.notes-canvas-summary')
  await expect(preview.locator('[contenteditable], textarea')).toHaveCount(0)
  for (const [selector, text] of [
    ['.notes-canvas-preview-heading', 'Chapter'], ['strong', 'Bold'], ['em', 'Italic'],
    ['del', 'Removed'], ['.notes-canvas-preview-link', 'Go back'], ['.notes-canvas-preview-code', '**literal**'],
  ]) {
    await expect(preview.locator(selector)).toHaveText(text)
  }
  await page.locator('.notes-canvas-node').dblclick()
  await expect(page.locator('.notes-title-input')).toHaveValue('Formatting')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('qwq.notes.v1')))
  expect(saved.find(note => note.title === 'Formatting').text).toBe(markdown)
})

test('leaving Notes immediately flushes Canvas edits and restores the active tab', async ({ page }) => {
  await createNamed(page, 'canvas', 'Ideas')
  await page.locator('.notes-canvas-add > button').click()
  await page.locator('.notes-canvas-menu [role=menuitem]').first().click()
  const card = page.locator('.notes-canvas-node textarea')
  await card.fill('Latest edit')
  await page.locator('#buttonsettings').click()
  await expect(page.locator('.settings-page')).toBeVisible()
  await page.locator('#buttonnote').click()
  await expect(card).toHaveValue('Latest edit')
  await reopen(page)
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Ideas')
  await expect(card).toHaveValue('Latest edit')
})

test('wiki links navigate to a note and create one graph edge even when repeated', async ({ page }) => {
  await newNote(page, 'Destination', 'Linked content')
  await newNote(page, 'Origin', '[[Destination]] and [[Destination|alias]]\nEnd')
  await page.locator('.cm-content').press('Control+End')
  await page.locator('.cm-md-wikilink').filter({ hasText: 'alias' }).click()
  await expect(page.locator('.notes-title-input')).toHaveValue('Destination')
  await toolbar(page, 'Open graph view').click()
  const origin = page.locator('.notes-graph-node[aria-label="Origin"]')
  const destination = page.locator('.notes-graph-node[aria-label="Destination"]')
  await page.keyboard.press('Tab')
  await origin.focus()
  await expect(origin).toHaveAttribute('data-active', 'true')
  await expect(destination).toHaveAttribute('data-related', 'true')
  await expect(page.locator('.notes-graph-edges line[data-related]')).toHaveCount(1)
  await destination.press('Enter')
  await expect(page.locator('.cm-content')).toContainText('Linked content')
})

test('language graphs isolate phrases and restore all topics when a filter is cleared', async ({ page }) => {
  const graph = page.locator('.notes-graph-view')
  const english = graph.locator('[aria-label^="I went for a walk"]')
  const japanese = graph.locator('[aria-label^="雨が降っていた"]')
  for (const [direction, included, excluded] of [['EN → RU', english, japanese], ['JA → RU', japanese, english]]) {
    await folder(page, direction).click()
    await toolbar(page, 'Open graph view').click()
    await expect(included).toHaveCount(1)
    await expect(excluded).toHaveCount(0)
    const topics = graph.locator('[data-kind="topic"]')
    const count = await topics.count()
    expect(count).toBeGreaterThan(1)
    await graph.locator('[data-node-id="topic:structure"]').press('Enter')
    await expect(topics).toHaveCount(1)
    await expect(included).toHaveCount(1)
    await graph.locator('.notes-graph-clear-topic').click()
    await expect(topics).toHaveCount(count)
    await expect(graph.locator('[data-dimmed]')).toHaveCount(0)
  }
})

test('a failed delete keeps the note, tab and Canvas edge, retry removes only that note', async ({ page }) => {
  await newNote(page, 'Keep')
  await newNote(page, 'Remove', 'My draft')
  await createNamed(page, 'canvas', 'Board')
  await addCard(page, 'Keep')
  await addCard(page, 'Remove')
  await page.locator('.notes-canvas-toolbar button[aria-pressed]').click()
  for (const name of ['Keep', 'Remove']) await page.getByRole('article', { name, exact: true }).click()
  const edge = page.locator('.notes-canvas-edge')
  await expect(edge).toHaveCount(1)
  await reopen(page)
  await expect(edge).toHaveCount(1)
  const snapshot = () => page.evaluate(() =>
    ['qwq.notes.v1', 'qwq.notes.explorer.v1', 'qwq.notes.canvases.v1'].map(key => localStorage.getItem(key)))
  const before = await snapshot()
  const confirm = await requestDelete(page, file(page, 'Remove'))
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'qwq.notes.canvases.v1') {
        Storage.prototype.setItem = original
        throw new DOMException('Full', 'QuotaExceededError')
      }
      return original.call(this, key, value)
    }
  })
  await confirm.click()
  await expect(page.locator('.notes-import-dialog [role=alert]')).toBeVisible()
  expect(await snapshot()).toEqual(before)
  await expect(page.getByRole('tab', { name: 'Remove', exact: true })).toBeAttached()
  await expect(edge).toHaveCount(1)
  await confirm.click()
  await expect(confirm).toHaveCount(0)
  await reopen(page)
  await expect(file(page, 'Remove')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Remove', exact: true })).toHaveCount(0)
  await expect(page.locator('.notes-canvas-node')).toHaveCount(1)
  await expect(page.getByRole('article', { name: 'Keep', exact: true })).toBeVisible()
  await expect(edge).toHaveCount(0)
})

test('Ctrl and Shift selection, cancellation and confirmed bulk deletion preserve unselected files', async ({ page }) => {
  for (const name of ['First', 'Second', 'Third', 'Fourth']) await newNote(page, name)
  await file(page, 'First').click()
  await file(page, 'Third').click({ modifiers: ['Control'] })
  const selected = page.locator('.notes-file-open[aria-pressed=true]')
  await expect(selected).toHaveCount(2)
  const confirm = await requestDelete(page, file(page, 'Third'))
  await expect(confirm).toBeDisabled()
  await page.locator('.notes-delete-cancel').click()
  await expect(file(page, 'First')).toBeVisible()
  await file(page, 'First').click()
  await file(page, 'Third').click({ modifiers: ['Shift'] })
  await expect(selected).toHaveCount(3)
  await requestDelete(page, file(page, 'Second'))
  await expect(confirm).toBeDisabled()
  await confirm.click()
  await expect(confirm).toHaveCount(0)
  await reopen(page)
  for (const name of ['First', 'Second', 'Third']) await expect(file(page, name)).toHaveCount(0)
  await expect(file(page, 'Fourth')).toBeVisible()
})

test('deleting a parent folder removes nested files and Canvas but leaves root notes intact', async ({ page }) => {
  await newNote(page, 'Outside')
  await createNamed(page, 'folder', 'Parent folder')
  await createNamed(page, 'folder', 'Child folder')
  await newNote(page, 'Inside')
  await createNamed(page, 'canvas', 'Inner board')
  await reopen(page)
  const parent = folder(page, 'Parent folder')
  const tree = page.locator('.notes-tree-folder').filter({ has: parent })
  await expect(tree.locator('.notes-folder-name')).toHaveCount(2)
  await expect(tree.locator('.notes-file-open')).toHaveCount(2)
  const confirm = await requestDelete(page, parent)
  await expect(confirm).toBeDisabled()
  await confirm.click()
  await expect(parent).toHaveCount(0)
  await reopen(page)
  await expect(folder(page, 'Child folder')).toHaveCount(0)
  await expect(file(page, 'Inside')).toHaveCount(0)
  await expect(file(page, 'Inner board')).toHaveCount(0)
  await expect(file(page, 'Outside')).toBeVisible()
})
