# #112 の spec だけで include する。未実装クラスには各例の実行中だけ触れる。
module RepostHelpers
  include GroupPostsHelpers

  def repost_position(cursor)
    PageCursor.decode(cursor, t: :time, k: :kind, i: :id)
  end

  # 同じ日時に21件ずつ置くため、リポストと投稿の双方でページの境界を踏む。
  # 残りは同じミリ秒内のマイクロ秒違い。期待値はカーソルの実装から作らない。
  def mixed_reposts(author)
    base = Time.utc(2026, 12, 1)
    posts = 25.times.map do |i|
      at = i < 21 ? base : base + Rational(i - 20, 1_000_000)
      create(:post, user: author, content: "混在#{i}", created_at: at)
    end
    rows = posts.each_with_index.map do |post, i|
      at = i < 21 ? base : base + Rational(i - 20, 1_000_000)
      create(:repost, post: post, user: author, created_at: at)
    end
    keys = posts.map { |post| [ post.created_at, 0, post.id, "post", post.id ] } +
           rows.map { |row| [ row.created_at, 1, row.id, "repost", row.post_id ] }
    keys.sort_by { |time, kind, id, _name, _post_id| [ time, kind, id ] }.reverse
        .map { |_time, _kind, _id, name, post_id| [ name, post_id ] }
  end

  def entry_keys(items)
    items.map { |item| [ item.kind.to_s, item.post.id ] }
  end

  def json_entry_keys(items)
    items.map { |item| [ item.fetch("kind"), item.fetch("post").fetch("id") ] }
  end

  # 生の行を入れる。visible_to が true のメンバー・投稿者でもリポストは除かなければならない。
  def private_repost_fixture(role)
    @private_author = create(:user)
    @private_group = create(:group, :approval, owner: @private_author)
    @private_viewer = role == "author" ? @private_author : create(:user)
    create(:group_membership, group: @private_group, user: @private_viewer) if role == "member"
    @private_actor = create(:user)
    create(:follow, follower: @private_viewer, following: @private_actor)
    @private_post = create(:post, group: @private_group, user: @private_author)
    create(:repost, post: @private_post, user: @private_actor)
    @public_post = create(:post, user: @private_actor, created_at: 1.day.ago)
    create(:repost, post: @public_post, user: @private_actor)
  end
end
