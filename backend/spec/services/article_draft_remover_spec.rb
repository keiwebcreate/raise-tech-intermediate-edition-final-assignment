require "rails_helper"

RSpec.describe "ArticleDraftRemover" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }

  it "見出しと文中の全画像を1回ずつ予約し、ほかの下書きは残す" do
    draft = draft_with_images(user: user)
    other = create(:article_draft, user: user, header_image_key: draft_key(user, "other"))
    expect { ArticleDraftRemover.call(user: user, draft_id: draft.id) }.to change(ArticleDraft, :count).by(-1)
    expect(scheduled_s3_keys).to contain_exactly(*draft.image_keys)
    expect(other.reload.header_image_key).to eq(draft_key(user, "other"))
  end

  it "画像がなければ削除の仕事は予約しない" do
    draft = create(:article_draft, user: user)
    ArticleDraftRemover.call(user: user, draft_id: draft.id)
    expect(ArticleDraft.exists?(draft.id)).to be(false)
    expect(scheduled_s3_keys).to be_empty
  end

  it "他人・存在しない下書きは404で何も消さない" do
    draft = draft_with_images(user: create(:user))
    [ draft.id, 0 ].each do |id|
      expect_api_error("DRAFT_NOT_FOUND") { ArticleDraftRemover.call(user: user, draft_id: id) }
    end
    expect(ArticleDraft.exists?(draft.id)).to be(true)
    expect(scheduled_s3_keys).to be_empty
  end

  it "行を消した直後の失敗で行も画像も残る" do
    draft = draft_with_images(user: user)
    before = draft.attributes
    hook = sql_hook(/\ADELETE FROM `article_drafts`/, on: :finish) { raise "削除失敗" }
    expect do
      with_sql_hook(hook) { ArticleDraftRemover.call(user: user, draft_id: draft.id) }
    end.to raise_error(RuntimeError, /削除失敗/)
    expect(hook.count).to eq(1)
    expect(draft.reload.attributes).to eq(before)
    expect(scheduled_s3_keys).to be_empty
  end
end
