# #120 PR A 専用。未実装の定数は、例を実行するときだけ参照する。
module ArticleHelpers
  include GroupPostsHelpers
  include AccountDeletionHelpers

  def paragraph(text = "本文")
    { "type" => "paragraph", "text" => text }
  end

  def image_block(key, caption = "")
    { "type" => "image", "imageKey" => key, "caption" => caption }
  end

  def article_post(user: create(:user), **attributes)
    # posts の DB 制約は既に記事を許す。モデルの未実装で後続の検証を隠さない。
    build(:post, user: user, post_type: "article", content: nil, **attributes).tap { |post| post.save!(validate: false) }
  end

  def published_article(user: create(:user), post_attributes: {}, **attributes)
    create(:article, post: article_post(user: user, **post_attributes), **attributes)
  end

  def article_attributes(**attributes)
    { title: "題名", blocks: [ paragraph ], **attributes }
  end

  def input_for(user:, current: nil, **attributes)
    ArticleInput.new(user: user, attributes: attributes, required: true, current: current)
  end

  def validation_errors
    error = nil
    expect { yield }.to raise_error(ApiError) { |caught| error = caught }
    expect(error.code).to eq("VALIDATION_ERROR")
    expect(error.status).to eq(:unprocessable_content)
    error.errors.map(&:stringify_keys)
  end

  def field_error(field, message)
    { "field" => field, "message" => message }
  end

  def missing_image_message
    "画像・動画が見つかりません。選び直してください"
  end

  def expect_article_card(json, article)
    header_url = a_string_including(article.header_image_key, "X-Amz-Expires=3600") if article.header_image_key
    expect(json.fetch("article")).to match(
      "title" => article.title, "headerImageUrl" => header_url,
      "excerpt" => article.excerpt, "readingMinutes" => article.reading_minutes
    )
    expect(json).to include("type" => "article", "content" => nil, "media" => [], "event" => nil)
    expect(json.fetch("article")).not_to have_key("blocks")
  end

  def expect_no_article_body_sql(queries)
    selects = queries.grep(/\ASELECT/i).select { |sql| sql.match?(/\barticles\b/) }
    expect(selects).not_to be_empty
    selects.each do |sql|
      projection = sql.split(/\bFROM\b/i).first
      expect(projection).not_to match(/\bblocks\b|`?articles`?\.\*|\ASELECT\s+\*/i)
    end
  end
end

# S3ObjectsDeleteJob は実際の COMMIT 後に予約される。予約を検証する例は外側の
# fixture transaction を外し、その例で新しく作った利用者とタグだけ片付ける。
RSpec.shared_context "記事の確定と後始末（PR A）" do
  self.use_transactional_tests = false
  before do
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear
    @article_existing_user_ids = User.ids
    @article_existing_book_ids = Book.ids
    @article_existing_hashtag_ids = Hashtag.ids
  end
  after do
    cleanup_accounts(User.ids - @article_existing_user_ids)
    Book.where.not(id: @article_existing_book_ids).delete_all
    Hashtag.where.not(id: @article_existing_hashtag_ids).delete_all
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear
  end
end
