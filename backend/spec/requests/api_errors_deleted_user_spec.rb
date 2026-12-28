require "rails_helper"

# 退会した人の、別のタブからの操作（docs/plan/107-account-deletion-api.md の「受け渡しの形」5）。
# 認証のあと・保存の前に、別の接続で行を消して、外部キーの失敗（InvalidForeignKey）を起こす。
# 別の接続で消すので、リクエストのクエリキャッシュには古い「本人がいる」が残る。仕様書（OpenAPI）には入れない
RSpec.describe "保存の直前にいなくなった本人（InvalidForeignKey）", type: :request, openapi: false do
  include AccountDeletionHelpers
  self.use_transactional_tests = false

  before do
    @baseline = table_counts
    @user_ids = []
    @book_ids = []
    @scheduled = []
    @copied = []
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| @scheduled.concat(keys) }
  end

  after do
    cleanup_accounts(@user_ids)
    Book.where(id: @book_ids).delete_all
    expect(table_counts).to eq(@baseline)
  end

  let(:unauthenticated) do
    { "code" => "UNAUTHENTICATED", "message" => "ログインの有効期限が切れました。もう一度ログインしてください",
      "errors" => [] }
  end

  def person
    create(:user).tap { |user| @user_ids << user.id }
  end

  def book
    create(:book).tap { |row| @book_ids << row.id }
  end

  # 画像を写すとき（保存のトランザクションの前）に、ブロックを別の接続で実行する
  def while_copying
    allow(MediaStorage).to receive(:copy) do |to:, **|
      @copied << to
      on_another_connection { yield }
    end
  end

  def expect_copies_cleaned_up
    expect(@copied.size).to eq(1)
    expect(@scheduled).to eq(@copied)
  end

  it "投稿の途中でいなくなったら 401 で、写した画像は消す予約にする" do
    user = person
    while_copying { User.where(id: user.id).delete_all }
    sign_in(user)

    post "/api/posts", params: { type: "normal", content: "本文", media: [ tmp_image_key(user) ] }, as: :json

    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body).to eq(unauthenticated)
    expect(Post.where(user_id: user.id)).to be_empty
    expect_copies_cleaned_up
  end

  it "表紙の保存の途中でいなくなったら 401 で、写した画像は消す予約にする" do
    user = person
    target = book
    while_copying { User.where(id: user.id).delete_all }
    sign_in(user)

    put "/api/bookshelf/#{target.id}",
        params: { status: "reading", rating: nil, review: nil, isPublic: true, coverKey: tmp_image_key(user) },
        as: :json

    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body).to eq(unauthenticated)
    expect(BookshelfEntry.where(user_id: user.id)).to be_empty
    expect_copies_cleaned_up
  end

  it "アイコンの保存の途中でいなくなったら 401 で、写した画像は消す予約にする" do
    user = person
    while_copying { User.where(id: user.id).delete_all }
    sign_in(user)

    patch "/api/users/me", params: { iconKey: tmp_image_key(user) }, as: :json

    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body).to eq(unauthenticated)
    expect_copies_cleaned_up
  end

  it "本人がいれば、外部キーの失敗は今までどおり 500 で、ログには例外の名前と場所だけを出す" do
    user = person
    target = book
    # 本人ではなく、付ける本が消える
    while_copying { Book.where(id: target.id).delete_all }
    sign_in(user)

    log = capture_info_log do
      post "/api/posts",
           params: { type: "normal", content: "秘密の本文", bookId: target.id, media: [ tmp_image_key(user) ] },
           as: :json
    end

    expect(response).to have_http_status(:internal_server_error)
    expect(response.parsed_body["code"]).to eq("INTERNAL_ERROR")
    expect(log).to include("ActiveRecord::InvalidForeignKey")
    expect(log + response.body.dup.force_encoding(Encoding::UTF_8)).not_to include("秘密の本文", user.email)
    expect(User.where(id: user.id)).to exist
    expect_copies_cleaned_up
  end

  it "ログインの要らない API の外部キーの失敗は、500 のまま" do
    allow(UserRegistration).to receive(:call).and_raise(ActiveRecord::InvalidForeignKey, "テスト")

    post "/api/auth/signup",
         params: { email: "fk@example.com", password: "password123", username: "fk_user", displayName: "外" },
         as: :json

    expect(response).to have_http_status(:internal_server_error)
    expect(response.parsed_body["code"]).to eq("INTERNAL_ERROR")
  end
end
