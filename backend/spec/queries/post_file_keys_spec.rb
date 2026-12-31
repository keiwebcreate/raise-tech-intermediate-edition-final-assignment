require "rails_helper"

RSpec.describe "PostFileKeys" do
  include ArticleHelpers

  it "投稿の画像・動画と記事の見出し・文中を1回ずつ集め、対象外は除く" do
    article = published_article(header_image_key: "articles/2026/12/header.webp",
                                blocks: [ paragraph, image_block("articles/2026/12/body.webp") ])
    image = create(:post_medium)
    video = create(:post_medium, media_type: "video", s3_key: "posts/2026/12/video.mp4")
    published_article(header_image_key: "articles/2026/12/keep.webp")
    create(:post_medium)
    expect(PostFileKeys.for([ article.post_id, image.post_id, video.post_id ]))
      .to contain_exactly(*article.image_keys, image.s3_key, video.s3_key)
  end

  it "対象なしは空" do
    expect(PostFileKeys.for([])).to eq([])
  end

  it "101記事を100件ずつ読み、すべてのキーを集める" do
    articles = Array.new(101) { |i| published_article(header_image_key: "articles/2026/12/#{i}.webp") }
    keys = nil
    batches = []
    listener = ->(*args) { batches << args.last.fetch(:record_count) if args.last[:class_name] == "Article" }
    ActiveSupport::Notifications.subscribed(listener, "instantiation.active_record") do
      keys = PostFileKeys.for(articles.map(&:post_id))
    end
    expect(keys).to contain_exactly(*articles.map(&:header_image_key))
    expect(batches).to eq([ 100, 1 ])
  end

  # その表を読む SQL ごとの、post_id の条件に入った id（1件だけだと、Rails は IN でなく = にする）
  def post_id_batches(queries, table)
    queries.grep(/FROM `#{table}`/).map do |sql|
      ids = sql[/`post_id` IN \(([^)]*)\)/, 1] || sql[/`post_id` = (\d+)/, 1]
      ids.to_s.split(",").map { |id| Integer(id.strip) }
    end
  end

  it "101件は、投稿の画像・動画も記事も100件以下ずつの条件で読み、すべてのキーを集める", :aggregate_failures do
    user = create(:user)
    first_image = create(:post_medium, post: create(:post, user: user))
    first_article = published_article(user: user, header_image_key: "articles/2026/12/first.webp")
    last_image = create(:post_medium, post: create(:post, user: user))
    last_article = published_article(user: user, header_image_key: "articles/2026/12/last.webp")
    # 間の97件は、ない投稿の番号（条件に入る件数だけを増やす）
    fillers = Array.new(97) { |i| 900_000 + i }
    post_ids = [ first_image.post_id, first_article.post_id, *fillers, last_image.post_id, last_article.post_id ]
    keys = nil

    queries = recorded_sql { keys = PostFileKeys.for(post_ids) }

    expect(keys).to contain_exactly(first_image.s3_key, *first_article.image_keys,
                                    last_image.s3_key, *last_article.image_keys)
    %w[post_media articles].each do |table|
      batches = post_id_batches(queries, table)
      expect(batches.map(&:size)).to all(be <= 100), "#{table} の1回の条件が100件を超える：#{batches.map(&:size)}"
      expect(batches.flatten.uniq).to match_array(post_ids)
    end
  end
end
