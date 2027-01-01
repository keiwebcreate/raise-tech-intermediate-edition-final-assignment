import { expect, test } from '@playwright/test'
import {
  openAccountDeletion,
  openWithdrawConfirm,
  withdrawConfirmation,
} from '../../fixtures/account-deletion.ts'
import { createDialog } from '../../fixtures/groups.ts'
import { eventDialog } from '../../fixtures/events.ts'
import { composeDialog, newText, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'
import { canPlayVideo, VIDEO_SKIP_REASON } from '../../fixtures/videos.ts'
import {
  openCreateGroup,
  openDroppedEventCopy,
  openLikedUsers,
  openRepostedUsers,
  openVideoComposer,
  TARGET_PAGES,
} from './pages.ts'

// 横幅 320px でも横にはみ出さない（要件 N-01）
test.describe('横幅 320px（N-01）', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  for (const target of TARGET_PAGES) {
    test(`${target.name}の画面が横にはみ出さない`, async ({ page }) => {
      test.skip(target.video === true && !(await canPlayVideo(page)), VIDEO_SKIP_REASON)
      await target.open(page)

      // ページ全体の幅（scrollWidth）が、見えている幅（clientWidth）より広ければ、横にスクロールできてしまう
      const widths = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }))
      expect(widths.scroll, `${target.name}：ページの幅 ${widths.scroll}px`).toBeLessThanOrEqual(
        widths.client,
      )
    })
  }

  // モーダルの中のはみ出しも、ページの幅には表れない
  test('動画の送信に失敗した投稿モーダルの中が横にはみ出さない', async ({ page }) => {
    test.skip(!(await canPlayVideo(page)), VIDEO_SKIP_REASON)
    await openVideoComposer(page, true)
    const widths = await composeDialog(page)
      .locator('.v-card-text')
      .evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }))
    expect(widths.scroll, `中身の幅 ${widths.scroll}px`).toBeLessThanOrEqual(widths.client)
  })

  test('複製で開いた入力の中が横にはみ出さない', async ({ page }) => {
    await openDroppedEventCopy(page)
    const widths = await eventDialog(page)
      .locator('.v-card-text')
      .evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }))
    expect(widths.scroll, `中身の幅 ${widths.scroll}px`).toBeLessThanOrEqual(widths.client)
  })

  test('リポストしたユーザーの一覧の中が横にはみ出さない', async ({ page }) => {
    await openRepostedUsers(page)
    const widths = await page
      .getByRole('dialog', { name: 'リポストしたユーザー', exact: true })
      .locator('.v-card-text')
      .evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }))
    expect(widths.scroll, `中身の幅 ${widths.scroll}px`).toBeLessThanOrEqual(widths.client)
  })

  test('いいねしたユーザーの一覧の中が横にはみ出さない', async ({ page }) => {
    await openLikedUsers(page)

    const widths = await page
      .getByRole('dialog', { name: 'いいねしたユーザー' })
      .locator('.v-card-text')
      .evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }))
    expect(widths.scroll, `中身の幅 ${widths.scroll}px`).toBeLessThanOrEqual(widths.client)
  })

  test('グループを作るモーダルの中が横にはみ出さない', async ({ page }) => {
    await openCreateGroup(page)

    const widths = await createDialog(page)
      .locator('.v-card-text')
      .evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }))
    expect(widths.scroll, `中身の幅 ${widths.scroll}px`).toBeLessThanOrEqual(widths.client)
  })

  test('退会の確認の中が横にはみ出さない', async ({ page }) => {
    await signUp(page)
    await openAccountDeletion(page)
    await openWithdrawConfirm(page)

    // ボタンの並びも含めて、カード全体を見る。scrollWidth と offsetWidth は、出るときの拡大の動きに左右されない
    const card = withdrawConfirmation(page).locator('.v-card')
    for (const part of [card, card.locator('.v-card-text'), card.locator('.v-card-actions')]) {
      const widths = await part.evaluate((element) => ({
        scroll: element.scrollWidth,
        client: element.clientWidth,
      }))
      expect(widths.scroll, `中身の幅 ${widths.scroll}px`).toBeLessThanOrEqual(widths.client)
    }
    const widths = await card.evaluate((element) => ({
      card: (element as HTMLElement).offsetWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.card, `確認の幅 ${widths.card}px`).toBeLessThanOrEqual(widths.client)
  })
  // 画面の下のお知らせは固定の位置に出るので、はみ出してもページの幅には表れない
  test('画面の下のお知らせが横にはみ出さない', async ({ page }) => {
    await signUp(page)
    await writePost(page, newText())
    await expect(page.getByText('投稿しました')).toBeVisible()

    // offsetWidth は、出るときの拡大の動きに左右されない
    const widths = await page.locator('.v-snackbar__wrapper').evaluate((element) => ({
      snackbar: (element as HTMLElement).offsetWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.snackbar, `お知らせの幅 ${widths.snackbar}px`).toBeLessThan(widths.client)
  })
})

for (const width of [320, 360, 390]) {
  test(`幅 ${width}px で画像・動画・本のボタンが同じ高さの1段に並ぶ`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    test.skip(!(await canPlayVideo(page)), VIDEO_SKIP_REASON)
    await openVideoComposer(page, true)
    const dialog = composeDialog(page)
    const buttons = []
    for (const name of ['画像', '動画', '本を付ける', '投稿する']) {
      const button = dialog.getByRole('button', { name, exact: true })
      await expect(button).toBeVisible()
      buttons.push((await button.elementHandle())!)
    }
    // visible だけでは拡大中も通る。CSS transition と Web Animations の両方を待つ。
    await expect
      .poll(() =>
        dialog.evaluate(
          (element) =>
            element
              .getAnimations({ subtree: true })
              .filter((animation) => animation.pending || animation.playState === 'running').length,
        ),
      )
      .toBe(0)
    // 同期処理で一括取得し、別フレームの座標を比べない。計測時にも終了を確認する。
    const measured = await dialog.evaluate((element, buttons) => {
      const content = element.querySelector('.v-overlay__content')!
      return {
        activeAnimations: element
          .getAnimations({ subtree: true })
          .filter((animation) => animation.pending || animation.playState === 'running').length,
        transform: getComputedStyle(content).transform,
        boxes: buttons.map((button) => {
          const { x, y, width, height } = button.getBoundingClientRect()
          return { x, y, width, height }
        }),
      }
    }, buttons)
    expect(measured.activeAnimations).toBe(0)
    expect(measured.transform).toBe('none')
    const boxes = measured.boxes
    // 「投稿する」まで同じ段で、ボタン同士も重ならない。
    const first = boxes[0]!
    for (const box of boxes) {
      expect(Math.abs(box.y - first.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(box.height - first.height)).toBeLessThanOrEqual(1)
    }
    for (let index = 1; index < boxes.length; index += 1) {
      expect(boxes[index]!.x).toBeGreaterThanOrEqual(boxes[index - 1]!.x + boxes[index - 1]!.width)
    }
  })
}
