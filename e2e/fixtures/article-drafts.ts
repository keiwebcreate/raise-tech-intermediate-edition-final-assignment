import { expect, type Page } from '@playwright/test'
import { createDraft } from './articles.ts'
import { signUpAnother } from './follows.ts'
import { createGroup, leave, longGroupName, pressGroupAction, requestRows } from './groups.ts'
import { newText } from './posts.ts'
import { signUp } from './user.ts'

// 承認制の会へ参加した本人が下書きを保存して退会する。API は準備だけに使う。
export async function draftThenLeave(page: Page) {
  const member = await signUp(page)
  const owner = await signUpAnother(page)
  const name = longGroupName()
  try {
    const group = await createGroup(owner.page, { name, policy: 'approval' })
    await page.goto(group.path)
    await pressGroupAction(page, '参加を申請する')
    await owner.page.goto(`${group.path}/settings?tab=requests`)
    await expect(requestRows(owner.page)).toHaveCount(1)
    await owner.page
      .getByRole('button', { name: `承認する（@${member.username}）`, exact: true })
      .click()
    await expect(requestRows(owner.page)).toHaveCount(0)
    await page.reload()
    const title = newText('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(2))
    const draft = await createDraft(page, {
      title,
      blocks: [{ type: 'paragraph', text: newText('会の中だけの下書き') }],
      groupId: group.id,
    })
    expect(draft.group?.id).toBe(group.id)
    await leave(page, name)
    await page.goto(`/articles/drafts/${draft.id}/edit`)
    await expect(page.locator('[data-test="place-dropped"]')).toBeVisible()
    return { ...draft, name }
  } finally {
    await owner.page.context().close()
  }
}
