FactoryBot.define do
  factory :article_draft, class: "ArticleDraft" do
    user
    title { "下書きの題名" }
    blocks { [ { "type" => "paragraph", "text" => "下書きの本文" } ] }
  end
end
