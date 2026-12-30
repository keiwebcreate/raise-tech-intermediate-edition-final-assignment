require "rails_helper"

RSpec.describe "表紙への動画キーの拒否", type: :request, openapi: false do
  it "自分の一時mp4キーでも422で、表紙もS3も変えない" do
    user = create(:user)
    entry = create(:bookshelf_entry, user: user, cover_image_key: "covers/keep.webp")
    sign_in(user)
    put "/api/bookshelf/#{entry.book_id}", params: { status: "reading", isPublic: true, coverKey: tmp_video_key(user) }, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to include("code" => "VALIDATION_ERROR",
      "errors" => [ { "field" => "coverKey", "message" => "画像・動画が見つかりません。選び直してください" } ])
    expect(entry.reload.cover_image_key).to eq("covers/keep.webp")
    expect(MediaStorage.client.api_requests).to be_empty
  end
end

# 本棚の記録に表紙を付ける・変える・外す（BK-09。book.md 5.8・8.3）
RSpec.describe "本棚の API：表紙", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  let(:tmp_key) { tmp_key_of(user) }

  before { sign_in(user) }

  def tmp_key_of(owner, name = "a" * 32)
    "tmp/#{owner.id}/#{name}.webp"
  end

  def save(**params)
    put "/api/bookshelf/#{book.id}", params: { status: "reading", isPublic: true }.merge(params), as: :json
  end

  def entry_with_cover(key = "covers/old.webp", owner: user, **attributes)
    create(:bookshelf_entry, user: owner, book: book, cover_image_key: key, **attributes)
  end

  def copies
    MediaStorage.client.api_requests.select { |request| request[:operation_name] == :copy_object }
  end

  def expect_cover_error
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["errors"])
      .to eq([ { "field" => "coverKey", "message" => "画像・動画が見つかりません。選び直してください" } ])
  end

  describe "付ける・変える" do
    it "一時置き場から covers/ へ写して付け、期限付き URL を返す" do
      save(coverKey: tmp_key)

      expect(response).to have_http_status(:ok)
      key = BookshelfEntry.sole.cover_image_key
      expect(key).to match(%r{\Acovers/[0-9a-f]{32}\.webp\z})
      expect(copies.map { |request| request[:params].slice(:copy_source, :key) })
        .to eq([ { copy_source: "hontomo-test/#{tmp_key}", key: key } ])
      expect(response.parsed_body["coverUrl"]).to include(key, "X-Amz-Expires=3600")
    end

    it "差し替えると、前のファイルを消す仕事を予約する", openapi: false do
      entry = entry_with_cover

      expect { save(coverKey: tmp_key) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ "covers/old.webp" ])

      expect(entry.reload.cover_image_key).not_to eq("covers/old.webp")
    end

    it "coverKey を送らなければ、そのまま", openapi: false do
      entry = entry_with_cover

      expect { save(status: "read") }.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(entry.reload.cover_image_key).to eq("covers/old.webp")
      expect(copies).to be_empty
    end

    it "今の表紙のキーを送っても、そのまま", openapi: false do
      entry = entry_with_cover

      expect { save(coverKey: "covers/old.webp") }.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(response).to have_http_status(:ok)
      expect(entry.reload.cover_image_key).to eq("covers/old.webp")
      expect(copies).to be_empty
    end

    it "null を送ると外して、前のファイルを消す仕事を予約する", openapi: false do
      entry = entry_with_cover

      expect { save(coverKey: nil) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ "covers/old.webp" ])

      expect(entry.reload.cover_image_key).to be_nil
      expect(response.parsed_body["coverUrl"]).to be_nil
    end
  end

  describe "断る" do
    it "他人の一時置き場・「..」入り・ほかの場所・数は 422（何も写さない）" do
      other = create(:user)
      others_entry = create(:bookshelf_entry, book: create(:book), cover_image_key: "covers/others.webp")
      bad_keys = [ tmp_key_of(other), "tmp/#{user.id}/../#{other.id}/#{'a' * 32}.webp",
                   "#{tmp_key}\n.png", "tmp/#{user.id}/a.webp", others_entry.cover_image_key, "", 1 ]

      # 同じ要求を繰り返すので、N+1 の見張りは止める（毎回のログインの確かめを、N+1 と取り違える）
      Prosopite.pause do
        bad_keys.each do |key|
          save(coverKey: key)

          expect_cover_error
        end
      end
      expect(BookshelfEntry.where(user_id: user.id)).to be_empty
      expect(copies).to be_empty
    end

    it "一時置き場にファイルがなければ 422（記録は変えない）", openapi: false do
      entry = entry_with_cover
      MediaStorage.client.stub_responses(:copy_object, "NoSuchKey")

      expect { save(status: "read", coverKey: tmp_key) }.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect_cover_error
      expect(entry.reload).to have_attributes(status: "reading", cover_image_key: "covers/old.webp")
    end

    it "ほかの項目が誤りなら、写さずに 422", openapi: false do
      save(status: "finished", coverKey: tmp_key)

      expect(response).to have_http_status(:unprocessable_content)
      expect(copies).to be_empty
    end

    it "保存に失敗したら、写したファイルを消す仕事を予約する", openapi: false do
      allow(BookshelfEntry).to receive(:find_or_initialize_by).and_wrap_original do |original, *args|
        original.call(*args).tap do |entry|
          allow(entry).to receive(:save!).and_raise(ActiveRecord::StatementInvalid, "テスト")
        end
      end

      expect { save(coverKey: tmp_key) }.to have_enqueued_job(S3ObjectsDeleteJob)

      expect(response).to have_http_status(:internal_server_error)
      expect(ActiveJob::Base.queue_adapter.enqueued_jobs.sole["arguments"])
        .to eq([ [ copies.sole[:params][:key] ] ])
    end

    it "同時に同じ本が入れられたときも、写すのは1回で、前の表紙は消す", openapi: false do
      entry_with_cover
      # 先に探したときはなかった（直後にほかの要求が作った）ことにする
      allow(BookshelfEntry).to receive(:find_or_initialize_by)
        .and_return(BookshelfEntry.new(user_id: user.id, book_id: book.id))

      expect { save(coverKey: tmp_key) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ "covers/old.webp" ])

      expect(response).to have_http_status(:ok)
      expect(copies.size).to eq(1)
      expect(BookshelfEntry.sole.cover_image_key).to eq(copies.sole[:params][:key])
    end
  end

  describe "本棚から外す" do
    it "表紙のファイルを消す仕事を予約する", openapi: false do
      entry_with_cover

      expect { delete "/api/bookshelf/#{book.id}" }
        .to have_enqueued_job(S3ObjectsDeleteJob).with([ "covers/old.webp" ])

      expect(response).to have_http_status(:no_content)
    end

    it "表紙がなければ予約しない", openapi: false do
      create(:bookshelf_entry, user: user, book: book)

      expect { delete "/api/bookshelf/#{book.id}" }.not_to have_enqueued_job(S3ObjectsDeleteJob)
    end

    it "先にほかの操作で外されていたら、記録の 404（book.md 8.3）", openapi: false do
      create(:bookshelf_entry, user: user, book: book)
      # 探した直後・ロックする前に、別の操作が同じ記録を消した状態を作る
      allow(BookshelfEntry).to receive(:find_by).and_wrap_original do |original, *args|
        original.call(*args).tap { |entry| entry&.delete }
      end

      delete "/api/bookshelf/#{book.id}"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOKSHELF_ENTRY_NOT_FOUND")
    end
  end

  describe "出す所（N-25）" do
    it "自分の本棚の一覧と、本のページの自分の記録に coverUrl が入る", openapi: false do
      entry_with_cover(is_public: false)

      get "/api/users/#{user.username}/bookshelf"
      expect(response.parsed_body["items"].sole["coverUrl"]).to include("covers/old.webp")

      get "/api/books/#{book.id}"
      expect(response.parsed_body["myEntry"]["coverUrl"]).to include("covers/old.webp")
    end

    it "他人の「自分だけ」の記録の表紙は、どこにも出ない", openapi: false do
      owner = create(:user)
      entry_with_cover("covers/secret.webp", owner: owner, is_public: false, review: "秘密の感想")

      paths = [ "/api/users/#{owner.username}/bookshelf", "/api/books/#{book.id}", "/api/books/#{book.id}/reviews" ]
      Prosopite.pause do
        paths.each do |path|
          get path

          expect(response).to have_http_status(:ok)
          expect(response.body).not_to include("covers/secret.webp")
        end
      end
    end
  end
end
