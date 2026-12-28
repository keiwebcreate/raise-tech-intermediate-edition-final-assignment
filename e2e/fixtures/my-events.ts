import { expect, type Page } from '@playwright/test'

import { addManualBook, saveRecord } from './books.ts'
import { eventDialog, eventValues, fillEvent, type EventValues } from './events.ts'
import { postCard } from './posts.ts'

// 本のページから、課題本つきのイベントを1回だけ開く。NDL サーチは使わない。
export async function writeBookEvent(page: Page, values: EventValues = eventValues()) {
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読みたい' })
  await page.goto(`/books/${book.id}`)
  await page.getByRole('button', { name: 'この本について投稿する', exact: true }).click()
  await page.locator('[data-test="kind-event"]').click()
  await expect(eventDialog(page).locator('[data-test="attached-book"]')).toContainText(book.title)
  await fillEvent(page, values)
  const created = page.waitForResponse(
    (response) => response.url().endsWith('/api/posts') && response.request().method() === 'POST',
  )
  await eventDialog(page).getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const saved: { id: number } = await response.json()
  await expect(eventDialog(page)).toBeHidden()
  await page.getByRole('tab', { name: 'イベント', exact: true }).click()
  await expect(postCard(page, values.title)).toBeVisible()
  return { book, values, path: `/posts/${saved.id}` }
}
