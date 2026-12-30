require "rails_helper"

RSpec.describe "アイコンへの動画キーの拒否", type: :request, openapi: false do
  it "自分の一時mp4キーでも422で、アイコンもS3も変えない" do
    user = create(:user, icon_image_key: "icons/keep.webp")
    sign_in(user)
    patch "/api/users/me", params: { iconKey: tmp_video_key(user) }, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to include("code" => "VALIDATION_ERROR",
      "errors" => [ { "field" => "iconKey", "message" => "画像・動画が見つかりません。選び直してください" } ])
    expect(user.reload.icon_image_key).to eq("icons/keep.webp")
    expect(MediaStorage.client.api_requests).to be_empty
  end
end

# プロフィールを直す（profile.md 7.1）
RSpec.describe "ユーザーの API：プロフィールを直す", type: :request do
  let(:user) { create(:user, username: "myself", display_name: "もとの名前", bio: "もとの紹介") }
  let(:tmp_key) { "tmp/#{user.id}/#{'a' * 32}.webp" }

  before { sign_in(user) }

  def update(headers: {}, **params)
    patch "/api/users/me", params: params, headers: headers, as: :json
  end

  def expect_errors(*errors)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["code"]).to eq("VALIDATION_ERROR")
    expect(response.parsed_body["errors"]).to match_array(errors.map { |field, message| { "field" => field, "message" => message } })
    expect(user.reload).to have_attributes(display_name: "もとの名前", bio: "もとの紹介", icon_image_key: nil)
  end

  it "表示名・自己紹介・アイコンを直して、直したあとの UserProfile を返す" do
    create(:follow, follower: user)
    create(:bookshelf_entry, user: user, status: "read")

    update(displayName: "　新しい名前 ", bio: "本が好き\nよろしく\n", iconKey: tmp_key)

    expect(response).to have_http_status(:ok)
    user.reload
    expect(user).to have_attributes(display_name: "新しい名前", bio: "本が好き\nよろしく")
    expect(response.parsed_body).to eq(
      "id" => user.id, "username" => "myself", "displayName" => "新しい名前",
      "iconUrl" => response.parsed_body["iconUrl"], "isMe" => true, "following" => false, "followedBy" => false,
      "bio" => "本が好き\nよろしく", "joinedAt" => user.created_at.iso8601(3),
      "followingCount" => 1, "followerCount" => 0, "readCount" => 1, "draftCount" => 0
    )
    expect(response.parsed_body["iconUrl"]).to include(user.icon_image_key, "X-Amz-Expires=3600")
  end

  it "送った項目だけを変える", openapi: false do
    update(bio: nil)

    expect(user.reload).to have_attributes(display_name: "もとの名前", bio: nil)
    expect(response.parsed_body).to include("displayName" => "もとの名前", "bio" => nil, "iconUrl" => nil)
  end

  it "直したあとのプロフィールにも本人の下書きの数を返す", openapi: false do
    create_list(:article_draft, 2, user: user)
    create(:article_draft)
    update(bio: "変更")
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("draftCount")).to eq(2)
  end

  it "{} は 200 で、何も変えない", openapi: false do
    update

    expect(response).to have_http_status(:ok)
    expect(user.reload).to have_attributes(display_name: "もとの名前", bio: "もとの紹介")
  end

  it "50文字の表示名（絵文字も1文字）と 160文字の自己紹介は通る", openapi: false do
    update(displayName: "📚" * 50, bio: "📚" * 160)

    expect(response).to have_http_status(:ok)
    expect(user.reload).to have_attributes(display_name: "📚" * 50, bio: "📚" * 160)
  end

  {
    "空" => [ "", "表示名を入力してください" ],
    "全角の空白だけ" => [ "　　", "表示名を入力してください" ],
    "null" => [ nil, "表示名を入力してください" ],
    "数" => [ 1, "表示名を入力してください" ],
    "配列" => [ [ "a" ], "表示名を入力してください" ],
    "オブジェクト" => [ { a: "b" }, "表示名を入力してください" ],
    "51文字" => [ "あ" * 51, "表示名は50文字以内で入力してください" ],
    "改行入り" => [ "名\n前", "表示名に使えない文字が含まれています" ]
  }.each do |name, (value, message)|
    it "表示名が#{name}なら 422", openapi: false do
      update(displayName: value)

      expect_errors([ "displayName", message ])
    end
  end

  {
    "161文字" => "あ" * 161, "数" => 1, "配列" => [ "a" ], "真偽値" => false, "オブジェクト" => { a: "b" }
  }.each do |name, value|
    it "自己紹介が#{name}なら 422（黙って消さない）", openapi: false do
      update(bio: value)

      expect_errors([ "bio", "自己紹介は160文字以内で入力してください" ])
    end
  end

  it "他人の一時置き場・covers/・「..」入り・数・配列の iconKey は 422", openapi: false do
    other = create(:user)
    bad_keys = [ "tmp/#{other.id}/#{'a' * 32}.webp", "covers/#{'a' * 32}.webp",
                 "tmp/#{user.id}/../#{other.id}/#{'a' * 32}.webp", "", 1, [ tmp_key ] ]

    # 同じ要求を繰り返すので、N+1 の見張りは止める
    Prosopite.pause do
      bad_keys.each do |key|
        update(iconKey: key)

        expect_errors([ "iconKey", "画像・動画が見つかりません。選び直してください" ])
      end
    end
    expect(MediaStorage.client.api_requests).to be_empty
  end

  it "一時置き場にもうないファイルは 422", openapi: false do
    MediaStorage.client.stub_responses(:copy_object, "NoSuchKey")

    update(iconKey: tmp_key)

    expect_errors([ "iconKey", "画像・動画が見つかりません。選び直してください" ])
  end

  it "いくつも誤りがあれば、まとめて返す" do
    update(displayName: "", bio: "あ" * 161, iconKey: "x")

    expect_errors([ "displayName", "表示名を入力してください" ], [ "bio", "自己紹介は160文字以内で入力してください" ],
                  [ "iconKey", "画像・動画が見つかりません。選び直してください" ])
  end

  it "username と email を送っても変わらない", openapi: false do
    email = user.email

    update(username: "changed", email: "changed@example.com", password: "changedpassword",
           iconImageKey: "icons/x.webp", id: create(:user).id)

    expect(response).to have_http_status(:ok)
    expect(user.reload).to have_attributes(username: "myself", email: email, icon_image_key: nil)
    expect(user.authenticate("password123")).to be_truthy
  end

  it "ほかの人の名前への PATCH は 404 で、変わらない", openapi: false do
    other = create(:user, username: "taro", display_name: "太郎")

    patch "/api/users/taro", params: { displayName: "書き換え" }, as: :json

    expect(response).to have_http_status(:not_found)
    expect(other.reload.display_name).to eq("太郎")
  end

  it "画面とログイン中の利用者が違えば 409 で、プロフィールを変えない" do
    other = create(:user)

    update(displayName: "新しい名前", headers: { "X-User-Id" => other.id.to_s })

    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body).to eq(
      "code" => "USER_CHANGED",
      "message" => "別のアカウントに切り替わっています。ページを読み込み直してください",
      "errors" => []
    )
    expect(user.reload.display_name).to eq("もとの名前")
  end

  [ "", "abc" ].each do |id|
    it "利用者ヘッダーが #{id.inspect} なら 409 で、プロフィールを変えない", openapi: false do
      update(displayName: "新しい名前", headers: { "X-User-Id" => id })

      expect(response).to have_http_status(:conflict)
      expect(user.reload.display_name).to eq("もとの名前")
    end
  end

  it "画面とログイン中の利用者が同じなら、プロフィールを変える", openapi: false do
    update(displayName: "新しい名前", headers: { "X-User-Id" => user.id.to_s })

    expect(response).to have_http_status(:ok)
    expect(user.reload.display_name).to eq("新しい名前")
  end

  it "ログインしていなければ 401" do
    cookies.delete("access_token")

    update(displayName: "新しい名前", headers: { "X-User-Id" => user.id.to_s })

    expect(response).to have_http_status(:unauthorized)
    expect(user.reload.display_name).to eq("もとの名前")
  end
end
