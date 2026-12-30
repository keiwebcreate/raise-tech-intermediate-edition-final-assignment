# 下書きを消す（article.md 4.3）。本人だけ。画像のファイルは、確定したあとに消す
class ArticleDraftRemover
  def self.call(user:, draft_id:)
    ArticleDraft.uncached do
      ArticleDraft.transaction(isolation: :read_committed) { remove(user: user, draft_id: draft_id) }
    end
  end

  # 開いているトランザクションの中で呼ぶ（下書きからの公開は、記事を作るのと一緒に消す）。
  # ロックしてからキーを集める（同時の保存で足された画像も消すため）。なければ 404
  def self.remove(user:, draft_id:)
    draft = ArticleDraft.lock.find_by(id: draft_id, user_id: user.id) or raise ApiError.draft_not_found
    keys = draft.image_keys
    draft.destroy!
    S3ObjectsDeleteJob.schedule(keys) if keys.any?
  end
end
