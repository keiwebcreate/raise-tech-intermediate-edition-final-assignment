require "rails_helper"
require "timeout"

RSpec.describe "下書きの同時操作（PR B）" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }
  let(:owner) { create(:user) }

  around do |example|
    deadlocks = Queue.new
    listener = ->(*args) do
      deadlocks << args.last[:sql] if args.last[:exception]&.first == "ActiveRecord::Deadlocked"
    end
    ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { example.run }
    expect(deadlocks.size).to eq(0)
  end

  # 2つともコピーを終えてから保存へ進む。両者が事前確認を通ることを保証する。
  def meet_at_copy
    mutex = Mutex.new
    condition = ConditionVariable.new
    arrived = 0
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap do
        mutex.synchronize do
          arrived += 1
          condition.broadcast
          Timeout.timeout(10) { condition.wait(mutex) until arrived == 2 }
        end
      end
    end
  end

  def expect_no_unused_copies
    used = Article.where(post_id: Post.where(user: user).select(:id)).flat_map(&:image_keys)
    used += ArticleDraft.where(user_id: user.id).flat_map(&:image_keys)
    copied = s3_copies.map { |copy| copy[:params][:key] }
    expect(scheduled_s3_keys & used).to be_empty
    expect(copied - used - scheduled_s3_keys).to be_empty
    expect(scheduled_s3_keys.uniq).to eq(scheduled_s3_keys)
  end

  5.times do |round|
    [ false, true ].each do |with_group|
      it "19件から同時に2作成は1件だけ成功（グループ#{with_group ? 'あり' : 'なし'}・#{round + 1}回目）" do
        ArticleDraftSaver
        create_list(:article_draft, 19, user: user)
        group = create(:group, owner: user) if with_group
        meet_at_copy
        jobs = Array.new(2) do |index|
          lambda do
            ArticleDraftSaver.create(user: user, attributes: {
              title: "", blocks: [], group_id: group&.id, header_image_key: tmp_image_key(user, index.zero? ? "a" : "b")
            })
          end
        end
        MediaStorage.client
        results = at_once(*jobs)
        expect(results).to contain_exactly("OK", "DRAFT_LIMIT_REACHED")
        expect(ArticleDraft.where(user_id: user.id).count).to eq(20)
        expect(s3_copies.size).to eq(2)
        expect(scheduled_s3_keys.size).to eq(1)
        expect_no_unused_copies
      end
    end

    %i[different absent same].each do |mode|
      it "同じ下書きの2公開・番号#{mode}（#{round + 1}回目）" do
        draft = draft_with_images(user: user)
        meet_at_copy
        ids = Queue.new
        jobs = Array.new(2) do |index|
          lambda do
            key = mode == :absent ? nil : (mode == :same ? "a" : index.to_s) * 32
            result = ArticleCreator.call(user: user, attributes: article_attributes(
              draft_id: draft.id, request_key: key, header_image_key: draft.header_image_key
            ))
            ids << result.id
          end
        end
        MediaStorage.client
        results = at_once(*jobs)
        expect(results).to match_array(mode == :same ? %w[OK OK] : %w[OK DRAFT_NOT_FOUND])
        expect(Array.new(ids.size) { ids.pop }.uniq.size).to eq(1)
        expect([ Post.where(user_id: user.id).count, Article.count ]).to eq([ 1, 1 ])
        expect(ArticleDraft.exists?(draft.id)).to be(false)
        expect(s3_copies.size).to eq(2)
        used = Article.sole.image_keys
        copied = s3_copies.map { |copy| copy[:params][:key] }
        expect(scheduled_s3_keys).to contain_exactly(*draft.image_keys, *(copied - used))
        expect_no_unused_copies
      end
    end

    it "公開と退会はデッドロックせず画像も残さない（#{round + 1}回目）" do
      draft = draft_with_images(user: user)
      MediaStorage.client
      results = at_once(
        -> { ArticleCreator.call(user: user, attributes: article_attributes(draft_id: draft.id, header_image_key: draft.header_image_key)) },
        -> { AccountDeletionService.call(user: user) }
      )
      expect(results.last).to eq("OK")
      expect(results.first).to be_in(%w[OK DRAFT_NOT_FOUND UNAUTHENTICATED])
      expect_user_gone(user.id)
      expect(ArticleDraft.exists?(draft.id)).to be(false)
      expect(scheduled_s3_keys).to include(*draft.image_keys)
      expect_no_unused_copies
    end

    %i[create update].each do |operation|
      it "#{operation} の保存と退会はデッドロックせず画像も残さない（#{round + 1}回目）" do
        ArticleDraftSaver
        draft = draft_with_images(user: user)
        save = lambda do
          attributes = { title: "保存", header_image_key: tmp_image_key(user) }
          if operation == :create
            ArticleDraftSaver.create(user: user, attributes: attributes)
          else
            ArticleDraftSaver.update(user: user, draft_id: draft.id, attributes: attributes)
          end
        end
        MediaStorage.client
        results = at_once(save, -> { AccountDeletionService.call(user: user) })
        expect(results.last).to eq("OK")
        expect(results.first).to be_in(operation == :create ? %w[OK UNAUTHENTICATED] : %w[OK DRAFT_NOT_FOUND UNAUTHENTICATED])
        expect_user_gone(user.id)
        expect(scheduled_s3_keys).to include(*draft.image_keys)
        expect_no_unused_copies
      end
    end

    it "保存とグループ削除はデッドロックせず下書きは残る（#{round + 1}回目）" do
      ArticleDraftSaver
      group = create(:group, owner: owner)
      create(:group_membership, group: group, user: user)
      draft = draft_with_images(user: user, group: group)
      MediaStorage.client
      results = at_once(
        -> { ArticleDraftSaver.update(user: user, draft_id: draft.id, attributes: { group_id: group.id, header_image_key: tmp_image_key(user) }) },
        -> { GroupDeletionService.call(owner: owner, group_id: group.id) }
      )
      expect(results.last).to eq("OK")
      expect(results.first).to be_in(%w[OK NOT_GROUP_MEMBER])
      expect(draft.reload.group_id).to be_nil
      expect(scheduled_s3_keys).not_to include(*draft.reload.image_keys)
      expect_no_unused_copies
    end

    it "公開とグループ削除はデッドロックせず画像も残さない（#{round + 1}回目）" do
      group = create(:group, owner: owner)
      create(:group_membership, group: group, user: user)
      draft = draft_with_images(user: user, group: group)
      MediaStorage.client
      results = at_once(
        -> { ArticleCreator.call(user: user, attributes: article_attributes(draft_id: draft.id, group_id: group.id, header_image_key: draft.header_image_key)) },
        -> { GroupDeletionService.call(owner: owner, group_id: group.id) }
      )
      expect(results.last).to eq("OK")
      expect(results.first).to be_in(%w[OK NOT_GROUP_MEMBER])
      expect(Post.where(group_id: group.id)).to be_empty
      if results.first == "OK"
        expect(ArticleDraft.exists?(draft.id)).to be(false)
        expect(scheduled_s3_keys).to include(*draft.image_keys)
      else
        expect(draft.reload.group_id).to be_nil
        expect(scheduled_s3_keys & draft.image_keys).to be_empty
      end
      expect_no_unused_copies
    end
  end
end
