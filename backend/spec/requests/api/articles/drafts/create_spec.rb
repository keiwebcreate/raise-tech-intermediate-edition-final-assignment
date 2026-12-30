require "rails_helper"

RSpec.describe "下書きの作成 API", type: :request do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  def submit(**attributes)
    post "/api/articles/drafts", params: { title: "", blocks: [], **attributes }, as: :json
  end

  it "画像・5種類のブロック・グループ・本を付けると正確な ArticleDraft を201で返す" do
    freeze_time do
      group = create(:group, owner: user)
      book = create(:book)
      submit(title: "下書き", headerImageKey: tmp_image_key(user), groupId: group.id, bookId: book.id, blocks: [
        { "type" => "heading", "text" => "見出し" }, paragraph, { "type" => "quote", "text" => "引用" },
        { "type" => "list", "items" => [ "項目" ] }, image_block(tmp_image_key(user, "b"), "説明")
      ])
      expect(response).to have_http_status(:created)
      draft = ArticleDraft.sole
      expect_draft_json(response.parsed_body, draft)
      expect(draft.image_keys).to all(start_with("drafts/#{user.id}/"))
      expect([ Post.count, Article.count, PostHashtag.count ]).to eq([ 0, 0, 0 ])
    end
  end

  it "空の題名と本文でも201で、関連と見出し画像は null" do
    submit
    expect(response).to have_http_status(:created)
    expect_draft_json(response.parsed_body, ArticleDraft.sole)
    expect(response.parsed_body).to include("title" => "", "blocks" => [], "headerImage" => nil, "group" => nil, "book" => nil)
  end

  [ [ { bookId: 0, groupId: 0, title: 1 }, :not_found, "BOOK_NOT_FOUND", "この本は見つかりません" ],
    [ { groupId: 0, title: 1 }, :conflict, "NOT_GROUP_MEMBER", "このグループには投稿できません" ] ].each do |attributes, status, code, message|
    it "#{code} の文言と優先順位" do
      expect(TemporaryImage).not_to receive(:copy)
      submit(**attributes)
      expect_draft_error(status, code, message)
    end
  end

  it "21件目は409で画像を写さない" do
    create_list(:article_draft, 20, user: user)
    expect(TemporaryImage).not_to receive(:copy)
    submit(headerImageKey: tmp_image_key(user))
    expect_draft_error(:conflict, "DRAFT_LIMIT_REACHED", "下書きは20件までです。いらない下書きを削除してください")
    expect(ArticleDraft.where(user: user).count).to eq(20)
  end

  it "題名の超過は422" do
    submit(title: "あ" * 101)
    expect_draft_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                       [ field_error("title", "題名は100文字以内で入力してください") ])
  end

  it "複数の誤りは欄と元の番号の順で全部返す", openapi: false do
    submit(title: 1, headerImageKey: "wrong", blocks: [ paragraph(""), { "type" => "quote", "text" => 1 } ])
    expect_draft_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください", [
      field_error("title", "題名を入力してください"), field_error("headerImageKey", missing_image_message),
      field_error("blocks.1", "記事の内容が正しくありません")
    ])
  end

  it "他人の画像キーを断る", openapi: false do
    submit(headerImageKey: tmp_image_key(create(:user)))
    expect_draft_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                       [ field_error("headerImageKey", missing_image_message) ])
    expect(s3_copies).to be_empty
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    submit
    expect_draft_error(:unauthorized, "UNAUTHENTICATED", "ログインの有効期限が切れました。もう一度ログインしてください")
  end
end
