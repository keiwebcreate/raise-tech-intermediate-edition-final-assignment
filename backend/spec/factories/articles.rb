FactoryBot.define do
  factory :article, class: "Article" do
    association :post, post_type: "article", content: nil, strategy: :build
    title { "記事の題名" }
    blocks { [ { "type" => "paragraph", "text" => "記事の本文" } ] }
    created_at { post.created_at || Time.current }
  end
end
