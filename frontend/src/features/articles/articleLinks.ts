import type { RouteLocationRaw } from 'vue-router'

// 記事を書く・直す画面の行き先。グループに書くときは、読み込み直しても変わらないように URL に持つ
export function newArticleLink(groupId?: number): RouteLocationRaw {
  return { path: '/articles/new', query: groupId === undefined ? {} : { group: String(groupId) } }
}

export function editArticlePath(id: number): string {
  return `/articles/${id}/edit`
}

// 下書きの一覧と、下書きの続きを書く画面
export const ARTICLE_DRAFTS_PATH = '/articles/drafts'

export function editDraftPath(id: number): string {
  return `${ARTICLE_DRAFTS_PATH}/${id}/edit`
}
