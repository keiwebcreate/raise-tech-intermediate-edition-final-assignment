# 下書きを消す（article.md 4.3）。本人だけ。画像のファイルは、確定したあとに消す
class ArticleDraftRemover
  def self.call(user:, draft_id:)
    ArticleDraft.uncached do
      ArticleDraft.transaction(isolation: :read_committed) do
        # ロックしてからキーを集める（同時の保存で足された画像も消すため）
        draft = ArticleDraft.lock.find_by(id: draft_id, user_id: user.id) or raise ApiError.draft_not_found
        keys = draft.image_keys
        draft.destroy!
        S3ObjectsDeleteJob.schedule(keys) if keys.any?
      end
    end
  end
end
