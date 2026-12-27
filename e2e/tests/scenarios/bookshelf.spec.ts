import { expect, test } from '@playwright/test'

import {
  addManualBook,
  attachCover,
  candidate,
  mockSearch,
  mockSearchUnavailable,
  saveRecord,
  shelfDialog,
} from '../../fixtures/books.ts'
import { openFromMenu } from '../../fixtures/profile.ts'
import { logout, signUp } from '../../fixtures/user.ts'

// 本・本棚（BK-01〜BK-04・BK-06〜BK-08。docs/features/book.md）

test('手で入れて読書中にし、読了・星・感想にすると、プロフィールと本のページに出る', async ({
  page,
}) => {
  const user = await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読書中' })
  await expect(page.getByText('本棚に保存しました')).toBeVisible()

  // メニューの「プロフィール」から開いて、「本棚」タブへ
  await openFromMenu(page, 'プロフィール')
  await expect(page).toHaveURL(`/users/${user.username}`)
  await page.getByRole('tab', { name: '本棚' }).click()

  await page.getByRole('button', { name: book.title }).click()
  await saveRecord(page, { status: '読了', stars: 4, review: '後半の展開に驚いた。' })

  const entry = page.getByRole('listitem').filter({ hasText: book.title })
  await expect(entry.getByText('読了', { exact: true })).toBeVisible()
  await expect(entry.getByRole('img', { name: '星4つ' })).toBeVisible()
  await expect(entry.getByText('後半の展開に驚いた。')).toBeVisible()
  await expect(page.getByRole('button', { name: '読了 1冊' })).toBeVisible()

  await page.goto(`/books/${book.id}`)
  await expect(page.getByRole('heading', { name: book.title })).toBeVisible()
  await expect(page.getByText('★4.0（1人）')).toBeVisible()
  await expect(page.getByText('読了 1人・読書中 0人・読みたい 0人')).toBeVisible()
  await expect(page.getByText('後半の展開に驚いた。')).toBeVisible()
  await expect(page.getByRole('button', { name: '本棚の記録：読了' })).toBeVisible()
})

test('「自分だけ」の記録は、ほかの人のプロフィールと本のページに出ない', async ({ page }) => {
  const owner = await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, {
    status: '読了',
    stars: 5,
    review: 'ないしょの感想',
    onlyMe: true,
  })
  await page.goto(`/users/${owner.username}?tab=bookshelf`)
  await expect(page.getByText('ないしょの感想')).toBeVisible()
  await expect(page.getByRole('img', { name: '自分だけ' })).toBeVisible()
  await logout(page) // 自分のプロフィールからは、スマホでもメニューを開ける
  await signUp(page)

  await page.goto(`/users/${owner.username}?tab=bookshelf`)
  await expect(page.getByText('まだ本棚に本がありません')).toBeVisible()
  await expect(page.getByRole('button', { name: '読了 0冊' })).toBeVisible()
  await expect(page.getByText(book.title)).toHaveCount(0)

  await page.goto(`/books/${book.id}`)
  await expect(page.getByRole('heading', { name: book.title })).toBeVisible()
  await expect(page.getByText('まだ評価はありません')).toBeVisible()
  await expect(page.getByText('まだ感想はありません')).toBeVisible()
  await expect(page.getByText('読了 0人・読書中 0人・読みたい 0人')).toBeVisible()
  await expect(page.getByText('ないしょの感想')).toHaveCount(0)
})

test('表紙を付けると本棚に画像が出て、外すと色カードに戻る（本のページには出さない）', async ({
  page,
}) => {
  const user = await signUp(page)
  const book = await addManualBook(page)
  await attachCover(page)
  await saveRecord(page, { status: '読書中' })

  await page.goto(`/users/${user.username}?tab=bookshelf`)
  const entry = page.getByRole('listitem').filter({ hasText: book.title })
  const image = entry.locator('img')
  await expect(image).toBeVisible()
  // 置き場（S3）から実際に読めたかは、画像の幅で確かめる
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0)

  await page.goto(`/books/${book.id}`)
  await expect(page.getByRole('heading', { name: book.title })).toBeVisible()
  await expect(page.getByRole('main').locator('img')).toHaveCount(0)

  await page.goto(`/users/${user.username}?tab=bookshelf`)
  await entry.getByRole('button', { name: book.title }).click()
  await shelfDialog(page).getByRole('button', { name: '表紙を外す' }).click()
  await shelfDialog(page).getByRole('button', { name: '保存する' }).click()
  await expect(shelfDialog(page)).toBeHidden()

  await expect(entry.locator('img')).toHaveCount(0)
  await page.reload()
  await expect(entry).toBeVisible()
  await expect(entry.locator('img')).toHaveCount(0)
})

test('本棚から外すと、本棚から消える（本のページは残る）', async ({ page }) => {
  const user = await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読みたい' })

  await page.goto(`/books/${book.id}`)
  await page.getByRole('button', { name: '本棚の記録：読みたい' }).click()
  await shelfDialog(page).getByRole('button', { name: '本棚から外す' }).click()
  await expect(page.getByText('本棚から外しますか？ 星と感想も消えます')).toBeVisible()
  await page.getByRole('button', { name: '外す', exact: true }).click()

  await expect(page.getByText('本棚から外しました')).toBeVisible()
  await expect(page.getByRole('button', { name: '本棚に入れる' })).toBeVisible()
  await expect(page.getByRole('heading', { name: book.title })).toBeVisible()

  await page.goto(`/users/${user.username}?tab=bookshelf`)
  await expect(page.getByText('まだ本棚に本がありません。')).toBeVisible()
})

test('検索の結果を出し、そこから本棚に入れられる', async ({ page }) => {
  await signUp(page)
  const book = await addManualBook(page)
  await page.unrouteAll()
  await mockSearch(page, [candidate({ title: book.title, bookId: book.id })])

  await page.goto('/search?tab=books')
  await page.getByLabel('題名か ISBN で探す').fill('薔薇')
  await page.getByRole('button', { name: '検索', exact: true }).click()

  await expect(page).toHaveURL('/search?tab=books&q=%E8%96%94%E8%96%87')
  const row = page.getByRole('listitem').filter({ hasText: book.title })
  await expect(row.getByText('徳間書店・2024年')).toBeVisible()
  await expect(page.getByText('出典：国立国会図書館書誌データ')).toBeVisible()

  await row.getByRole('button', { name: /本棚に入れる/ }).click()
  await saveRecord(page, { status: '読書中' })

  await expect(row.getByText('読書中', { exact: true })).toBeVisible()
})

test('本を探せないときは、文言を出し、手で入れられる', async ({ page }) => {
  await signUp(page)
  await mockSearchUnavailable(page)

  await page.goto('/search?tab=books&q=%E8%96%94%E8%96%87')

  await expect(page.getByRole('alert')).toContainText(
    '今は本を探せません。時間をおいて再度お試しください',
  )
  await page.getByRole('button', { name: '見つからないときは手で入れる' }).click()
  await expect(page.getByLabel('題名', { exact: true })).toBeVisible()
})
