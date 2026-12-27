require "rails_helper"

# API のエラーの例外（detailed-design.md 2.5・11.4）
RSpec.describe ApiError do
  it "項目ごとの誤りは 422 で、errors に項目と文言が入る" do
    error = described_class.validation(field: "status", message: "状態を選んでください")

    expect(error).to have_attributes(status: :unprocessable_content, code: "VALIDATION_ERROR",
                                     message: "入力内容を確認してください")
    expect(error.errors).to eq([ { field: "status", message: "状態を選んでください" } ])
  end

  it "errors を指定しなければ空の並び" do
    expect(described_class.not_found.errors).to eq([])
  end

  {
    bad_request: [ :bad_request, "BAD_REQUEST", "リクエストが正しくありません" ],
    book_not_found: [ :not_found, "BOOK_NOT_FOUND", "この本は見つかりません" ],
    bookshelf_entry_not_found: [ :not_found, "BOOKSHELF_ENTRY_NOT_FOUND", "この記録は見つかりません" ],
    comment_not_found: [ :not_found, "COMMENT_NOT_FOUND", "このコメントは見つかりません" ],
    parent_comment_not_found: [ :not_found, "PARENT_COMMENT_NOT_FOUND", "返信先のコメントは削除されました" ],
    user_not_found: [ :not_found, "USER_NOT_FOUND", "このアカウントは存在しません" ],
    group_not_found: [ :not_found, "GROUP_NOT_FOUND", "このグループは見つかりません" ],
    join_request_not_found: [ :not_found, "JOIN_REQUEST_NOT_FOUND", "この申請は取り下げられました" ],
    group_members_only: [ :conflict, "GROUP_MEMBERS_ONLY", "このグループの投稿はメンバーだけが見られます" ],
    owner_cannot_leave: [ :unprocessable_content, "OWNER_CANNOT_LEAVE", "管理者は退会できません" ],
    book_candidate_expired: [ :conflict, "BOOK_CANDIDATE_EXPIRED", "本の情報の期限が切れました。もう一度検索してください" ],
    book_search_unavailable: [ :service_unavailable, "BOOK_SEARCH_UNAVAILABLE", "今は本を探せません。時間をおいて再度お試しください" ]
  }.each do |name, (status, code, message)|
    it "#{name} は #{code}" do
      expect(described_class.public_send(name)).to have_attributes(status: status, code: code, message: message, errors: [])
    end
  end
end
