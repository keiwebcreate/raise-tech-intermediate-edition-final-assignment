require "rails_helper"

RSpec.describe "ArticleInput" do
  include ArticleHelpers
  let(:user) { create(:user) }

  def check(**attributes)
    input_for(user: user, **article_attributes(**attributes)).tap(&:validate!)
  end

  describe "記事全体のハッシュタグ上限（#138）" do
    let(:tags) { (1..101).map { |number| "#tag#{number}" } }
    let(:limit_message) { "ハッシュタグは1つの記事に100個までです" }

    it "101種類は blocks の誤り" do
      expect(validation_errors { check(blocks: [ paragraph(tags.join(" ")) ]) })
        .to eq([ field_error("blocks", limit_message) ])
    end

    it "段落・引用・箇条書きに分かれた101種類も合計する" do
      blocks = [ paragraph(tags.first(40).join(" ")),
                 { "type" => "quote", "text" => tags[40, 40].join(" ") },
                 { "type" => "list", "items" => tags.last(21) } ]
      expect(validation_errors { check(blocks: blocks) }).to eq([ field_error("blocks", limit_message) ])
    end

    it "題名の誤り、タグ数の誤りの順で返す" do
      expect(validation_errors { check(title: "", blocks: [ paragraph(tags.join(" ")) ]) })
        .to eq([ field_error("title", "題名を入力してください"), field_error("blocks", limit_message) ])
    end

    it "100種類ちょうどは通る" do
      expect { check(blocks: [ paragraph(tags.first(100).join(" ")) ]) }.not_to raise_error
    end

    it "同じタグ200回と大文字小文字の違いは1種類" do
      expect { check(blocks: [ paragraph(([ "#SF", "#sf" ] * 100).join(" ")) ]) }.not_to raise_error
    end

    it "見出しと画像の説明は100種類に足さない" do
      blocks = [ paragraph(tags.first(100).join(" ")), { "type" => "heading", "text" => "#見出し" },
                 image_block(tmp_image_key(user), "#画像説明") ]
      expect { check(blocks: blocks) }.not_to raise_error
    end

    it "required false は101種類を通す" do
      input = ArticleInput.new(user: user, required: false, attributes: article_attributes(blocks: [ paragraph(tags.join(" ")) ]))
      expect { input.validate! }.not_to raise_error
    end
  end

  it "題名の前後を取り、改行は空白にする" do
    expect(check(title: "　題名\r\n続き\n　").title).to eq("題名 続き")
  end

  it "100文字（空白を除く）は通る" do
    expect(check(title: "　#{'😀' * 100}　").title).to eq("😀" * 100)
  end

  [ nil, "", "　\n", "\u200B\u200D", 1, [], {} ].each do |value|
    it "題名 #{value.inspect} は必須の誤り" do
      expect(validation_errors { check(title: value) }).to eq([ field_error("title", "題名を入力してください") ])
    end
  end

  it "101文字は題名の上限" do
    expect(validation_errors { check(title: "あ" * 101) })
      .to eq([ field_error("title", "題名は100文字以内で入力してください") ])
  end

  [ nil, [], [ { "type" => "image", "imageKey" => "KEY" } ] ].each do |value|
    it "本文 #{value.inspect} は文字の合計が0なら断る" do
      attributes = { title: "題名", blocks: value }
      attributes[:blocks] = [ image_block(tmp_image_key(user)) ] if value.is_a?(Array) && value.any?
      expect(validation_errors { check(**attributes) }).to eq([ field_error("blocks", "本文を入力してください") ])
    end
  end

  it "画像の説明だけに文字があれば公開できる" do
    expect(check(blocks: [ image_block(tmp_image_key(user), "説明") ]).blocks.size).to eq(1)
  end

  it "自分の一時画像と、今の記事にあるキーは使える" do
    current = published_article(user: user, header_image_key: "articles/2026/12/kept.webp")
    input = input_for(user: user, current: current, header_image_key: current.header_image_key,
                      blocks: [ paragraph, image_block(tmp_image_key(user)) ])
    input.validate!
    expect(input.key_fields).to eq(current.header_image_key => "headerImageKey", tmp_image_key(user) => "blocks.1")
  end

  %w[other_tmp posts icons other_article mp4 prefix suffix newline traversal].each do |kind|
    it "#{kind} は見出しにも文中にも使えない" do
      mine = tmp_image_key(user)
      key = case kind
      when "other_tmp" then tmp_image_key(create(:user))
      when "posts" then "posts/2026/12/#{'a' * 32}.webp"
      when "icons" then "icons/#{'a' * 32}.webp"
      when "other_article" then "articles/2026/12/#{'a' * 32}.webp"
      when "mp4" then mine.sub(".webp", ".mp4")
      when "prefix" then "x#{mine}"
      when "suffix" then "#{mine}x"
      when "newline" then "#{mine}\n"
      else "#{mine}/../x"
      end
      expect(validation_errors { check(header_image_key: key, blocks: [ paragraph, image_block(key) ]) })
        .to eq([ field_error("headerImageKey", missing_image_message), field_error("blocks.1", missing_image_message) ])
    end
  end

  it "同じキーは最初だけを使い、空のブロックを除いても元の番号で誤りを返す" do
    key = tmp_image_key(user)
    expect(validation_errors do
      check(header_image_key: key, blocks: [ paragraph(" "), image_block(key), image_block(key) ])
    end).to eq([ field_error("blocks.1", missing_image_message), field_error("blocks.2", missing_image_message) ])
  end

  it "画像同士で重複すると、あとの画像だけが誤り" do
    key = tmp_image_key(user)
    expect(validation_errors { check(blocks: [ paragraph, image_block(key), image_block(key) ]) })
      .to eq([ field_error("blocks.2", missing_image_message) ])
  end

  it "ブロックの既存の誤りを、キーの誤りで上書きしない" do
    expect(validation_errors { check(blocks: [ image_block("wrong", "a" * 101) ]) })
      .to eq([ field_error("blocks.0", "画像の説明は100文字以内で入力してください") ])
  end

  it "題名・見出し画像・全体・個別の順に全部を返す" do
    blocks = [ { "type" => "heading", "text" => "a" * 101 }, paragraph("a" * 10_001),
               { "type" => "quote", "text" => 1 } ]
    expect(validation_errors { check(title: "", header_image_key: "wrong", blocks: blocks) }).to eq([
      field_error("title", "題名を入力してください"), field_error("headerImageKey", missing_image_message),
      field_error("blocks", "本文は10,000文字以内で入力してください"),
      field_error("blocks.0", "見出しは100文字以内で入力してください"),
      field_error("blocks.2", "記事の内容が正しくありません")
    ])
  end

  it "省略は current で検証し、apply は送った欄だけを変更し保存しない" do
    current = published_article(user: user, header_image_key: "articles/2026/12/old.webp")
    old_blocks = current.blocks.deep_dup
    input = input_for(user: user, current: current, title: " 新しい題名 ")
    input.validate!
    expect(input.blocks).to eq(old_blocks)
    expect(input.header_image_key).to eq(current.header_image_key)
    input.apply(current, {})
    expect(current).to have_attributes(title: "新しい題名", blocks: old_blocks,
                                      header_image_key: "articles/2026/12/old.webp")
    expect(current.reload.title).to eq("記事の題名")
  end

  it "apply は画像キーを map で置き換え、明示した null で画像を外せる" do
    current = published_article(user: user, header_image_key: "articles/2026/12/old.webp")
    key = tmp_image_key(user)
    input = input_for(user: user, current: current, header_image_key: nil, blocks: [ paragraph, image_block(key) ])
    input.validate!
    input.apply(current, { key => "articles/2026/12/new.webp" })
    expect(current.header_image_key).to be_nil
    expect(current.blocks).to eq([ paragraph, image_block("articles/2026/12/new.webp") ])
  end

  it "extra_keys は渡されたキーだけを許す" do
    key = "articles/2026/12/extra.webp"
    input = ArticleInput.new(user: user, attributes: article_attributes(header_image_key: key),
                             required: true, extra_keys: [ key ])
    input.validate!
    expect(input.key_fields).to eq(key => "headerImageKey")
  end

  it "共通部品の required false は空を許すが、題名の型は確かめる" do
    input = ArticleInput.new(user: user, attributes: {}, required: false)
    expect { input.validate! }.not_to raise_error
    expect(validation_errors do
      ArticleInput.new(user: user, attributes: { title: 1 }, required: false).validate!
    end).to eq([ field_error("title", "題名を入力してください") ])
  end
end
