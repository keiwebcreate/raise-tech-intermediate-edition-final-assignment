import type { ArticleCard, ArticleDetail } from '@/features/articles/articlesApi'
import type { Book } from '@/features/books/booksApi'
import type { EventDetail, EventInput, EventSummary } from '@/features/events/eventsApi'
import type { GroupOption } from '@/features/groups/groupsApi'
import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// 投稿の API（docs/features/post.md 7.2、形は detailed-design.md 3.3）。
// 返事の項目は、機能ができた分だけ
// 画像・動画。url は期限付き（1時間）
export type Media = { type: 'image' | 'video'; key: string; url: string }

export type Post = {
  id: number
  type: 'normal' | 'event' | 'article'
  content: string | null // 記事だけ null
  author: { id: number; username: string; displayName: string; iconUrl: string | null }
  book: Book | null
  group: GroupOption | null // グループの中の投稿だけ
  event: EventSummary | null // イベントの投稿だけ。オンラインの URL は入らない
  media: Media[]
  article: ArticleCard | null // 記事の投稿だけ
  createdAt: string
  editedAt: string | null
  mine: boolean
  canDelete: boolean
  likeCount: number
  liked: boolean // 見ている自分がいいねしたか
  commentCount: number // 投稿に直接付いたコメントだけ
  repostCount: number
  reposted: boolean // 見ている自分がリポストしたか
  canRepost: boolean // グループの外か、誰でも入れるグループの投稿なら true
}

// 投稿の詳細の形。投稿した人にフォローのボタンを出すので、author に項目が多い。
// event には、参加者のアイコンと（見てよい人には）URL がある。article には全文がある
export type PostDetail = Omit<Post, 'author' | 'event' | 'article'> & {
  author: UserListItem
  event: EventDetail | null
  article: ArticleDetail | null
}

// 画像を送る（post.md 7.1）。返るのは一時置き場のキーと、見本に使う URL
export async function uploadImage(file: File): Promise<{ key: string; url: string }> {
  const body = new FormData()
  body.append('file', file)
  const { data } = await api.post<{ key: string; url: string }>('/media/images', body)
  return data
}

// 値が undefined の項目は送られない。media は付ける順のキー。requestKey は送り直しの番号。
// 種類は event の有無で決める（食い違った形を作れないようにする）
export async function createPost(input: {
  content: string
  bookId?: number
  media?: string[]
  requestKey?: string
  event?: EventInput
  groupId?: number // グループの外なら undefined。あとから変えられないので、updatePost にはない
}): Promise<Post> {
  const type = input.event ? 'event' : 'normal'
  const { data } = await api.post<Post>('/posts', { type, ...input })
  return data
}

export async function fetchPost(id: number): Promise<PostDetail> {
  const { data } = await api.get<PostDetail>(`/posts/${id}`)
  return data
}

// 本のページの「投稿」タブ（book.md 8.2）
export async function fetchBookPosts(
  bookId: number,
  cursor: string | null,
): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>(`/books/${bookId}/posts`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}

// 本のページの「イベント」タブ（book.md 8.2）
export async function fetchBookEvents(
  bookId: number,
  cursor: string | null,
): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>(`/books/${bookId}/events`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}

// グループのページの「投稿」「イベント」タブ（group.md 7.1）。
// メンバーだけが見られる中身なので、別のタブで別の人に切り替わっていたら断られるようにする
async function fetchInGroup(path: string, cursor: string | null): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>(path, {
    params: cursor === null ? {} : { cursor },
    verifyUser: true,
  })
  return data
}

export function fetchGroupPosts(groupId: number, cursor: string | null) {
  return fetchInGroup(`/groups/${groupId}/posts`, cursor)
}

export function fetchGroupEvents(groupId: number, cursor: string | null) {
  return fetchInGroup(`/groups/${groupId}/events`, cursor)
}

// ハッシュタグの投稿一覧（hashtag.md 7章）。name は # を付けない言葉
export async function fetchHashtagPosts(
  name: string,
  cursor: string | null,
): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>(`/hashtags/${encodeURIComponent(name)}/posts`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}

// bookId は、本を変えたときだけ入れる（null は本を外す。送らなければ今の本のまま）。
// media は、画像を変えたときだけ、残すものと足すものを付ける順に全部入れる（[] は全部外す）。
// event は、イベントの項目を変えたときだけ、変えた項目を入れる
export async function updatePost(
  id: number,
  input: {
    content: string
    bookId?: number | null
    media?: string[]
    event?: Partial<EventInput>
  },
): Promise<Post> {
  const { data } = await api.patch<Post>(`/posts/${id}`, input)
  return data
}

export async function deletePost(id: number): Promise<void> {
  await api.delete(`/posts/${id}`)
}
