import { test, type Page } from '@playwright/test'
import {
  articleCard,
  addBlock,
  addImageBlock,
  createArticle,
  createDraft,
  openDrafts,
  saveDraft,
  openArticle,
  openArticleEditor,
  publishArticle,
  uploadArticleImage,
} from '../../fixtures/articles.ts'
import { draftThenLeave } from '../../fixtures/article-drafts.ts'

import {
  deletionSection,
  openAccountDeletion,
  openWithdrawConfirm,
} from '../../fixtures/account-deletion.ts'
import {
  addManualBook,
  attachCover,
  candidate,
  mockSearch,
  newTitle,
  readSuggestion,
  saveRecord,
  shelfDialog,
} from '../../fixtures/books.ts'
import { commentBox, replyInput, writeComment, writeReply } from '../../fixtures/comments.ts'
import { follow, followButton, signUpAnother } from '../../fixtures/follows.ts'
import { like, likeCount, likedUsers } from '../../fixtures/likes.ts'
import {
  originalPost,
  pressRepost,
  repostCount,
  repostedUsers,
  repostRow,
} from '../../fixtures/reposts.ts'
import {
  attachedBook,
  attachImages,
  bookPicker,
  composeDialog,
  imageViewer,
  newText,
  openCompose,
  openPost,
  postCard,
  writePost,
} from '../../fixtures/posts.ts'
import { chooseIcon, LONG_BIO, LONG_NAME, save } from '../../fixtures/profile.ts'
import { newUser, signUp } from '../../fixtures/user.ts'
import { attachVideo, postVideo, videoFixture } from '../../fixtures/videos.ts'
import { writeBookEvent } from '../../fixtures/my-events.ts'
import { COPY_DROPPED_MESSAGE, writeEventThenLeave } from '../../fixtures/event-copy.ts'
import {
  openEmptyNotifications,
  openLongNotifications,
  openMaximumBadge,
} from '../../fixtures/notifications.ts'
import {
  apply,
  eventDialog,
  eventValues,
  fillEvent,
  openEvent,
  openEventEdit,
  openCopy,
  openParticipants,
  participantsDialog,
  writeEvent,
} from '../../fixtures/events.ts'
import {
  choosePostPlace,
  createGroup,
  fillGroup,
  groupAction,
  groupCard,
  longGroupName,
  memberRows,
  newWord,
  pressGroupAction,
  requestRows,
  searchGroups,
  writeGroupPost,
} from '../../fixtures/groups.ts'

// アクセシビリティ・横幅のテストで見る画面。画面を作るたびに、ここに足す
// open：画面を開き、中身が出るまで待つ
// video：手元の動画を読めないブラウザでは飛ばす
export type TargetPage = { name: string; open: (page: Page) => Promise<void>; video?: boolean }

export async function openVideoComposer(page: Page, failed = false) {
  await signUp(page)
  await openCompose(page)
  const dialog = composeDialog(page)
  await dialog.getByRole('textbox', { name: '本文', exact: true }).fill(longText())
  if (failed) {
    await page.route('http://127.0.0.1:9091/**', (route) =>
      route.request().method() === 'PUT' ? route.abort('failed') : route.continue(),
    )
    await dialog.getByLabel('動画を選ぶ', { exact: true }).setInputFiles(videoFixture())
    await dialog.getByRole('alert').filter({ hasText: '動画の送信に失敗しました' }).waitFor()
    await dialog.getByRole('button', { name: 'もう一度送る', exact: true }).waitFor()
  } else {
    await attachVideo(page)
  }
}

// 長い題名と感想と表紙を持つ記録を1つ作り、本の ID と利用者を返す（はみ出しも確かめられるように）
async function withRecord(page: Page) {
  const user = await signUp(page)
  const book = await addManualBook(page, longTitle())
  await attachCover(page)
  await saveRecord(page, {
    status: '読了',
    stars: 4,
    review: '長い感想です。'.repeat(20),
    onlyMe: false,
  })
  return { user, book }
}

// はみ出しを確かめるための、長い題名
const longTitle = () =>
  newTitle('とても長い題名の本ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ')

// 全体のテストで増えた長い表示名・本文と区別できる、毎回違う50文字の題名。
const longEventTitle = () =>
  newText('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(2)).replaceAll(' ', '').slice(-50)

// 長い題名の本を作り、本のページを開く
async function openBookPage(page: Page) {
  await signUp(page)
  const book = await addManualBook(page, longTitle())
  await saveRecord(page, { status: '読みたい' })
  await page.goto(`/books/${book.id}`)
  await page.getByRole('button', { name: 'この本について投稿する' }).waitFor()
  return book
}

// はみ出しを確かめるための、長い英字の本文（毎回違う言葉で探せるようにする）
const longText = () => newText(`長い本文${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(4)}`)

// はみ出しを確かめるための、30文字の英字のハッシュタグ（毎回違うもの）
const longTag = () =>
  `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${'w'.repeat(30)}`.slice(
    0,
    30,
  )

// 長いハッシュタグの付いた投稿を作る
async function writeTaggedPost(page: Page) {
  await signUp(page)
  const name = longTag()
  await writePost(page, `${longText()} #${name}`)
  return name
}

// 画像を4枚付けた投稿を、ホームに出す
async function writeImagePost(page: Page) {
  await signUp(page)
  await openCompose(page)
  const text = longText()
  await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(text)
  await attachImages(page, 4)
  await composeDialog(page).getByRole('button', { name: '投稿する' }).click()
  await postCard(page, text).getByRole('img', { name: '画像4' }).waitFor()
  return text
}

// 長い表示名と160文字の自己紹介、アイコンの画像を持つ人を作る
async function withLongProfile(page: Page) {
  const user = await signUp(page)
  await page.goto('/settings/profile')
  await page.getByRole('textbox', { name: '表示名' }).fill(LONG_NAME)
  await page.getByRole('textbox', { name: '自己紹介' }).fill(LONG_BIO)
  await chooseIcon(page)
  await save(page)
  return user
}

// はみ出しを確かめるための、長い表示名（50文字）の相手を作る。相手は自分をフォローしている
async function withLongNameFollower(page: Page) {
  const me = await signUp(page)
  const other = await signUpAnother(page, {
    ...newUser(),
    displayName: LONG_NAME,
  })
  await follow(other.page, me.username)
  return { me, other }
}

// 長い表示名の相手がいいねした投稿を作り、いいねしたユーザーの一覧を開く
export async function openLikedUsers(page: Page) {
  const { other } = await withLongNameFollower(page)
  const text = longText()
  await page.goto('/')
  await writePost(page, text)
  await other.page.goto('/')
  await like(other.page, text)
  await other.page.context().close()
  await page.reload()
  await likeCount(page, text, 1).click()
  await followButton(page, 'フォローバック', other.user.username).waitFor()
  await likedUsers(page).waitFor()
}

// M-02 に50文字の切れ目のない表示名とフォローボタンを並べる。
export async function openRepostedUsers(page: Page) {
  await signUp(page)
  const text = longText()
  await writePost(page, text)
  const other = await signUpAnother(page, { ...newUser(), displayName: LONG_NAME })
  try {
    await other.page.goto('/')
    await pressRepost(other.page, originalPost(other.page, text))
  } finally {
    await other.page.context().close()
  }
  await page.reload()
  await repostCount(originalPost(page, text)).click()
  await repostedUsers(page).waitFor()
  await followButton(page, 'フォローする', other.user.username).waitFor()
}

async function openLongRepost(page: Page) {
  test.slow()
  await signUp(page)
  const name = longGroupName()
  const group = await createGroup(page, { name })
  const text = longText()
  await writeGroupPost(page, name, text)
  const other = await signUpAnother(page, { ...newUser(), displayName: LONG_NAME })
  try {
    await other.page.goto(group.path)
    await pressRepost(other.page, originalPost(other.page, text))
  } finally {
    await other.page.context().close()
  }
  await page.goto('/')
  await page.getByRole('tab', { name: 'すべて', exact: true }).click()
  await repostRow(page, text).locator('[data-test="reposted-by"]').waitFor()
  await repostRow(page, text).locator('[data-test="post-group"]').waitFor()
}

// はみ出しを確かめるための、500文字の説明（区切りのない英字も入れる）
const longDescription = () =>
  `${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(4)}\n`.padEnd(500, '長い説明です。')

// グループを作るモーダルを、長い名前と説明を入れた形で開く
export async function openCreateGroup(page: Page) {
  await signUp(page)
  await page.goto('/groups')
  await fillGroup(page, {
    name: longGroupName(),
    description: longDescription(),
    policy: 'approval',
  })
}

// 長い表示名の管理者（もう1人）が承認制のグループを作る。返すのはページのパス
async function othersApprovalGroup(page: Page) {
  const owner = await signUpAnother(page, { ...newUser(), displayName: LONG_NAME })
  const group = await createGroup(owner.page, {
    name: longGroupName(),
    description: longDescription(),
    policy: 'approval',
  })
  await owner.page.context().close()
  return group.path
}

// 自分が管理者の承認制のグループに、長い表示名の人が申請した形にする
async function withApplicant(page: Page) {
  await signUp(page, { ...newUser(), displayName: LONG_NAME })
  const { path } = await createGroup(page, {
    name: longGroupName(),
    description: longDescription(),
    policy: 'approval',
  })
  const applicant = await signUpAnother(page, { ...newUser(), displayName: LONG_NAME })
  await applicant.page.goto(path)
  await pressGroupAction(applicant.page, '参加を申請する')
  await applicant.page.context().close()
  return { path, applicant: applicant.user }
}

// 退会の画面に、3つの一覧がすべて出る形を作る（50文字の英字のグループ名・長い題名・申し込み）
async function openFullAccountDeletion(page: Page) {
  const host = await signUpAnother(page)
  try {
    const applied = await writeEvent(host.page, eventValues({ title: longEventTitle() }))
    const path = await openPost(host.page, applied.title)
    await signUp(page, { ...newUser(), displayName: LONG_NAME })
    await page.goto(path)
    await apply(page)
  } finally {
    await host.page.context().close()
  }
  const name = longGroupName().replace(/\d/g, (digit) => String.fromCharCode(65 + Number(digit)))
  await createGroup(page, { name })
  await page.goto('/')
  await writeEvent(page, eventValues({ title: longEventTitle() }))
  await openAccountDeletion(page)
  await deletionSection(page, 'deleted-groups').getByRole('listitem').waitFor()
  await deletionSection(page, 'canceled-events').getByRole('listitem').waitFor()
  await deletionSection(page, 'canceled-applications').getByRole('listitem').waitFor()
}

// 長い題名と、グループを抜けたあとの案内を持つ複製の M-01。
export async function openDroppedEventCopy(page: Page) {
  test.slow()
  const { values } = await writeEventThenLeave(page, eventValues({ title: longEventTitle() }))
  await openCopy(page, values.title)
  await eventDialog(page).getByText(COPY_DROPPED_MESSAGE, { exact: true }).waitFor()
}

// 題名・本文・説明それぞれに、320px で折り返しが必要な切れ目のない英数字を入れる。
async function withLongArticle(page: Page) {
  const user = await signUp(page)
  const imageKey = await uploadArticleImage(page)
  const bodyImageKey = await uploadArticleImage(page)
  const long = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(3).slice(0, 100)
  const title = newText().replaceAll(' ', '') + long.slice(0, 80)
  await createArticle(page, {
    title,
    headerImageKey: imageKey,
    blocks: [
      { type: 'heading', text: long },
      { type: 'paragraph', text: long },
      { type: 'quote', text: long },
      { type: 'list', items: [long] },
      { type: 'image', imageKey: bodyImageKey, caption: long },
    ],
  })
  return { title, user }
}

// 題名・見出し・本文・箇条書き・画像説明の折り返しを、それぞれ確認する。
async function openLongArticleEditor(page: Page) {
  test.slow()
  await signUp(page)
  await openArticleEditor(page)
  const word = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(2)
  await page.getByRole('textbox', { name: '題名', exact: true }).fill(word)
  await page.getByRole('textbox', { name: '段落', exact: true }).fill(word.repeat(3))
  await addBlock(page, 'heading', word)
  await addBlock(page, 'quote', word.repeat(2))
  await addBlock(page, 'list', `${word}\n${word}`)
  await addImageBlock(page, word)
}

export const TARGET_PAGES: TargetPage[] = [
  {
    name: '記事を書く（下書きを保存したあと）',
    open: async (page) => {
      await signUp(page)
      await openArticleEditor(page)
      await page
        .getByRole('textbox', { name: '題名', exact: true })
        .fill('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(2))
      await page.getByRole('textbox', { name: '段落', exact: true }).fill(longText())
      await saveDraft(page)
    },
  },
  {
    name: '記事の下書き一覧',
    open: async (page) => {
      await signUp(page)
      await createDraft(page, {
        title: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(2),
        blocks: [{ type: 'paragraph', text: longText() }],
      })
      await createDraft(page, { title: '', blocks: [] })
      await openDrafts(page)
    },
  },
  {
    name: '記事の下書き一覧（0件）',
    open: async (page) => {
      await signUp(page)
      await openDrafts(page)
    },
  },
  {
    name: '記事を書く（抜けたグループの下書き）',
    open: async (page) => {
      test.slow()
      await draftThenLeave(page)
    },
  },
  {
    name: '記事を書く（5種類のブロック）',
    open: openLongArticleEditor,
  },
  {
    name: '記事を書く（プレビュー）',
    open: async (page) => {
      await openLongArticleEditor(page)
      if (await page.locator('[data-test="editor-menu"]').isVisible()) {
        await page.locator('[data-test="editor-menu"]').click()
      }
      await page.locator('[data-test="toggle-preview"]:visible').click()
      await page.locator('[data-test="article-body"]').waitFor()
    },
  },
  {
    name: '記事の編集',
    open: async (page) => {
      await openLongArticleEditor(page)
      const path = await publishArticle(page)
      await page.getByRole('button', { name: '投稿のメニュー', exact: true }).click()
      await page.locator('[data-test="edit"]').click()
      await page.waitForURL(`/articles/${path.split('/').pop()}/edit`)
      await page.getByRole('textbox', { name: '説明', exact: true }).waitFor()
    },
  },
  {
    name: '記事を書く（誤りが出たところ）',
    open: async (page) => {
      await openLongArticleEditor(page)
      await page.getByRole('textbox', { name: '見出し', exact: true }).fill('A'.repeat(101))
      await page.locator('[data-test="submit-article"]').click()
      await page
        .locator('[data-test="block-editor"]')
        .nth(1)
        .getByText('見出しは100文字以内で入力してください', { exact: true })
        .waitFor()
    },
  },
  {
    name: 'タイムライン（記事のカード）',
    open: async (page) => {
      const { title } = await withLongArticle(page)
      await page.goto('/')
      await articleCard(page, title).locator('[data-test="read-more"]').waitFor()
    },
  },
  {
    name: '投稿の詳細（記事の全文）',
    open: async (page) => {
      const { title } = await withLongArticle(page)
      await page.goto('/')
      await openArticle(page, title)
      await page.getByRole('heading', { level: 1, name: '投稿', exact: true }).waitFor()
      await page.locator('h3[data-test="block-heading"]').waitFor()
      await page.locator('[data-test="block-image"] figcaption').waitFor()
    },
  },
  {
    name: 'プロフィールの「記事」タブ',
    open: async (page) => {
      const { title, user } = await withLongArticle(page)
      await page.goto(`/users/${user.username}?tab=articles`)
      await articleCard(page, title).locator('[data-test="read-more"]').waitFor()
    },
  },
  {
    name: '自分のイベント（開いたイベント・長い題名・複製のボタン）',
    open: async (page) => {
      await signUp(page)
      const values = await writeEvent(page, eventValues({ title: longEventTitle() }))
      await page.goto('/events?tab=hosting')
      await postCard(page, values.title)
        .getByRole('button', { name: `複製（${values.title}）`, exact: true })
        .waitFor()
    },
  },
  {
    name: '複製で開いた入力（グループを抜けたあとの案内・長い題名）',
    open: openDroppedEventCopy,
  },
  {
    name: '退会（0件）',
    open: async (page) => {
      await signUp(page)
      await openAccountDeletion(page)
    },
  },
  {
    name: '退会（50文字の英字のグループ名・長い題名・申し込みあり）',
    open: async (page) => {
      test.slow()
      await openFullAccountDeletion(page)
    },
  },
  {
    name: '退会の確認',
    open: async (page) => {
      await signUp(page)
      await openAccountDeletion(page)
      await openWithdrawConfirm(page)
    },
  },
  { name: 'ホーム（50文字の英字の名前のリポストと長いグループ名）', open: openLongRepost },
  { name: 'リポストしたユーザーの一覧（M-02）', open: openRepostedUsers },
  {
    name: '承認制のグループ（薄いリポストボタン）',
    open: async (page) => {
      await signUp(page)
      const name = longGroupName()
      await createGroup(page, { name, policy: 'approval' })
      const text = longText()
      await writeGroupPost(page, name, text)
      await originalPost(page, text).locator('[data-test="repost"][aria-disabled="true"]').waitFor()
    },
  },
  ...(['requests', 'edit', 'members'] as const).map((tab): TargetPage => ({
    name: `グループの設定（${tab}タブ・長い名前・メンバー2人）`,
    open: async (page) => {
      test.slow()
      const { path, applicant } = await withApplicant(page)
      await page.goto(`${path}/settings?tab=requests`)
      await page.getByRole('button', { name: `承認する（@${applicant.username}）` }).click()
      await requestRows(page).waitFor({ state: 'detached' })
      const waiting = await signUpAnother(page, { ...newUser(), displayName: LONG_NAME })
      try {
        await waiting.page.goto(path)
        await pressGroupAction(waiting.page, '参加を申請する')
      } finally {
        await waiting.page.context().close()
      }
      await page.goto(`${path}/settings?tab=${tab}`)
      const panel = page.locator(`#group-settings-panel-${tab}`)
      await panel.waitFor()
      if (tab === 'requests') await requestRows(page).waitFor()
      if (tab === 'edit') await panel.locator('[data-test="save-group"]').waitFor()
      if (tab === 'members') await panel.locator('[data-test="remove-member"]').waitFor()
    },
  })),
  ...(['posts', 'events', 'members'] as const).map((tab): TargetPage => ({
    name: `グループのページ（管理者・${tab}タブ・50文字の英字名）`,
    open: async (page) => {
      test.slow()
      await signUp(page, { ...newUser(), displayName: LONG_NAME })
      const name = longGroupName().replace(/\d/g, (digit) =>
        String.fromCharCode(65 + Number(digit)),
      )
      const { path } = await createGroup(page, { name, policy: 'approval' })
      await page.goto(`${path}?tab=${tab}`)
      await page.locator(`#group-tab-${tab}[aria-selected="true"]`).waitFor()
      if (tab === 'members') await memberRows(page).waitFor()
      else
        await page
          .getByText(tab === 'posts' ? 'まだ投稿がありません' : 'まだイベントはありません', {
            exact: true,
          })
          .waitFor()
      const composer = page.locator('[data-test="group-composer"]')
      if (await composer.count())
        await composer.getByRole('textbox', { name: '本文', exact: true }).fill(longText())
      else await page.locator('[data-test="compose-fab"]').waitFor()
    },
  })),
  {
    name: '通知（50文字の英字の名前と題名・未読・押せない中止通知）',
    open: async (page) => {
      test.slow()
      await openLongNotifications(page)
    },
  },
  {
    name: '通知（0件）',
    open: openEmptyNotifications,
  },
  {
    name: 'ホーム（通知のベルが99+）',
    open: openMaximumBadge,
  },
  {
    name: '投稿のモーダル（50文字の英字の承認制グループを選択）',
    open: async (page) => {
      await signUp(page)
      const name = longGroupName().replace(/\d/g, (digit) =>
        String.fromCharCode(65 + Number(digit)),
      )
      await createGroup(page, { name, policy: 'approval' })
      await page.goto('/')
      await openCompose(page)
      await choosePostPlace(page, composeDialog(page), name)
      await composeDialog(page).getByRole('textbox', { name: '本文', exact: true }).fill(longText())
      await composeDialog(page)
        .getByText('このグループのメンバーだけが見られます', { exact: true })
        .waitFor()
    },
  },
  {
    name: 'ホームの「グループ」（投稿あり・長いグループ名）',
    open: async (page) => {
      await signUp(page)
      const name = longGroupName().replace(/\d/g, (digit) =>
        String.fromCharCode(65 + Number(digit)),
      )
      await createGroup(page, { name, policy: 'approval' })
      await page.goto('/')
      const text = longText()
      await writeGroupPost(page, name, text)
      await page.locator('#timeline-tab-groups').click()
      await postCard(page, text).locator('[data-test="post-group"]').waitFor()
    },
  },
  {
    name: 'ホームの「グループ」（参加なし）',
    open: async (page) => {
      await signUp(page)
      await page.locator('#timeline-tab-groups').click()
      await page.getByText('まだグループに参加していません', { exact: true }).waitFor()
      await page.locator('[data-test="find-groups"]').waitFor()
    },
  },
  {
    name: '自分のイベント（長い題名と会場・参加予定）',
    open: async (page) => {
      await signUp(page)
      const host = await signUpAnother(page)
      try {
        const values = await writeEvent(
          host.page,
          eventValues({
            title: longEventTitle(),
            locationType: 'venue',
            venue: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(3),
          }),
        )
        const path = await openPost(host.page, values.title)
        await page.goto(path)
        await apply(page)
        await page.goto('/events?tab=upcoming')
        await page.getByRole('link', { name: values.title, exact: true }).waitFor()
        await page.getByRole('button', { name: '参加を取り消す', exact: true }).waitFor()
      } finally {
        await host.page.context().close()
      }
    },
  },
  {
    name: '自分のイベント（0件）',
    open: async (page) => {
      await signUp(page)
      await page.goto('/events?tab=upcoming')
      await page.getByText('参加予定のイベントはありません', { exact: true }).waitFor()
    },
  },
  {
    name: '本のページの「イベント」タブ（長い題名）',
    open: async (page) => {
      await signUp(page)
      await writeBookEvent(
        page,
        eventValues({
          title: longEventTitle(),
        }),
      )
    },
  },
  {
    name: 'イベントの編集のモーダル（長い題名とURL）',
    open: async (page) => {
      await signUp(page)
      const values = await writeEvent(
        page,
        eventValues({
          title: newText('ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
          onlineUrl: `https://meet.example/${'a'.repeat(450)}`,
        }),
      )
      await openEventEdit(page, values.title)
      await eventDialog(page)
        .getByRole('textbox', { name: 'オンラインの URL', exact: true })
        .waitFor()
    },
  },
  {
    name: '参加者の一覧（開催者・長い名前・満席でキャンセル待ちあり）',
    open: async (page) => {
      test.slow()
      await signUp(page, { ...newUser(), displayName: LONG_NAME })
      const values = await writeEvent(page)
      const path = await openPost(page, values.title)
      // 満席を作ってから待ちを1人追加する。全員を長い表示名にする。
      for (let index = 0; index < 3; index += 1) {
        const other = await signUpAnother(page, { ...newUser(), displayName: LONG_NAME })
        try {
          await other.page.goto(path)
          await apply(other.page)
        } finally {
          await other.page.context().close()
        }
      }
      await page.reload()
      await page.locator('[data-test="event-status"]').filter({ hasText: '満席' }).waitFor()
      await openParticipants(page)
      await participantsDialog(page)
        .getByRole('heading', { name: 'キャンセル待ち（1人）', exact: true })
        .waitFor()
    },
  },
  {
    name: 'グループの一覧（参加中・長い名前）',
    open: async (page) => {
      await signUp(page)
      const name = longGroupName()
      await createGroup(page, { name, description: longDescription() })
      await page.goto('/groups')
      await groupCard(page, name).waitFor()
    },
  },
  {
    name: 'グループの「探す」（0件）',
    open: async (page) => {
      await signUp(page)
      const words = newWord()
      await searchGroups(page, words)
      await page.getByText(`「${words}」に一致するグループは見つかりませんでした`).waitFor()
    },
  },
  {
    name: 'グループを作るモーダル',
    open: openCreateGroup,
  },
  {
    name: 'グループのページ（管理者・長い表示名のメンバー）',
    open: async (page) => {
      const { path, applicant } = await withApplicant(page)
      await page.goto(`${path}/settings`)
      await page.getByRole('button', { name: `承認する（@${applicant.username}）` }).click()
      await requestRows(page).waitFor({ state: 'detached' })
      await page.goto(`${path}?tab=members`)
      await followButton(page, 'フォローする', applicant.username).waitFor()
      await groupAction(page).waitFor()
    },
  },
  {
    name: 'グループのページ（承認制でメンバーでない人）',
    open: async (page) => {
      const path = await othersApprovalGroup(page)
      await signUp(page)
      await page.goto(path)
      await page.locator('[data-test="members-locked"]').waitFor()
    },
  },
  {
    name: 'グループの設定（承認待ちあり）',
    open: async (page) => {
      const { path } = await withApplicant(page)
      await page.goto(`${path}/settings`)
      await requestRows(page).waitFor()
    },
  },
  {
    name: 'イベントのモーダル（入力の誤り）',
    open: async (page) => {
      await signUp(page)
      await openEvent(page)
      await fillEvent(page, eventValues({ locationType: 'venue' }))
      await eventDialog(page).getByRole('textbox', { name: '題名', exact: true }).fill('')
      await eventDialog(page).getByRole('textbox', { name: '会場', exact: true }).fill('')
      await eventDialog(page).getByRole('button', { name: '投稿する', exact: true }).click()
      await eventDialog(page).getByText('題名を入力してください', { exact: true }).waitFor()
    },
  },
  {
    name: 'ホーム（イベントあり）',
    open: async (page) => {
      await signUp(page)
      await writeEvent(
        page,
        eventValues({ locationType: 'venue', venue: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(3) }),
      )
    },
  },
  {
    name: 'イベントの詳細（参加中・長い題名とURL）',
    open: async (page) => {
      await signUp(page)
      const host = await signUpAnother(page)
      try {
        const values = await writeEvent(
          host.page,
          eventValues({
            title: newText('ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
            onlineUrl: `https://meet.example/${'a'.repeat(450)}`,
          }),
        )
        const path = await openPost(host.page, values.title)
        await page.goto(path)
        await apply(page)
        await page.locator('[data-test="event-url"]').waitFor()
      } finally {
        await host.page.context().close()
      }
    },
  },
  {
    name: 'ログイン',
    open: async (page) => {
      await page.goto('/login')
      await page.getByRole('heading', { name: 'ログイン' }).waitFor()
    },
  },
  {
    name: '新規登録',
    open: async (page) => {
      await page.goto('/signup')
      await page.getByRole('heading', { name: '新規登録' }).waitFor()
    },
  },
  {
    name: 'ホーム',
    open: async (page) => {
      await signUp(page) // ログインしないと開けないので、新規登録して入る
    },
  },
  {
    name: 'ホーム（投稿あり）',
    open: async (page) => {
      await signUp(page)
      const text = longText()
      await writePost(page, `${text} #読書会 の感想`)
      await like(page, text)
    },
  },
  {
    name: 'タイムライン（動画の投稿）',
    video: true,
    open: async (page) => {
      await openVideoComposer(page)
      const dialog = composeDialog(page)
      const text = await dialog.getByRole('textbox', { name: '本文', exact: true }).inputValue()
      await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
      await postVideo(postCard(page, text)).waitFor()
    },
  },
  {
    name: '投稿のモーダル（動画を付けた形）',
    video: true,
    open: async (page) => {
      await openVideoComposer(page)
    },
  },
  {
    name: '投稿のモーダル（動画の送信に失敗した形）',
    video: true,
    open: async (page) => {
      await openVideoComposer(page, true)
    },
  },
  {
    name: 'ホーム（画像4枚の投稿）',
    open: async (page) => {
      await writeImagePost(page)
    },
  },
  {
    name: '画像の大きな表示',
    open: async (page) => {
      const text = await writeImagePost(page)
      await postCard(page, text).getByRole('button', { name: '画像2' }).click()
      await imageViewer(page).getByRole('button', { name: '次の画像' }).waitFor()
    },
  },
  {
    name: '投稿のモーダル（画像4枚と本を付けた形）',
    open: async (page) => {
      await openBookPage(page)
      await page.getByRole('button', { name: 'この本について投稿する' }).click()
      await attachedBook(page).waitFor()
      await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(longText())
      await attachImages(page, 4)
    },
  },
  {
    name: '投稿の詳細',
    open: async (page) => {
      // 長い英字のコメントと、長い表示名の人のコメント（フォローのボタンが並ぶ）も出す
      const { other } = await withLongNameFollower(page)
      const text = longText()
      await page.goto('/')
      await writePost(page, text)
      const path = await openPost(page, text)
      await like(page, text)
      await writeComment(page, longText())
      await other.page.goto(path)
      const content = longText()
      await writeComment(other.page, content)
      await other.page.context().close()
      await page.reload()
      await commentBox(page, content).getByRole('button', { name: 'いいね', exact: true }).click()
      await commentBox(page, content)
        .getByRole('button', { name: '1人がいいね。いいねしたユーザーを見る' })
        .waitFor()
      await followButton(page, 'フォローバック', other.user.username).waitFor()
    },
  },
  {
    name: '投稿の詳細（返信と入力欄を開いた形）',
    open: async (page) => {
      // 長い表示名の人の返信と、それへの返信（「返信先」が出る）を並べる
      const { other } = await withLongNameFollower(page)
      const text = longText()
      await page.goto('/')
      await writePost(page, text)
      const path = await openPost(page, text)
      const first = longText()
      await writeComment(page, first)
      await other.page.goto(path)
      const second = longText()
      await writeReply(other.page, first, second)
      await other.page.context().close()
      await page.reload()
      await page.getByRole('button', { name: '返信を表示（1件）' }).click()
      await writeReply(page, second, longText())
      await commentBox(page, second).getByRole('button', { name: /^返信/ }).click()
      await replyInput(page).fill(longText())
    },
  },
  {
    name: 'いいねしたユーザーの一覧',
    open: openLikedUsers,
  },
  {
    name: '投稿のモーダル',
    open: async (page) => {
      await signUp(page)
      await openCompose(page)
      await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(longText())
    },
  },
  {
    name: '投稿のモーダル（本を付けた形）',
    open: async (page) => {
      await openBookPage(page)
      await page.getByRole('button', { name: 'この本について投稿する' }).click()
      await attachedBook(page).waitFor()
      await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(longText())
    },
  },
  {
    name: '本を選ぶモーダル',
    open: async (page) => {
      await signUp(page)
      await mockSearch(page, [
        candidate({ title: longTitle(), myStatus: 'reading', bookId: 1 }),
        candidate({ ndlId: 'e2e-2' }),
      ])
      await openCompose(page)
      await composeDialog(page).getByRole('button', { name: '本を付ける' }).click()
      const picker = bookPicker(page)
      await picker.getByLabel('題名か ISBN で探す').fill('薔薇')
      await picker.getByRole('button', { name: '検索', exact: true }).click()
      await picker.getByText('出典：国立国会図書館書誌データ').waitFor()
    },
  },
  {
    name: '本のページの「投稿」タブ',
    open: async (page) => {
      await openBookPage(page)
      await page.getByRole('button', { name: 'この本について投稿する' }).click()
      const text = longText()
      await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(text)
      await composeDialog(page).getByRole('button', { name: '投稿する' }).click()
      await page.getByRole('tab', { name: '投稿', exact: true }).click()
      await postCard(page, text).waitFor()
    },
  },
  {
    name: '読了のおすすめ',
    open: async (page) => {
      await signUp(page)
      await addManualBook(page)
      const dialog = shelfDialog(page)
      await dialog.getByRole('radio', { name: '読了' }).check()
      await dialog.getByRole('button', { name: '保存する' }).click()
      await readSuggestion(page).waitFor()
    },
  },
  {
    name: '見つからない画面',
    open: async (page) => {
      await page.goto('/no-such-page')
      await page.getByRole('link', { name: 'ホームへ戻る' }).waitFor()
    },
  },
  {
    name: '検索（結果あり）',
    open: async (page) => {
      await signUp(page)
      await mockSearch(page, [
        candidate({ myStatus: 'reading', bookId: 1 }),
        candidate({ ndlId: 'e2e-2' }),
      ])
      await page.goto('/search?tab=books&q=%E8%96%94')
      await page.getByText('出典：国立国会図書館書誌データ').waitFor()
    },
  },
  {
    name: '検索（ユーザーの結果）',
    open: async (page) => {
      // 長い表示名の人を探して、フォローのボタンと並べる
      const { other } = await withLongNameFollower(page)
      await other.page.context().close()
      await page.goto(`/search?tab=users&q=${other.user.username}`)
      await followButton(page, 'フォローバック', other.user.username).waitFor()
    },
  },
  {
    name: 'ハッシュタグの投稿一覧',
    open: async (page) => {
      const name = await writeTaggedPost(page)
      await page.goto(`/hashtags/${name}`)
      await page.locator('article').first().waitFor()
    },
  },
  {
    name: '検索（ハッシュタグの結果）',
    open: async (page) => {
      const name = await writeTaggedPost(page)
      await page.goto(`/search?tab=hashtags&q=${name}`)
      await page.getByRole('link', { name: `#${name}`, exact: true }).waitFor()
    },
  },
  {
    name: '検索（手入力を開いた形）',
    open: async (page) => {
      await signUp(page)
      await page.goto('/search?tab=books')
      await page.getByRole('button', { name: '見つからないときは手で入れる' }).click()
      await page.getByLabel('題名', { exact: true }).waitFor()
    },
  },
  {
    name: '本のページ',
    open: async (page) => {
      const { book } = await withRecord(page)
      await page.goto(`/books/${book.id}`)
      await page.getByText('★4.0（1人）').waitFor()
    },
  },
  {
    name: 'プロフィール',
    open: async (page) => {
      const { user, book } = await withRecord(page)
      await page.goto(`/users/${user.username}?tab=bookshelf`)
      await page.getByRole('button', { name: book.title }).waitFor()
    },
  },
  {
    name: 'プロフィールの「投稿」タブ（長い名前と自己紹介・画像あり）',
    open: async (page) => {
      const user = await withLongProfile(page)
      await page.goto('/')
      await writePost(page, longText())
      await page.goto(`/users/${user.username}`)
      await page.locator('article').first().waitFor()
    },
  },
  {
    name: 'プロフィールの編集',
    open: async (page) => {
      await withLongProfile(page)
      await page.goto('/settings/profile')
      await page.getByRole('button', { name: '画像を外す' }).waitFor()
    },
  },
  {
    name: '他の人のプロフィール（フォローされている形）',
    open: async (page) => {
      const { other } = await withLongNameFollower(page)
      await other.page.context().close()
      await page.goto(`/users/${other.user.username}`)
      await followButton(page, 'フォローバック', other.user.username).waitFor()
    },
  },
  {
    name: 'フォロワーの一覧',
    open: async (page) => {
      const { me, other } = await withLongNameFollower(page)
      await other.page.context().close()
      await page.goto(`/users/${me.username}/followers`)
      await followButton(page, 'フォローバック', other.user.username).waitFor()
    },
  },
  {
    name: 'ホームの「フォロー中」（投稿あり）',
    open: async (page) => {
      await signUp(page)
      await writePost(page, longText())
      await page.getByRole('tab', { name: 'フォロー中' }).click()
      await page.locator('article').first().waitFor()
    },
  },
  {
    name: 'ホームの「フォロー中」（空）',
    open: async (page) => {
      await signUp(page)
      await page.getByRole('tab', { name: 'フォロー中' }).click()
      await page.getByText('まだ誰もフォローしていません').waitFor()
    },
  },
  {
    name: '他の人の投稿の詳細',
    open: async (page) => {
      const { other } = await withLongNameFollower(page)
      const text = longText()
      await other.page.goto('/')
      await writePost(other.page, text)
      const path = await openPost(other.page, text)
      await other.page.context().close()
      await page.goto(path)
      await followButton(page, 'フォローバック', other.user.username).waitFor()
    },
  },
  {
    name: '本棚の記録のモーダル',
    open: async (page) => {
      const { book } = await withRecord(page)
      await page.goto(`/books/${book.id}`)
      await page.getByRole('button', { name: '本棚の記録：読了' }).click()
      await page.getByRole('button', { name: '保存する' }).waitFor()
    },
  },
]
