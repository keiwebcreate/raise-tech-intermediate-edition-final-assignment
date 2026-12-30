require "rails_helper"

RSpec.describe "退会と下書き（PR B）" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"

  it "本人の下書きの画像を全て1回ずつ予約し、他人の下書きと画像は残す" do
    user = create(:user)
    draft = draft_with_images(user: user)
    other = draft_with_images(user: create(:user))
    other_keys = other.image_keys
    AccountDeletionService.call(user: user)
    expect_user_gone(user.id)
    expect(scheduled_s3_keys).to contain_exactly(*draft.image_keys)
    expect(other.reload.image_keys).to eq(other_keys)
    expect(scheduled_s3_keys & other.image_keys).to be_empty
  end

  it "下書きだけが指す抜けたグループを users より先にロックし、下書きは users のあとでID順にロック" do
    user = create(:user)
    group = create(:group)
    drafts = create_list(:article_draft, 2, user: user, group: group)
    unlocked = nil
    hook = sql_hook(AccountDeletionHelpers::USERS_LOCK) do
      unlocked = on_another_connection { |connection| unlocked_ids(connection, "groups", [ group.id ]) }
    end
    queries = recorded_sql { with_sql_hook(hook) { AccountDeletionService.call(user: user) } }
    expect(hook.count).to eq(1)
    expect(unlocked).to eq([])
    user_lock = queries.index { |sql| sql.match?(AccountDeletionHelpers::USERS_LOCK) }
    draft_lock = queries.index { |sql| sql.match?(/FROM `article_drafts`.*ORDER BY `article_drafts`\.`id` ASC.*FOR UPDATE/m) }
    expect(draft_lock).to be_present
    expect(user_lock).to be < draft_lock
    expect(ArticleDraft.where(id: drafts.map(&:id))).to be_empty
    expect(Group.exists?(group.id)).to be(true)
  end
end

RSpec.describe "記事画像の削除 account（#120）" do
  include ArticleHelpers
  include_context "記事の確定と後始末（PR A）"

  it "消える記事の全画像を1回ずつ削除予約し、残る記事の画像は予約しない" do
    user = create(:user)
    group = create(:group, owner: user)
    article = published_article(user: user, post_attributes: { group: group },
                                header_image_key: "articles/2026/12/header.webp",
                                blocks: [ paragraph, image_block("articles/2026/12/body.webp") ])
    other = published_article(header_image_key: "articles/2026/12/keep.webp")
    inside = published_article(post_attributes: { group: group }, header_image_key: "articles/2026/12/inside.webp")
    keys = article.image_keys + inside.image_keys
    AccountDeletionService.call(user: user)
    expect(scheduled_s3_keys).to contain_exactly(*keys)
    expect(Article.exists?(article.id)).to be(false)
    expect(other.reload.header_image_key).to eq("articles/2026/12/keep.webp")
  end
end

RSpec.describe "AccountDeletionService 動画の削除" do
  it "本人の投稿と所有グループ内の他人の動画を削除予約に入れ、外の他人の動画を残す" do
    user = create(:user)
    group = create(:group, owner: user)
    own = create(:post_medium, post: create(:post, user: user), media_type: "video", s3_key: "posts/2026/12/own.mp4")
    inside = create(:post_medium, post: create(:post, group: group), media_type: "video", s3_key: "posts/2026/12/inside.mp4")
    other = create(:post_medium, media_type: "video", s3_key: "posts/2026/12/keep.mp4")
    expect { AccountDeletionService.call(user: user) }
      .to have_enqueued_job(S3ObjectsDeleteJob).with { |keys| expect(keys).to contain_exactly(own.s3_key, inside.s3_key) }
    expect(PostMedium.where(id: [ own.id, inside.id ])).to be_empty
    expect(PostMedium.exists?(other.id)).to be(true)
  end
end

# 退会の本体（docs/plan/107-account-deletion-api.md の「受け渡しの形」3・4）。
# まだないクラスを読み込み時に参照すると全部のテストが止まるので、説明は文字列にする
RSpec.describe "退会の本体（AccountDeletionService）" do
  include AccountDeletionHelpers

  # ほかの表の id とたまたま同じにならない範囲にする
  let!(:leaver) do
    create(:user, id: 810_001, email: "leaver-pon@example.com", username: "leaver_pon",
                  display_name: "退会ぽん太", icon_image_key: "icons/leaver.webp")
  end
  let!(:alice) { create(:user, id: 810_002, icon_image_key: "icons/alice.webp") }
  let!(:bob) { create(:user, id: 810_003) }
  let!(:carol) { create(:user, id: 810_004) }
  let!(:dave) { create(:user, id: 810_005) }

  def withdraw(user = leaver)
    AccountDeletionService.call(user: user)
  end

  def event_of(host, *traits, title:, group: nil, **attributes)
    post = create(:post, user: host, group: group, post_type: "event")
    create(:event, *traits, post: post, title: title, **attributes)
  end

  def seat(user, event, status = "participating")
    create(:event_participation, event: event, user: user, status: status)
  end

  def seats(event)
    EventParticipation.where(event_id: event.id).order(:user_id).pluck(:user_id, :status)
  end

  def reply_chain(parent, depth, users)
    (1..depth).inject([ parent ]) do |list, i|
      list << create(:comment, parent_comment: list.last, user: users[i % users.size])
    end.drop(1)
  end

  def notices(type)
    Notification.where(notification_type: type).pluck(:recipient_id, :subject_text).sort
  end

  # users を指す外部キーのすべてに行がある状態と、残るはずのほかの人のもの
  def build_account
    create(:article_draft, user: leaver)
    @owned_group = create(:group, id: 820_001, owner: leaver, name: "退会する人のグループ")
    [ alice, bob ].each { |user| create(:group_membership, group: @owned_group, user: user) }
    create(:group_membership, :pending, group: @owned_group, user: carol)
    @other_group = create(:group, id: 820_002, owner: alice, name: "残るグループ")
    create(:group_membership, group: @other_group, user: leaver)
    @pending_group = create(:group, :approval, id: 820_003, owner: bob, name: "申請中のグループ")
    create(:group_membership, :pending, group: @pending_group, user: leaver)

    @book = create(:book)
    @own_post = create(:post, id: 830_001, user: leaver, book: @book, content: "自分の投稿 #退会の話")
    Post.transaction { HashtagRecorder.call(post: @own_post, text: @own_post.content) }
    create(:post_medium, post: @own_post, position: 1, s3_key: "posts/2026/12/own-1.webp")
    create(:post_medium, post: @own_post, position: 2, s3_key: "posts/2026/12/own-2.webp")
    @own_post_elsewhere = create(:post, id: 830_002, user: leaver, group: @other_group)
    create(:post_medium, post: @own_post_elsewhere, s3_key: "posts/2026/12/own-elsewhere.webp")
    @member_post = create(:post, id: 830_003, user: alice, group: @owned_group)
    create(:post_medium, post: @member_post, s3_key: "posts/2026/12/member.webp")
    @alice_post = create(:post, id: 830_004, user: alice)
    create(:repost, post: @alice_post, user: leaver)
    create(:post_medium, post: @alice_post, s3_key: "posts/2026/12/alice.webp")

    # 自分の投稿の下の20段と、ほかの人の投稿に書いた自分のコメントの下の20段
    own_top = create(:comment, post: @own_post, user: bob)
    @own_post_comments = [ own_top, *reply_chain(own_top, 20, [ bob, alice ]) ]
    @mine = create(:comment, post: @alice_post, user: leaver)
    @under_mine = reply_chain(@mine, 20, [ bob, carol ])
    @bob_thread = create(:comment, post: @alice_post, user: bob)
    @bob_reply = create(:comment, parent_comment: @bob_thread, user: carol)
    create(:comment_like, comment: @bob_thread, user: leaver)
    create(:comment_like, comment: @mine, user: bob)
    create(:post_like, post: @alice_post, user: leaver)
    create(:post_like, post: @own_post, user: alice)

    create(:bookshelf_entry, user: leaver, book: @book, cover_image_key: "covers/leaver.webp")
    create(:bookshelf_entry, user: leaver, book: create(:book))
    @alice_entry = create(:bookshelf_entry, user: alice, book: @book, cover_image_key: "covers/alice.webp")

    create(:follow, follower: leaver, following: alice)
    create(:follow, follower: alice, following: leaver)
    create(:follow, follower: alice, following: bob)
    RefreshToken.issue_for(leaver)
    RefreshToken.issue_for(alice)

    @own_event = event_of(leaver, title: "開くイベント", capacity: 2)
    seat(alice, @own_event)
    seat(carol, @own_event)
    seat(bob, @own_event, "waiting")
    @ended_event = event_of(alice, :ended, title: "終わったイベント")
    seat(leaver, @ended_event)
    @alice_event = event_of(alice, title: "残るイベント", capacity: 2)
    seat(leaver, @alice_event)
    seat(bob, @alice_event)
    seat(carol, @alice_event, "waiting")

    create(:notification, recipient: leaver, actor: alice)
    create(:notification, recipient: alice, actor: leaver)
  end

  it "users を指す外部キーは、ここに挙げたものだけ（増えたら、退会で消す所を足す）" do
    actual = user_foreign_keys

    expect(actual).to eq(AccountDeletionHelpers::USER_REFERENCES.sort),
                      "#{AccountDeletionHelpers::NEW_REFERENCE_MESSAGE}\n今の一覧: #{actual}"
  end

  it "自分のデータがどの表からも消え、ほかの人のものは残る（自分の投稿の下も、自分のコメントの下も、20段の返信ごと）" do
    build_account
    empty_before = user_row_counts(leaver.id).select { |_, count| count.zero? }
    expect(empty_before).to eq({}), "消す前に、どの外部キーにも行があるようにする: #{empty_before.keys}"
    hashtags = Hashtag.count
    expect(hashtags).to be_positive

    withdraw

    expect_user_gone(leaver.id)
    expect(User.where(id: [ alice, bob, carol, dave ].map(&:id)).count).to eq(4)
    expect(Group.order(:id).ids).to eq([ @other_group.id, @pending_group.id ])
    expect(GroupMembership.where(group_id: @other_group.id).pluck(:user_id)).to eq([ alice.id ])
    expect(Post.where(id: [ @own_post, @own_post_elsewhere, @member_post ].map(&:id) + [ @own_event.post_id ]))
      .to be_empty
    expect(Post.where(id: [ @alice_post.id, @ended_event.post_id, @alice_event.post_id ]).count).to eq(3)
    expect(PostMedium.pluck(:s3_key)).to eq([ "posts/2026/12/alice.webp" ])
    expect(Comment.where(id: @own_post_comments.map(&:id) + @under_mine.map(&:id) + [ @mine.id ])).to be_empty
    expect(Comment.where(post_id: @alice_post.id).order(:id).ids).to eq([ @bob_thread.id, @bob_reply.id ])
    expect(BookshelfEntry.ids).to eq([ @alice_entry.id ])
    expect(Follow.pluck(:follower_id, :following_id)).to eq([ [ alice.id, bob.id ] ])
    expect(RefreshToken.pluck(:user_id)).to eq([ alice.id ])
    expect(Event.ids).to contain_exactly(@ended_event.id, @alice_event.id)
    expect(seats(@alice_event)).to eq([ [ bob.id, "participating" ], [ carol.id, "participating" ] ])
    # 本と hashtags の行は残る
    expect(Book.where(id: @book.id)).to exist
    expect(Hashtag.count).to eq(hashtags)
  end

  it "自分の行がもうなければ 401 UNAUTHENTICATED" do
    stale = User.find(leaver.id)
    User.where(id: leaver.id).delete_all

    expect_api_error("UNAUTHENTICATED") { withdraw(stale) }
  end

  describe "中止とグループの削除の知らせ（#12・#16）" do
    it "#12 は、自分のイベント・管理するグループの中のほかの人のイベント・両方に当たるイベントで、1人に1つずつ作る" do
      group = create(:group, owner: leaver, name: "消えるグループ")
      create(:group_membership, group: group, user: alice)
      own = event_of(leaver, title: "自分のイベント")
      both = event_of(leaver, title: "両方に当たる", group: group)
      member_event = event_of(alice, title: "メンバーのイベント", group: group)
      elsewhere = event_of(alice, title: "残るイベント")
      [ own, both ].each do |event|
        seat(alice, event)
        seat(bob, event, "waiting")
      end
      seat(bob, member_event)
      seat(leaver, member_event)
      seat(carol, member_event, "waiting")
      seat(carol, elsewhere)
      allow(NotificationCreator).to receive(:events_removed).and_call_original

      queries = recorded_sql { withdraw }

      expect(notices("event_canceled")).to eq(
        [ [ alice.id, "両方に当たる" ], [ alice.id, "自分のイベント" ], [ bob.id, "メンバーのイベント" ],
          [ bob.id, "両方に当たる" ], [ bob.id, "自分のイベント" ], [ carol.id, "メンバーのイベント" ] ].sort
      )
      expect(Notification.where(notification_type: "event_canceled").pluck(:actor_id, :post_id))
        .to all(eq([ nil, nil ]))
      # まとめて1回で作る。どれも消えるので、中止の日時は書き換えない
      expect(NotificationCreator).to have_received(:events_removed).once
      expect(queries.grep(/\AUPDATE `events`/)).to be_empty
    end

    it "#12 は、終わった・中止のイベントでは作らない。始まっているイベントには作る" do
      group = create(:group, owner: leaver)
      events = [ event_of(leaver, :ended, title: "終了"), event_of(leaver, :canceled, title: "中止"),
                 event_of(alice, :ended, title: "グループの終了", group: group),
                 event_of(alice, :canceled, title: "グループの中止", group: group),
                 event_of(leaver, :ongoing, title: "開催中") ]
      events.each { |event| seat(bob, event) }

      withdraw

      expect(notices("event_canceled")).to eq([ [ bob.id, "開催中" ] ])
    end

    it "#16 は、管理するグループのメンバーに届く。承認待ちの人と、ほかの人のグループには作らない" do
      first = create(:group, :approval, owner: leaver, name: "消える承認制")
      second = create(:group, owner: leaver, name: "消える2つ目")
      [ alice, bob ].each { |user| create(:group_membership, group: first, user: user) }
      create(:group_membership, :pending, group: first, user: carol)
      create(:group_membership, group: second, user: carol)
      others = create(:group, owner: alice, name: "残る")
      [ leaver, bob ].each { |user| create(:group_membership, group: others, user: user) }

      withdraw

      expect(Notification.where(notification_type: "group_deleted")
                         .pluck(:recipient_id, :subject_text, :actor_id, :group_id).sort)
        .to eq([ [ alice.id, "消える承認制", nil, nil ], [ bob.id, "消える承認制", nil, nil ],
                 [ carol.id, "消える2つ目", nil, nil ] ])
      expect(Group.ids).to eq([ others.id ])
    end

    it "どの通知にも、退会した人の名前も id も残らない" do
      build_account
      # 本物のサービスで作った通知（した人が退会する人のものと、あてが退会する人のもの）
      other_post = create(:post, user: bob)
      PostLikeCreator.call(user: leaver, post_id: other_post.id)
      CommentCreator.call(user: leaver, post_id: other_post.id, attributes: { content: "退会ぽん太のコメント" })
      FollowCreator.call(user: leaver, target: bob)
      FollowCreator.call(user: bob, target: leaver)
      EventParticipationService.apply(event_id: event_of(bob, title: "申し込むイベント").id, user: leaver)

      withdraw

      rows = Notification.all.to_a
      expect(rows).not_to be_empty
      expect(rows.flat_map { |row| [ row.actor_id, row.recipient_id ] }).not_to include(leaver.id)
      texts = rows.flat_map { |row| [ row.subject_text, row.excerpt ] }.compact.join("\n")
      expect(texts).not_to include("退会ぽん太", "leaver_pon")
      expect(rows.filter_map(&:dedupe_key).grep(/:#{leaver.id}(?::|\z)/)).to be_empty
    end

    it "前に中止したイベントの知らせ（event_canceled）は、投稿が消えても残る" do
      own = event_of(leaver, title: "前に中止")
      seat(alice, own)
      EventParticipationService.call_off(event_id: own.id, host: leaver)
      before = Notification.where(notification_type: "event_canceled").sole

      withdraw

      row = Notification.where(notification_type: "event_canceled").sole
      expect([ row.id, row.recipient_id, row.post_id ]).to eq([ before.id, alice.id, nil ])
      expect(Post.exists?(own.post_id)).to be(false)
    end

    it "消える投稿を指すほかの通知は消し、残る投稿を指す通知は残す" do
      group = create(:group, owner: leaver)
      create(:group_membership, group: group, user: alice)
      own_post = create(:post, user: leaver)
      member_post = create(:post, user: alice, group: group)
      member_event = event_of(alice, title: "消える", group: group)
      kept_post = create(:post, user: alice)
      gone = [ [ own_post.id, "post_reposted" ], [ member_post.id, "event_time_changed" ],
               [ member_event.post_id, "event_place_changed" ] ].map do |post_id, type|
        create(:notification, recipient: bob, actor: nil, notification_type: type, post_id: post_id)
      end
      kept = create(:notification, recipient: bob, actor: alice, notification_type: "post_liked",
                                   post_id: kept_post.id)

      withdraw

      expect(Notification.where(id: gone.map(&:id))).to be_empty
      expect(Notification.where(id: kept.id)).to exist
    end
  end

  describe "申し込みの取り消しと繰り上げ" do
    it "締め切りの前は繰り上がって #9 が届く。締め切りのあとと、自分がキャンセル待ちのときは、繰り上がらない" do
      open_event = event_of(alice, title: "締め切り前", capacity: 2)
      closed_event = event_of(alice, :closed, title: "締め切り後", capacity: 2)
      [ open_event, closed_event ].each do |event|
        seat(leaver, event)
        seat(bob, event)
        seat(carol, event, "waiting")
      end
      waiting_event = event_of(alice, title: "自分は待ち", capacity: 2)
      seat(bob, waiting_event)
      seat(carol, waiting_event)
      seat(leaver, waiting_event, "waiting")
      seat(dave, waiting_event, "waiting")

      withdraw

      expect(seats(open_event)).to eq([ [ bob.id, "participating" ], [ carol.id, "participating" ] ])
      expect(seats(closed_event)).to eq([ [ bob.id, "participating" ], [ carol.id, "waiting" ] ])
      expect(seats(waiting_event))
        .to eq([ [ bob.id, "participating" ], [ carol.id, "participating" ], [ dave.id, "waiting" ] ])
      expect(notices("event_promoted")).to eq([ [ carol.id, "締め切り前" ] ])
      # #8（取り消しの知らせ）は、した人が退会した人なので残らない
      expect(notices("event_participation_canceled")).to eq([])
    end

    it "消えるイベント（自分のグループの中のイベント）では、繰り上げの知らせ（#9）を作らない" do
      group = create(:group, owner: leaver)
      create(:group_membership, group: group, user: alice)
      event = event_of(alice, title: "消えるイベント", group: group, capacity: 2)
      seat(leaver, event)
      seat(bob, event)
      seat(carol, event, "waiting")
      promoted = []
      allow(NotificationCreator).to receive(:event_promoted).and_wrap_original do |original, **arguments|
        promoted.concat(arguments[:user_ids])
        original.call(**arguments)
      end

      withdraw

      expect(promoted).to eq([])
      expect(notices("event_promoted")).to eq([])
      expect(Event.exists?(event.id)).to be(false)
    end
  end

  describe "S3 のファイル" do
    before { ActiveJob::Base.queue_adapter.enqueued_jobs.clear }

    it "投稿の画像・グループの中のほかの人の投稿の画像・表紙・アイコンのキーを、1回ずつすべて予約する" do
      build_account

      withdraw

      expect(scheduled_s3_keys).to match_array(
        %w[posts/2026/12/own-1.webp posts/2026/12/own-2.webp posts/2026/12/own-elsewhere.webp
           posts/2026/12/member.webp covers/leaver.webp icons/leaver.webp]
      )
    end

    it "アイコンは、ロックして読んだ行のキーを予約する（途中で差し替わっても、前のキーにしない）" do
      stale = User.find(leaver.id)
      User.where(id: leaver.id).update_all(icon_image_key: "icons/replaced.webp")

      withdraw(stale)

      expect(scheduled_s3_keys).to eq([ "icons/replaced.webp" ])
    end

    it "画像が1つもなければ、予約しない" do
      user = create(:user)
      create(:post, user: user)
      create(:bookshelf_entry, user: user)
      allow(S3ObjectsDeleteJob).to receive(:schedule).and_call_original

      withdraw(user)

      expect(User.exists?(user.id)).to be(false)
      expect(S3ObjectsDeleteJob).not_to have_received(:schedule)
    end

    it "表紙のキーは、users のロックのあと、消す前に、行をロックして集める" do
      build_account

      queries = recorded_sql { withdraw }

      users_lock = queries.index { |sql| sql.match?(AccountDeletionHelpers::USERS_LOCK) }
      cover_lock = queries.index { |sql| sql.match?(/\ASELECT [^()]*? FROM `bookshelf_entries`.*\bFOR UPDATE\b/m) }
      users_delete = queries.index { |sql| sql.match?(/\ADELETE FROM `users`/) }
      expect([ users_lock, cover_lock, users_delete ]).to all(be_present)
      expect(cover_lock).to be_between(users_lock, users_delete).exclusive
    end
  end

  it "最後の users の削除で失敗すると、何も消えず、通知も増えず、S3 の予約もない" do
    build_account
    before = table_counts
    state = -> do
      [ Notification.order(:id).pluck(:id, :post_id, :actor_id),
        EventParticipation.order(:id).pluck(:id, :status) ]
    end
    state_before = state.call
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear
    hook = sql_hook(/\ADELETE FROM `users`/) { raise "users の削除で失敗" }

    expect { with_sql_hook(hook) { withdraw } }.to raise_error(RuntimeError, "users の削除で失敗")

    expect(hook.count).to eq(1)
    expect(table_counts).to eq(before)
    expect(state.call).to eq(state_before)
    expect(scheduled_s3_keys).to eq([])
  end

  it "投稿が1,000件を超えても、小さい id から1,000件ずつ全部ロックしてから users をロックする" do
    Post.insert_all!(Array.new(1002) { { user_id: leaver.id, post_type: "normal", content: "大量の投稿" } })
    ids = Post.where(user_id: leaver.id).order(:id).ids

    queries = recorded_sql { withdraw }

    post_locks = queries.grep(/\ASELECT [^()]*? FROM `posts`.*\bFOR UPDATE\b/m)
    batches = post_locks.map do |sql|
      expect(sql).to match(/ORDER BY `posts`\.`id`(?! DESC)/)
      sql.match(/`posts`\.`id` IN \(([\d, ]+)\)/)[1].split(",").map(&:to_i)
    end
    expect(batches.map(&:size)).to eq([ 1000, 2 ])
    expect(batches.flatten).to eq(ids)
    expect(queries.index(post_locks.last))
      .to be < queries.index { |sql| sql.match?(AccountDeletionHelpers::USERS_LOCK) }
    expect_user_gone(leaver.id)
  end

  it "users の FOR UPDATE は、グループ・投稿・イベント・トークンのロックのあと（この順で、id の小さい順）" do
    build_account
    tables = %w[groups posts events refresh_tokens users]

    queries = recorded_sql { withdraw }

    positions = tables.map do |table|
      queries.index { |sql| sql.match?(/\ASELECT [^()]*? FROM `#{table}`.*\bFOR (?:UPDATE|SHARE)\b/m) }
    end
    expect(positions).to all(be_present), "ロックのない表がある: #{tables.zip(positions)}"
    expect(positions).to eq(positions.sort), "ロックの順が違う: #{tables.zip(positions)}"
    expect(queries[positions.last]).to match(AccountDeletionHelpers::USERS_LOCK)
    tables.first(4).zip(positions) do |table, position|
      expect(queries[position]).to match(/ORDER BY `#{table}`\.`id`(?! DESC)/)
    end
  end
end

RSpec.describe "退会のリポスト（#112）" do
  include_examples "リポストの連鎖削除と原子性", :account
end

# 別の接続から行を足したり、ロックを確かめたりするので、テストのトランザクションを使わない
RSpec.describe "退会の本体（AccountDeletionService）：ロックの範囲とやり直し" do
  include AccountDeletionHelpers
  self.use_transactional_tests = false

  before do
    @baseline = table_counts
    @user_ids = []
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear
  end

  after do
    cleanup_accounts(@user_ids)
    expect(table_counts).to eq(@baseline)
  end

  def person
    create(:user).tap { |user| @user_ids << user.id }
  end

  def withdraw(user = @leaver)
    AccountDeletionService.call(user: user)
  end

  def event_of(host, *traits, group: nil, **attributes)
    create(:event, *traits, post: create(:post, user: host, group: group, post_type: "event"), **attributes)
  end

  def attempts(&block)
    sql_hook(AccountDeletionHelpers::USERS_LOCK, &block)
  end

  def add_post(user = @leaver)
    on_another_connection { create(:post, user: user).id }
  end

  def expect_not_name_error(&block)
    expect(&block).to raise_error(StandardError) { |error| expect(error).not_to be_a(NameError) }
  end

  # 自分のグループ（メンバーがいる）・画像のある投稿・トークンと、関係のない投稿・イベント・グループ
  def account
    @leaver = person
    @alice = person
    @owned_group = create(:group, owner: @leaver)
    create(:group_membership, group: @owned_group, user: @alice)
    @own_post = create(:post_medium, post: create(:post, user: @leaver), s3_key: "posts/own.webp").post
    RefreshToken.issue_for(@leaver)
    @free_post = create(:post, user: @alice)
    @free_event = event_of(@alice)
    @free_group = create(:group, owner: @alice)
  end

  def expect_nothing_deleted
    expect(User.where(id: @leaver.id)).to exist
    expect(Group.where(id: @owned_group.id)).to exist
    expect(Post.where(id: @own_post.id)).to exist
    expect(RefreshToken.where(user_id: @leaver.id)).to exist
    expect(Notification.where(recipient_id: @alice.id)).to be_empty
    expect(scheduled_s3_keys).to eq([])
  end

  it "READ COMMITTED のトランザクションを、いちばん外側に1つだけ作る" do
    account

    queries = recorded_sql { withdraw }

    expect(queries.grep(/ISOLATION LEVEL READ COMMITTED/i).size).to eq(1)
    expect(queries.grep(/\ABEGIN/i).size).to eq(1)
    expect(queries.grep(/\ACOMMIT/i).size).to eq(1)
  end

  it "自分の行が指すグループ・投稿・イベント・トークンを、users より先にロックし、関係ないものはロックしない" do
    @leaver = person
    alice = person
    bob = person
    owned = create(:group, owner: @leaver)
    joined, told, asked, free_group = Array.new(4) { create(:group, owner: alice) }
    create(:group_membership, group: joined, user: @leaver)
    pending = create(:group, :approval, owner: alice)
    create(:group_membership, :pending, group: pending, user: @leaver)
    create(:notification, recipient: @leaver, actor: alice, notification_type: "group_join_approved",
                          group_id: told.id)
    create(:notification, recipient: alice, actor: @leaver, notification_type: "group_join_requested",
                          group_id: asked.id)

    repost_group = create(:group, owner: alice)
    reposted = create(:post, user: alice, group: repost_group)
    create(:repost, post: reposted, user: @leaver)
    own = create(:post, user: @leaver)
    in_owned = create(:post, user: alice, group: owned)
    commented = create(:post, user: alice)
    create(:comment, post: commented, user: @leaver)
    liked = create(:post, user: alice)
    create(:post_like, post: liked, user: @leaver)
    comment_liked = create(:post, user: alice)
    create(:comment_like, comment: create(:comment, post: comment_liked, user: bob), user: @leaver)
    applied = event_of(alice)
    applied_ended = event_of(alice, :ended)
    applied_canceled = event_of(alice, :canceled)
    [ applied, applied_ended, applied_canceled ].each do |event|
      create(:event_participation, event: event, user: @leaver)
    end
    told_post = create(:post, user: alice)
    create(:notification, recipient: @leaver, actor: alice, notification_type: "post_liked", post_id: told_post.id)
    acted_post = create(:post, user: alice)
    create(:notification, recipient: alice, actor: @leaver, notification_type: "post_liked", post_id: acted_post.id)
    free_post = create(:post, user: alice)
    hosted = event_of(@leaver)
    in_owned_event = event_of(alice, group: owned)
    free_event = event_of(alice)
    RefreshToken.issue_for(@leaver)
    RefreshToken.issue_for(alice)
    other_token_id = RefreshToken.where(user_id: alice.id).pick(:id)

    probed = {
      "groups" => [ owned, joined, pending, told, asked, repost_group, free_group ].map(&:id),
      "posts" => [ own, in_owned, commented, liked, comment_liked, told_post, acted_post, reposted, free_post ].map(&:id) +
                 [ applied, applied_ended, applied_canceled, hosted, in_owned_event, free_event ].map(&:post_id),
      "events" => [ applied, hosted, in_owned_event, free_event ].map(&:id),
      "refresh_tokens" => RefreshToken.where(user_id: [ @leaver.id, alice.id ]).ids
    }
    unlocked = nil
    hook = attempts do |count|
      next unless count == 1

      unlocked = on_another_connection do |connection|
        probed.to_h { |table, ids| [ table, unlocked_ids(connection, table, ids).sort ] }
      end
    end

    with_sql_hook(hook) { withdraw }

    expect(unlocked).to eq(
      "groups" => [ free_group.id ],
      "posts" => [ free_post.id, free_event.post_id ].sort,
      "events" => [ free_event.id ],
      "refresh_tokens" => [ other_token_id ]
    )
  end

  [ false, true ].each do |query_cache|
    name = query_cache ? "リクエストの中（クエリキャッシュあり）でも、" : ""
    it "#{name}ロックのあとに自分の投稿が増えていたら、最初からやり直して、それも消す" do
      account
      added = nil
      hook = attempts do |count|
        next unless count == 1

        added = on_another_connection do
          create(:post_medium, post: create(:post, user: @leaver), s3_key: "posts/added.webp").post_id
        end
      end

      if query_cache
        ActiveRecord::Base.cache { with_sql_hook(hook) { withdraw } }
      else
        with_sql_hook(hook) { withdraw }
      end

      expect(hook.count).to eq(2)
      expect(added).to be_present
      expect(Post.where(id: added)).to be_empty
      expect(scheduled_s3_keys).to match_array(%w[posts/own.webp posts/added.webp])
      expect_user_gone(@leaver.id)
    end
  end

  {
    "トークン" => -> { RefreshToken.issue_for(@leaver) },
    "申し込み" => -> { create(:event_participation, event: @free_event, user: @leaver) },
    "いいね" => -> { create(:post_like, post: @free_post, user: @leaver) },
    "グループの参加" => -> { create(:group_membership, group: @free_group, user: @leaver) }
  }.each do |name, add|
    it "ロックのあとに#{name}が増えていても、最初からやり直して消す" do
      account
      hook = attempts do |count|
        on_another_connection { instance_exec(&add) } if count == 1
      end

      with_sql_hook(hook) { withdraw }

      expect(hook.count).to eq(2)
      expect_user_gone(@leaver.id)
    end
  end

  it "毎回増えると、3回でやめて、何も消さない" do
    account
    hook = attempts { add_post }

    expect_not_name_error { with_sql_hook(hook) { withdraw } }

    expect(hook.count).to eq(3)
    expect(Post.where(user_id: @leaver.id).count).to eq(4)
    expect_nothing_deleted
  end

  it "Deadlocked が1回起きたら、やり直して成功し、知らせは二重にならない" do
    account
    calls = 0
    allow(EventParticipationService).to receive(:withdraw_all).and_wrap_original do |original, **arguments|
      calls += 1
      raise ActiveRecord::Deadlocked, "テストのデッドロック" if calls == 1

      original.call(**arguments)
    end

    withdraw

    expect(calls).to eq(2)
    expect_user_gone(@leaver.id)
    expect(Notification.where(recipient_id: @alice.id, notification_type: "group_deleted").count).to eq(1)
    expect(scheduled_s3_keys).to eq([ "posts/own.webp" ])
  end

  it "Deadlocked が続くと、3回でやめてそのまま投げ、何も消さない" do
    account
    calls = 0
    allow(EventParticipationService).to receive(:withdraw_all) do
      calls += 1
      raise ActiveRecord::Deadlocked, "テストのデッドロック"
    end

    expect { withdraw }.to raise_error(ActiveRecord::Deadlocked)

    expect(calls).to eq(3)
    expect_nothing_deleted
  end

  it "やり直しは、Deadlocked と行の増加を合わせて3回まで" do
    account
    deadlocked = false
    allow(EventParticipationService).to receive(:withdraw_all).and_wrap_original do |original, **arguments|
      unless deadlocked
        deadlocked = true
        raise ActiveRecord::Deadlocked, "テストのデッドロック"
      end

      original.call(**arguments)
    end
    hook = attempts { |count| add_post if count > 1 }

    expect_not_name_error { with_sql_hook(hook) { withdraw } }

    expect(hook.count).to eq(3)
    expect_nothing_deleted
  end

  it "イベントのロックを待つ間に中止・終了になったイベントには、中止の知らせを作らない" do
    @leaver = person
    alice = person
    canceling, ending, staying = %w[中止になる 終了になる 残る予定].map { |title| event_of(@leaver, title: title) }
    [ canceling, ending, staying ].each { |event| create(:event_participation, event: event, user: alice) }
    changed = false
    hook = sql_hook(/\ASELECT [^()]*? FROM `events`.*\bFOR UPDATE\b/m) do |count|
      next unless count == 1

      on_another_connection do
        Event.where(id: canceling.id).update_all(canceled_at: Time.current)
        # 締め切りは開始より後にできない（CHECK 制約）ので、同じ値を使う
        started = 3.hours.ago
        Event.where(id: ending.id).update_all(starts_at: started, deadline_at: started, ends_at: 1.hour.ago)
      end
      changed = true
    end

    with_sql_hook(hook) { withdraw }

    expect(changed).to be(true)
    expect(Notification.where(recipient_id: alice.id, notification_type: "event_canceled").pluck(:subject_text))
      .to eq([ "残る予定" ])
    expect_user_gone(@leaver.id)
  end
end
