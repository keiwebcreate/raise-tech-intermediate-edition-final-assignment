require "rails_helper"

RSpec.describe "ArticleDraftSaver" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }

  def save_new(**attributes)
    ArticleDraftSaver.create(user: user, attributes: attributes)
  end

  def save_draft(draft, **attributes)
    ArticleDraftSaver.update(user: user, draft_id: draft.id, attributes: attributes)
  end

  it "題名も本文も送らず空で作れる。投稿やタグは増えない" do
    result = save_new
    expect(result).to have_attributes(user_id: user.id, title: "", blocks: [], header_image_key: nil, group_id: nil, book_id: nil)
    expect([ Post.count, Article.count, PostHashtag.count ]).to eq([ 0, 0, 0 ])
    expect(result.excerpt).to eq("")
  end

  it "null と空のブロックを空に整え、題名の改行と前後の空白も整える" do
    result = save_new(title: " 題\n名　", blocks: [ paragraph(" "), { "type" => "list", "items" => [ "", " 本文 " ] } ])
    expect(result).to have_attributes(title: "題 名", blocks: [ { "type" => "list", "items" => [ "本文" ] } ])
    expect(save_new(title: nil, blocks: nil)).to have_attributes(title: "", blocks: [])
  end

  [ [ { title: "a" * 101 }, "title", "題名は100文字以内で入力してください" ],
    [ { title: 1 }, "title", "題名を入力してください" ],
    [ { blocks: [ { "type" => "paragraph", "text" => "😀" * 10_001 } ] }, "blocks", "本文は10,000文字以内で入力してください" ],
    [ { blocks: Array.new(101) { { "type" => "paragraph", "text" => "" } } }, "blocks", "ブロックは100個までです" ],
    [ { blocks: [ { "type" => "heading", "text" => "a" * 101 } ] }, "blocks.0", "見出しは100文字以内で入力してください" ],
    [ { blocks: [ { "type" => "list", "items" => [ "a" ] * 31 } ] }, "blocks.0", "箇条書きの項目は30個までです" ],
    [ { blocks: [ { "type" => "image", "caption" => "a" * 101 } ] }, "blocks.0", "画像の説明は100文字以内で入力してください" ],
    [ { blocks: {} }, "blocks", "記事の内容が正しくありません" ] ].each do |attributes, field, message|
    %i[create update].each do |operation|
      it "#{operation} でも #{message}" do
        draft = create(:article_draft, user: user) if operation == :update
        before = draft&.attributes
        expect(TemporaryImage).not_to receive(:copy)
        errors = validation_errors { operation == :create ? save_new(**attributes) : save_draft(draft, **attributes) }
        expect(errors).to eq([ field_error(field, message) ])
        expect(draft.reload.attributes).to eq(before) if draft
      end
    end
  end

  it "題名100・本文10000・ブロック100・項目30・見出し100・説明100・画像10は通る" do
    blocks = [ { "type" => "heading", "text" => "😀" * 100 }, { "type" => "list", "items" => [ "a" ] * 30 } ]
    blocks += Array.new(10) { |i| image_block("tmp/#{user.id}/#{i.to_s.rjust(32, 'a')}.webp", "a" * 100) }
    blocks += Array.new(87) { paragraph("a") }
    blocks << paragraph("😀" * (10_000 - 100 - 30 - 1000 - 87))
    result = save_new(title: "😀" * 100, blocks: blocks)
    expect(result.blocks.size).to eq(100)
    expect(ArticleBlocks.char_count(result.blocks)).to eq(10_000)
    expect(result.image_keys.size).to eq(10)
  end

  it "11枚は空を除く前に数える" do
    errors = validation_errors { save_new(blocks: Array.new(11) { |i| image_block(tmp_image_key(user, i.to_s)) }) }
    expect(errors).to include(field_error("blocks", "記事の中の画像は10枚までです"))
  end

  it "19件から20件目は通る。ほかの利用者の20件は数えない" do
    create_list(:article_draft, 19, user: user)
    create_list(:article_draft, 20)
    expect { save_new }.to change { ArticleDraft.where(user: user).count }.from(19).to(20)
  end

  it "21件目は409で S3 を呼ばない。20件あっても既存の保存はできる" do
    drafts = create_list(:article_draft, 20, user: user)
    expect(TemporaryImage).not_to receive(:copy)
    expect_api_error("DRAFT_LIMIT_REACHED") { save_new(header_image_key: tmp_image_key(user)) }
    expect(save_draft(drafts.first, title: "変更").title).to eq("変更")
    expect(ArticleDraft.where(user: user).count).to eq(20)
  end

  it "本404・グループ409・入力422・件数409の順で S3 より先に断る" do
    create_list(:article_draft, 20, user: user)
    expect(TemporaryImage).not_to receive(:copy)
    expect_api_error("BOOK_NOT_FOUND") { save_new(book_id: 0, group_id: 0, title: 1) }
    expect_api_error("NOT_GROUP_MEMBER") { save_new(group_id: 0, title: 1) }
    expect(validation_errors { save_new(title: 1) }).to eq([ field_error("title", "題名を入力してください") ])
  end

  it "画像をトランザクション外で drafts/本人ID へ写す" do
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      expect(ActiveRecord::Base.connection.open_transactions).to eq(0)
      expect(kwargs.fetch(:directory)).to eq("drafts/#{user.id}")
      original.call(*args, **kwargs)
    end
    result = save_new(header_image_key: tmp_image_key(user), blocks: [ image_block(tmp_image_key(user, "b")) ])
    expect(result.image_keys.size).to eq(2)
    expect(result.image_keys).to all(start_with("drafts/#{user.id}/"))
    expect(scheduled_s3_keys).to be_empty
  end

  it "抜けたグループのまま保存できるが、抜けた別グループには変えられない" do
    first, second = create_list(:group, 2)
    draft = create(:article_draft, user: user, group: first)
    expect(save_draft(draft, group_id: first.id, title: "変更")).to have_attributes(group_id: first.id, title: "変更")
    expect_api_error("NOT_GROUP_MEMBER") { save_draft(draft, group_id: second.id) }
    expect(draft.reload.group_id).to eq(first.id)
    expect(save_draft(draft, group_id: nil).group_id).to be_nil
  end

  %i[create update].each do |operation|
    it "#{operation} で画像のコピー中にグループが消えても409で、コピーだけ消す" do
      group = create(:group)
      create(:group_membership, group: group, user: user)
      draft = create(:article_draft, user: user) if operation == :update
      allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
        original.call(*args, **kwargs).tap { GroupDeletionService.call(owner: group.owner, group_id: group.id) }
      end
      attributes = { group_id: group.id, header_image_key: tmp_image_key(user) }
      expect_api_error("NOT_GROUP_MEMBER") do
        operation == :create ? save_new(**attributes) : save_draft(draft, **attributes)
      end
      expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
      expect(s3_copies.size).to eq(1)
      expect(draft.reload.group_id).to be_nil if draft
    end
  end

  it "同じ中身でも updated_at は進み、送らない値と created_at は変わらない" do
    draft = draft_with_images(user: user, group: create(:group), book: create(:book), updated_at: 1.hour.ago)
    before = draft.attributes
    freeze_time do
      result = save_draft(draft, title: draft.title)
      expect(result.updated_at).to eq(Time.current)
      expect(result.attributes.except("updated_at")).to eq(before.except("updated_at"))
    end
    expect(s3_copies).to be_empty
    expect(scheduled_s3_keys).to be_empty
  end

  it "null で題名・本文・見出し画像・グループ・本を外し、外れた画像だけ消す" do
    draft = draft_with_images(user: user, group: create(:group), book: create(:book))
    keys = draft.image_keys
    result = save_draft(draft, title: nil, blocks: nil, header_image_key: nil, group_id: nil, book_id: nil)
    expect(result).to have_attributes(title: "", blocks: [], header_image_key: nil, group_id: nil, book_id: nil)
    expect(scheduled_s3_keys).to contain_exactly(*keys)
    expect(s3_copies).to be_empty
  end

  it "残す画像は写さず、外した画像だけ削除予約" do
    draft = draft_with_images(user: user)
    result = save_draft(draft, header_image_key: nil, blocks: draft.blocks)
    expect(result.blocks).to eq(draft.blocks)
    expect(scheduled_s3_keys).to eq([ draft.header_image_key ])
    expect(s3_copies).to be_empty
  end

  %i[create update].each do |operation|
    it "#{operation} で自分の別の下書きの画像は使えない" do
      other = draft_with_images(user: user)
      draft = create(:article_draft, user: user) if operation == :update
      errors = validation_errors do
        attributes = { header_image_key: other.header_image_key, blocks: [ image_block(other.image_keys.last) ] }
        operation == :create ? save_new(**attributes) : save_draft(draft, **attributes)
      end
      expect(errors).to eq([ field_error("headerImageKey", missing_image_message), field_error("blocks.0", missing_image_message) ])
      expect(s3_copies).to be_empty
      expect(scheduled_s3_keys).to be_empty
    end
  end

  it "他人と存在しない下書きは本や入力より先に404" do
    draft = create(:article_draft)
    expect_api_error("DRAFT_NOT_FOUND") { save_draft(draft, book_id: 0, title: 1) }
    expect_api_error("DRAFT_NOT_FOUND") { ArticleDraftSaver.update(user: user, draft_id: 0, attributes: {}) }
    expect(draft.reload.title).to eq("下書きの題名")
  end

  it "確定に失敗すれば旧画像と行は残り、新しいコピーだけ消す" do
    draft = draft_with_images(user: user)
    before = draft.attributes
    allow_any_instance_of(ArticleDraft).to receive(:save!).and_raise("保存失敗")
    expect { save_draft(draft, header_image_key: tmp_image_key(user)) }.to raise_error(RuntimeError, "保存失敗")
    expect(draft.reload.attributes).to eq(before)
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
    expect(s3_copies.size).to eq(1)
  end

  it "作成はグループ・usersの順にロックし、READ COMMITTED を一番外で使う" do
    group = create(:group, owner: user)
    queries = recorded_sql { save_new(group_id: group.id) }
    group_lock = queries.index { |sql| sql.match?(/FROM `groups`.*FOR SHARE/m) }
    user_lock = queries.index { |sql| sql.match?(AccountDeletionHelpers::USERS_LOCK) }
    insert = queries.index { |sql| sql.start_with?("INSERT INTO `article_drafts`") }
    expect([ group_lock, user_lock, insert ]).to all(be_present)
    expect(group_lock).to be < user_lock
    expect(user_lock).to be < insert
    expect(queries.grep(/ISOLATION LEVEL READ COMMITTED/i).size).to eq(1)
    expect(queries.grep(/\ABEGIN/i).size).to eq(1)
  end

  it "同じグループを送ってもグループ・下書きの順にロックし READ COMMITTED で保存" do
    group = create(:group)
    draft = create(:article_draft, user: user, group: group)
    queries = recorded_sql { save_draft(draft, group_id: group.id) }
    group_lock = queries.index { |sql| sql.match?(/FROM `groups`.*FOR SHARE/m) }
    draft_lock = queries.index { |sql| sql.match?(/FROM `article_drafts`.*FOR UPDATE/m) }
    expect([ group_lock, draft_lock ]).to all(be_present)
    expect(group_lock).to be < draft_lock
    expect(queries.grep(/ISOLATION LEVEL READ COMMITTED/i).size).to eq(1)
  end

  it "作成のコピー中に退会したら401で、コピーだけ削除予約" do
    user
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap { AccountDeletionService.call(user: user) }
    end
    expect_api_error("UNAUTHENTICATED") { save_new(header_image_key: tmp_image_key(user)) }
    expect_user_gone(user.id)
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
    expect(s3_copies.size).to eq(1)
  end

  it "同じグループの保存中にグループが消えたら、ロック後のNULLと比べて409" do
    group = create(:group)
    draft = create(:article_draft, user: user, group: group)
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap { GroupDeletionService.call(owner: group.owner, group_id: group.id) }
    end
    expect_api_error("NOT_GROUP_MEMBER") do
      save_draft(draft, group_id: group.id, header_image_key: tmp_image_key(user))
    end
    expect(draft.reload.group_id).to be_nil
    expect(draft.header_image_key).to be_nil
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
  end

  it "作成のコピー中にグループを抜けたら、ロック後に409を返す" do
    group = create(:group)
    membership = create(:group_membership, group: group, user: user)
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap { membership.destroy! }
    end
    expect_api_error("NOT_GROUP_MEMBER") { save_new(group_id: group.id, header_image_key: tmp_image_key(user)) }
    expect(ArticleDraft.where(user: user)).to be_empty
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
  end

  it "コピー中に別タブが外した画像は、キャッシュがあってもロック後に422" do
    draft = draft_with_images(user: user)
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap do
        on_another_connection { ArticleDraft.where(id: draft.id).update_all(blocks: [ paragraph("別タブ") ]) }
      end
    end
    ArticleDraft.cache do
      errors = validation_errors { save_draft(draft, header_image_key: tmp_image_key(user), blocks: draft.blocks) }
      expect(errors).to eq([ field_error("blocks.1", missing_image_message) ])
    end
    expect(draft.reload.blocks).to eq([ paragraph("別タブ") ])
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
  end
end
