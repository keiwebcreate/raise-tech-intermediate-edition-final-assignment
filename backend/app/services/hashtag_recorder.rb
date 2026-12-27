# 投稿のハッシュタグを、本文に合わせて記録し直す（hashtag.md 4.1）。
# 必ず、投稿を保存したのと同じトランザクションの中から、最後に呼ぶ
class HashtagRecorder
  def self.call(post:, text:, at: Time.current)
    names = HashtagText.names(text)
    current = PostHashtag.where(post_id: post.id).joins(:hashtag).pluck("hashtags.name", :hashtag_id).to_h
    removed = current.except(*names).values
    PostHashtag.where(post_id: post.id, hashtag_id: removed).delete_all if removed.any?

    # 名前の順にそろえる（2つの投稿がお互いの行を待って止まらないように）
    added = (names - current.keys).sort
    return if added.empty?

    ids = find_or_create(added, at)
    # 承認制のグループの投稿では、もうある名前の日時を変えない（検索の並びから、中で使われたことが分かるのを防ぐ）。
    # 新しい名前は、find_or_create が at で作る
    Hashtag.where(id: ids).update_all(last_used_at: at) unless post.group&.approval?
    PostHashtag.insert_all!(ids.map { |id| { post_id: post.id, hashtag_id: id, created_at: at } },
                            record_timestamps: false)
  end

  # ない名前だけ作って、id を返す。同時に作られていたら、何もしないで次へ進む（insert_all は重なりを飛ばす）。
  # upsert_all は使わない（同時の投稿でデッドロックが起きる。tech-stack.md 6章）
  def self.find_or_create(names, at)
    missing = names - Hashtag.where(name: names).pluck(:name)
    if missing.any?
      Hashtag.insert_all(missing.map { |name| { name: name, last_used_at: at, created_at: at } },
                         record_timestamps: false)
    end
    # ロック付きで読む。ふつうの読み取りだと、同時に作られた行が見えないことがある（database-design.md 6.1 の 4）
    Hashtag.where(name: names).order(:name).lock.pluck(:id)
  end
  private_class_method :find_or_create
end
