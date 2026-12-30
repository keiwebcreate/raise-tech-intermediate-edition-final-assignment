require "rails_helper"

RSpec.describe "下書きの保存 API", type: :request do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  let(:draft) { create(:article_draft, user: user) }
  before { sign_in(user) }

  def save_draft(id = draft.id, **attributes)
    patch "/api/articles/drafts/#{id}", params: attributes, as: :json
  end

  it "画像・本文・グループ・本を保存して正確な200を返す" do
    freeze_time do
      group = create(:group, owner: user)
      book = create(:book)
      save_draft(title: "変更", headerImageKey: tmp_image_key(user), blocks: [ paragraph, image_block(tmp_image_key(user, "b")) ],
                 groupId: group.id, bookId: book.id)
      expect(response).to have_http_status(:ok)
      expect_draft_json(response.parsed_body, draft.reload)
      expect(draft).to have_attributes(title: "変更", group_id: group.id, book_id: book.id)
    end
  end

  it "null で全項目を空にできる" do
    draft.update!(header_image_key: draft_key(user), group: create(:group), book: create(:book))
    save_draft(title: nil, headerImageKey: nil, blocks: nil, groupId: nil, bookId: nil)
    expect(response).to have_http_status(:ok)
    expect_draft_json(response.parsed_body, draft.reload)
    expect(draft).to have_attributes(title: "", blocks: [], header_image_key: nil, group_id: nil, book_id: nil)
  end

  it "送らない項目は保ち、同じ中身でも保存時刻は進む", openapi: false do
    draft.update!(updated_at: 1.hour.ago)
    before = draft.attributes
    freeze_time do
      save_draft
      expect(response).to have_http_status(:ok)
      expect(draft.reload.updated_at).to eq(Time.current)
      expect(draft.attributes.except("updated_at")).to eq(before.except("updated_at"))
    end
  end

  [ [ { bookId: 0, groupId: 0, title: 1 }, :not_found, "BOOK_NOT_FOUND", "この本は見つかりません" ],
    [ { groupId: 0, title: 1 }, :conflict, "NOT_GROUP_MEMBER", "このグループには投稿できません" ] ].each do |attributes, status, code, message|
    it "#{code} の文言と優先順位" do
      save_draft(**attributes)
      expect_draft_error(status, code, message)
      expect(draft.reload.title).to eq("下書きの題名")
    end
  end

  it "題名の超過は422" do
    save_draft(title: "あ" * 101)
    expect_draft_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                       [ field_error("title", "題名は100文字以内で入力してください") ])
    expect(draft.reload.title).to eq("下書きの題名")
  end

  it "imageUrl を送り返すと元の番号の422", openapi: false do
    save_draft(blocks: [ paragraph(""), image_block(tmp_image_key(user)).merge("imageUrl" => "https://example.test/x") ])
    expect_draft_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                       [ field_error("blocks.1", "記事の内容が正しくありません") ])
  end

  %w[他人 グループ管理者 存在しない].each do |kind|
    it "#{kind}は本や入力より先に404", openapi: (kind == "存在しない" ? {} : false) do
      group = kind == "グループ管理者" ? create(:group, owner: user) : create(:group)
      other = create(:article_draft, group: group)
      save_draft(kind == "存在しない" ? 0 : other.id, bookId: 0, title: 1)
      expect_draft_error(:not_found, "DRAFT_NOT_FOUND", "この下書きは見つかりません")
      expect(other.reload.title).to eq("下書きの題名")
    end
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    save_draft(0)
    expect_draft_error(:unauthorized, "UNAUTHENTICATED", "ログインの有効期限が切れました。もう一度ログインしてください")
  end
end
