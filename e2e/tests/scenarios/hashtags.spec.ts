import { expect, test } from '@playwright/test'

import { candidate, mockSearch } from '../../fixtures/books.ts'
import { composeDialog, newText, openMenu, postCard, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

// ハッシュタグ（HT-01〜HT-03。docs/features/hashtag.md 4章）

test('本文の #言葉 を押して一覧を見て、検索の画面から同じ一覧を開く', async ({ page }) => {
  // DB はほかのテストと共用なので、毎回違うハッシュタグにする（30文字まで）
  const name = `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
  const tag = `#${name}`
  const empty = page.getByText(`${tag} の投稿はまだありません`)
  await signUp(page)
  // 検索の画面は「本」で開くので、本物の NDL を呼ばないようにする
  await mockSearch(page, [candidate()])

  const text = newText('タグの投稿')
  await writePost(page, `${text} ${tag}`)
  await postCard(page, text).getByRole('link', { name: tag }).click()

  await expect(page).toHaveURL(new RegExp(`/hashtags/${name}$`))
  await expect(page.getByRole('heading', { name: tag, exact: true })).toBeVisible()
  await expect(postCard(page, text)).toBeVisible()

  // 編集でハッシュタグを外すと、一覧から消える
  await openMenu(page, text, '編集')
  await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(text)
  await composeDialog(page).getByRole('button', { name: '保存する' }).click()
  await expect(empty).toBeVisible()

  // 一覧を開いたまま付けて投稿すると、一番上に出る（大文字で書いても同じハッシュタグ）
  const second = newText('もう一つの投稿')
  await writePost(page, `${second} #${name.toUpperCase()}`)
  await expect(empty).toBeHidden()

  // 検索の画面で、名前の一部を打つだけで探す
  await page.getByRole('link', { name: '検索' }).click()
  await page.getByRole('tab', { name: 'ハッシュタグ' }).click()
  await page.getByLabel('ハッシュタグの名前で探す').fill(`#${name.slice(3)}`)
  const result = page.getByRole('link', { name: tag, exact: true })
  await expect(result).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/search\\?tab=hashtags&q=${name.slice(3)}$`))

  await result.click()
  await expect(page).toHaveURL(new RegExp(`/hashtags/${name}$`))
  await expect(postCard(page, second)).toBeVisible()

  await page.getByRole('button', { name: '戻る' }).click()
  await expect(page.getByLabel('ハッシュタグの名前で探す')).toHaveValue(name.slice(3))
  await expect(result).toBeVisible()
})
