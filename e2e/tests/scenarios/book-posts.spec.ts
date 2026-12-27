import { expect, test } from '@playwright/test'

import { addManualBook, candidate, mockSearch, newTitle, saveRecord } from '../../fixtures/books.ts'
import {
  attachedBook,
  bookPicker,
  composeDialog,
  newText,
  openCompose,
  openMenu,
  postCard,
  writePost,
} from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

// 投稿に本を付ける（P-05・BK-05・BK-07・BK-08。docs/features/post.md・book.md）

test('本を手で入れて投稿し、本のページの「投稿」に出る。本を外すと一覧から消える', async ({
  page,
}) => {
  await signUp(page)
  const title = newTitle()
  const text = newText()

  await openCompose(page)
  const dialog = composeDialog(page)
  await dialog.getByRole('button', { name: '本を付ける' }).click()
  const picker = bookPicker(page)

  // Esc は、上の「本を選ぶ」だけを閉じる
  await expect(picker).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await expect(dialog).toBeVisible()

  await dialog.getByRole('button', { name: '本を付ける' }).click()
  await picker.getByRole('button', { name: '見つからないときは手で入れる' }).click()
  await picker.getByLabel('題名', { exact: true }).fill(title)
  await picker.getByRole('button', { name: '入れる', exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(attachedBook(page)).toContainText(title)

  await dialog.getByRole('textbox', { name: '本文' }).fill(text)
  await dialog.getByRole('button', { name: '投稿する' }).click()
  await expect(dialog).toBeHidden()

  await postCard(page, text).getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.getByRole('tab', { name: '投稿', exact: true }).click()
  await expect(page).toHaveURL(/\/books\/\d+\?tab=posts$/)
  await expect(postCard(page, text)).toBeVisible()

  await openMenu(page, text, '編集')
  await composeDialog(page).getByRole('button', { name: '本を外す' }).click()
  await composeDialog(page).getByRole('button', { name: '保存する' }).click()

  await expect(page.getByText('投稿を更新しました')).toBeVisible()
  await expect(postCard(page, text)).toHaveCount(0)
  await expect(page.getByText('まだ投稿はありません')).toBeVisible()
})

test('検索の結果から本を選んで付け、編集で後から付けることもできる', async ({ page }) => {
  await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読みたい' })
  await page.unrouteAll()
  await mockSearch(page, [candidate({ title: book.title, bookId: book.id })])
  await page.goto('/')
  const text = newText()
  await writePost(page, text)

  await openMenu(page, text, '編集')
  await composeDialog(page).getByRole('button', { name: '本を付ける' }).click()
  const picker = bookPicker(page)
  await picker.getByLabel('題名か ISBN で探す').fill('薔薇')
  await picker.getByRole('button', { name: '検索', exact: true }).click()
  await picker.getByRole('button', { name: `選ぶ（${book.title}）` }).click()
  await expect(picker).toBeHidden()
  await composeDialog(page).getByRole('button', { name: '保存する' }).click()

  await expect(postCard(page, text).getByRole('link', { name: book.title })).toBeVisible()
  await expect(postCard(page, text)).toContainText('編集済み')
})

test('読了にして「投稿する」を押すと、本と感想が入った形で投稿できる', async ({ page }) => {
  await signUp(page)
  const book = await addManualBook(page)
  const review = newText('読み終えた感想')
  await saveRecord(page, { status: '読了', review, suggestion: '投稿する' })

  const dialog = composeDialog(page)
  await expect(attachedBook(page)).toContainText(book.title)
  await expect(dialog.getByRole('textbox', { name: '本文' })).toHaveValue(review)
  await dialog.getByRole('button', { name: '投稿する' }).click()
  await expect(dialog).toBeHidden()

  await page.goto(`/books/${book.id}?tab=posts`)
  await expect(postCard(page, review)).toBeVisible()
})

test('「自分だけ」の感想は、投稿の本文に入らない', async ({ page }) => {
  await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, {
    status: '読了',
    review: 'ないしょの感想',
    onlyMe: true,
    suggestion: '投稿する',
  })

  const dialog = composeDialog(page)
  await expect(attachedBook(page)).toContainText(book.title)
  await expect(dialog.getByRole('textbox', { name: '本文' })).toHaveValue('')
  await expect(dialog.getByText('投稿はほかの人にも見えます')).toBeVisible()
})
