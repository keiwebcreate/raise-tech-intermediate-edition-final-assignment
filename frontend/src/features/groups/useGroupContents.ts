import { computed, reactive, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useFollowStore } from '@/features/follows/followStore'
import { usePostLikeStore } from '@/features/likes/postLikeStore'
import { onPostEvent } from '@/features/posts/postEvents'
import { fetchGroupEvents, fetchGroupPosts, type Post } from '@/features/posts/postsApi'
import { toApiError } from '@/shared/api/errors'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { useCursorList, type CursorPage } from '@/shared/useCursorList'
import { fetchGroup, fetchGroupMembers, type Group, type GroupMember } from './groupsApi'
import { canSeeMembers, isMember } from './groupStatus'
import { useRouteGroup } from './useRouteGroup'

export type GroupTab = 'posts' | 'events' | 'members'

// グループのページの中身：URL の id のグループと、「投稿」「イベント」「メンバー」の3つの一覧。
// 中身はメンバーだけに見せることがあるので、見られなくなったら画面に残さず、古い返事も使わない。
// clear は、グループが替わるときに、画面の側の印を片づける
export function useGroupContents(clear: () => void) {
  const route = useRoute()
  const router = useRouter()
  const follows = useFollowStore()
  const likes = usePostLikeStore()
  const pageTitle = usePageTitleStore()

  // タブは URL の tab。ない・知らない値は「投稿」
  const tab = computed<GroupTab>(() => {
    const { tab: value } = route.query
    return value === 'events' || value === 'members' ? value : 'posts'
  })

  // 投稿の一覧を読み、いいねの状態を覚える
  async function learnedPosts(read: () => Promise<CursorPage<Post>>) {
    const mark = likes.mark()
    const page = await read()
    likes.learn(page.items, mark)
    return page
  }

  const posts = reactive(
    useCursorList<Post>((cursor) =>
      readList('posts', (id) => learnedPosts(() => fetchGroupPosts(id, cursor))),
    ),
  )
  // 読んでいる間にイベントが終わると並びが動くので、続きの重なりは投稿の id で除く
  const events = reactive(
    useCursorList<Post>(
      (cursor) => readList('events', (id) => learnedPosts(() => fetchGroupEvents(id, cursor))),
      (post) => post.id,
    ),
  )
  const members = reactive(
    useCursorList<GroupMember>((cursor) =>
      readList('members', async (id) => {
        const mark = follows.mark()
        const page = await fetchGroupMembers(id, cursor)
        follows.learn(
          page.items.map((item) => item.user),
          mark,
        )
        return page
      }),
    ),
  )
  const lists = { posts, events, members }
  const resetCounts = { posts: 0, events: 0, members: 0 } // 空にした回数

  function reset(name: GroupTab) {
    resetCounts[name] += 1
    lists[name].reset()
  }

  function resetAll() {
    reset('posts')
    reset('events')
    reset('members')
  }

  // 見られるか分からなくなった：名前や本文は残さず、断られた一覧と今のタブを「失敗」にする
  function forget(refused: Iterable<GroupTab> = []) {
    resetAll()
    for (const name of [...refused, tab.value]) lists[name].status = 'failed'
  }

  // 読み直しは、あとから始めたものを正とする（古い返事で、消した中身を戻さない）
  let started = 0 // グループを読んだ順の番号
  let applied = 0 // 画面に入っているグループの番号

  function accept(number: number, latest: Group) {
    applied = number
    group.value = latest
  }

  // 参加・退会などの返事や、たった今読んだグループを、画面に入れる
  function renew(latest: Group) {
    accept(++started, latest)
  }

  // 立場が変わったとき：見られるなら「メンバー」を読み直し（投稿とイベントは残す）、
  // 見られないなら3つとも空にする
  function settle(latest: Group) {
    if (!canSeeMembers(latest)) return resetAll()
    reset('members')
    loadTab()
  }

  function change(latest: Group) {
    renew(latest)
    settle(latest)
  }

  // 「メンバーだけ」と断られた（外された・承認制に変わった）一覧があるときの読み直し。
  // 重なっても1回だけ読み、断られた一覧をまとめて扱う。自動ではくり返さない
  let checking: {
    at: ReturnType<typeof visit>
    number: number
    refused: Set<GroupTab>
    done: Promise<void>
  } | null = null

  function recheck(name: GroupTab) {
    if (checking?.at === visit() && checking.number > applied) {
      checking.refused.add(name)
      return checking.done
    }
    const at = visit()
    const number = ++started
    const refused = new Set([name])
    const stale = () => at !== visit() || number < applied
    const done = fetchGroup(at.id).then(
      (latest) => {
        if (stale()) return
        accept(number, latest)
        // まだ見られるなら、断られた一覧が「失敗」になるだけ
        if (!canSeeMembers(latest)) resetAll()
      },
      (failure) => {
        if (stale()) return
        if (toApiError(failure).code === 'GROUP_NOT_FOUND') showNotFound()
        else forget(refused)
      },
    )
    checking = { at, number, refused, done }
    return done.finally(() => {
      if (checking?.done === done) checking = null
    })
  }

  async function readList<T>(name: GroupTab, read: (id: number) => Promise<CursorPage<T>>) {
    const at = visit()
    const count = resetCounts[name]
    try {
      return await read(at.id)
    } catch (failure) {
      // ほかのグループへ移ったあとや、もう空にした一覧の返事では、確かめない
      const current = at === visit() && count === resetCounts[name]
      const { code } = toApiError(failure)
      if (current && code === 'GROUP_MEMBERS_ONLY') await recheck(name)
      // 読んでいる間に消えた（はじめの読み込みでも続きでも）。前の名前を残さない
      else if (current && code === 'GROUP_NOT_FOUND') showNotFound()
      throw failure
    }
  }

  // 投稿が「このグループには投稿できません」と断られた。書きかけを消さないように、
  // 読めないときは何も変えない
  async function recheckAfterRefusal() {
    const at = visit()
    const number = ++started
    let latest: Group
    try {
      latest = await fetchGroup(at.id)
    } catch {
      return
    }
    if (at !== visit() || number < applied) return
    accept(number, latest)
    if (!isMember(latest)) settle(latest)
  }

  const { group, state, visit, reload, showNotFound } = useRouteGroup({
    routeName: 'group',
    clear() {
      resetAll()
      clear()
    },
    loaded(found) {
      pageTitle.set(`/groups/${found.id}`, found.name)
      loadTab()
    },
  })

  // 今のタブを、はじめて開いたときに読む。ほかの画面へ移る途中や、前のグループのままの間は読まない
  function loadTab() {
    const found = group.value
    if (route.name !== 'group' || found?.id !== Number(route.params.id)) return
    const list = lists[tab.value]
    if (canSeeMembers(found) && list.status === 'idle') void list.load()
  }

  watch(tab, loadTab)

  function setTab(value: unknown) {
    void router.replace({
      path: route.path,
      query: value === 'posts' ? {} : { tab: value as string },
    })
  }

  const without = (list: Post[], id: number) => list.filter((item) => item.id !== id)
  const replaced = (list: Post[], post: Post) =>
    list.map((item) => (item.id === post.id ? post : item))

  onPostEvent((event) => {
    if (event.type === 'deleted') {
      posts.items = without(posts.items, event.id)
      events.items = without(events.items, event.id)
    } else if (event.type === 'updated') {
      posts.items = replaced(posts.items, event.post)
      events.items = replaced(events.items, event.post)
    } else if (group.value && event.post.group?.id === group.value.id) {
      // まだ開いていないタブは、開いたときに読む。読み込み中・失敗のときは読み直す
      if (posts.status === 'ready') {
        posts.items = [event.post, ...without(posts.items, event.post.id)]
      } else if (posts.status !== 'idle') void posts.load()
      // イベントは日時の順なので、足す場所はサーバーに任せて読み直す
      if (event.post.event && events.status !== 'idle') void events.load()
    }
  })

  return {
    group,
    state,
    visit,
    reload,
    showNotFound,
    tab,
    setTab,
    posts,
    events,
    members,
    renew,
    change,
    forget,
    recheckAfterRefusal,
  }
}
