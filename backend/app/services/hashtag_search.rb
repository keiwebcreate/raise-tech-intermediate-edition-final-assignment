# ハッシュタグを探す（hashtag.md 4.3・7章）。前方一致 → 部分一致、同じ順位は最後に使われた日時の新しい順に20件まで
class HashtagSearch
  LIMIT = 20

  class << self
    # query は問い合わせの値のまま受ける。400（言葉の形）→ 422（長さ）の順に確かめる
    def call(query:, viewer:)
      escaped = Hashtag.sanitize_sql_like(normalize(query)) # % と _ をただの文字にする

      Hashtag.where("hashtags.name LIKE ?", "%#{escaped}%")
             .where(used_by_visible_post(viewer))
             .order(Arel.sql("hashtags.name LIKE ? DESC", "#{escaped}%"), last_used_at: :desc, id: :desc)
             .limit(LIMIT).to_a
    end

    private

    # 長さは、そろえた形で数える（database-design.md 3.18）
    def normalize(query)
      raise ApiError.bad_request unless query.nil? || (query.is_a?(String) && query.valid_encoding?)

      word = HashtagText.query(query)
      return word if word.length.between?(1, HashtagText::MAX_LENGTH)

      raise ApiError.validation(field: "q", message: "ハッシュタグは30文字以内で入力してください")
    end

    # 見てよい投稿が1件以上あるハッシュタグだけ（N-25）
    def used_by_visible_post(viewer)
      PostHashtag.where("post_hashtags.hashtag_id = hashtags.id")
                 .where(post_id: Post.visible_to(viewer).select(:id))
                 .arel.exists
    end
  end
end
