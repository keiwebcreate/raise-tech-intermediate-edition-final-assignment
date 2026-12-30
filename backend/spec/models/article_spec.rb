require "rails_helper"

RSpec.describe "Article" do
  include ArticleHelpers

  { 0 => 1, 1 => 1, 500 => 1, 501 => 2, 10_000 => 20 }.each do |count, minutes|
    it "#{count} 文字は #{minutes} 分" do
      expect(Article.new(char_count: count).reading_minutes).to eq(minutes)
    end
  end

  it "保存時に書き出しと文字数を作り、画像キーを順に返す" do
    article = published_article(header_image_key: "articles/2026/12/header.webp",
                                blocks: [ paragraph("あ" * 101), image_block("articles/2026/12/body.webp", "説明") ])
    expect(article.reload).to have_attributes(excerpt: "あ" * 100 + "…", char_count: 103)
    expect(article.image_keys).to eq(%w[articles/2026/12/header.webp articles/2026/12/body.webp])
    expect(article.post.article).to eq(article)
  end

  it "画像なしは空のキーで、article_card は blocks を読まず readonly" do
    article = published_article
    expect(article.image_keys).to eq([])
    card = article.post.reload.article_card
    expect(card).to be_readonly
    expect(card.attributes.keys).to contain_exactly(*%w[id post_id title header_image_key excerpt char_count])
    expect(Post::CARD_ASSOCIATIONS).to include(:article_card)
    expect(Post::CARD_ASSOCIATIONS).not_to include(:article)
  end
end
