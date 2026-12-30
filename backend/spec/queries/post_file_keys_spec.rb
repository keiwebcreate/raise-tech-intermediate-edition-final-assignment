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
end
