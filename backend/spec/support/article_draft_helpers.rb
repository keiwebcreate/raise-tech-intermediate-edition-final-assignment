require_relative "article_helpers"

# #124 専用。まだないクラスには例の実行中だけ触る。
module ArticleDraftHelpers
  include ArticleHelpers

  def draft_key(owner, name = "header")
    "drafts/#{owner.id}/#{name}.webp"
  end

  def draft_with_images(user:, **attributes)
    create(:article_draft, user: user, header_image_key: draft_key(user),
           blocks: [ paragraph, image_block(draft_key(user, "body"), "説明") ], **attributes)
  end

  def expect_draft_error(status, code, message, errors = [])
    expect(response).to have_http_status(status)
    expect(response.parsed_body).to eq("code" => code, "message" => message, "errors" => errors)
  end

  def expect_draft_json(json, draft)
    expect(json.keys).to contain_exactly(*%w[id title headerImage blocks group book createdAt updatedAt])
    expect(json).to include("id" => draft.id, "title" => draft.title,
                           "createdAt" => draft.created_at.iso8601(3), "updatedAt" => draft.updated_at.iso8601(3))
    header = draft.header_image_key && { "key" => draft.header_image_key, "url" => MediaStorage.url(draft.header_image_key) }
    expect(json.fetch("headerImage")).to eq(header)
    expect(json.fetch("blocks")).to eq(ArticleBlockJson.with_urls(draft.blocks))
    expect(json.fetch("group")).to eq(draft.group && group_option(draft.group))
    if draft.book
      expect(json.fetch("book").keys).to contain_exactly(*%w[id title authors publisher publishedYear isbn13 source])
      expect(json.fetch("book")).to include("id" => draft.book_id, "title" => draft.book.title)
    else
      expect(json.fetch("book")).to be_nil
    end
    expect(draft.reload.blocks).to all(satisfy { |block| !block.key?("imageUrl") })
  end
end
