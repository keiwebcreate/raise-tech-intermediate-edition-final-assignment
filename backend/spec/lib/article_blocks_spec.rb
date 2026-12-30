require "rails_helper"

RSpec.describe "ArticleBlocks" do
  include ArticleHelpers

  def read(value)
    ArticleBlocks.read(value)
  end

  it "定数は計画どおり" do
    expect([ ArticleBlocks::MAX_BLOCKS, ArticleBlocks::MAX_IMAGES, ArticleBlocks::MAX_ITEMS,
             ArticleBlocks::MAX_CHARS, ArticleBlocks::HEADING_MAX, ArticleBlocks::CAPTION_MAX,
             ArticleBlocks::EXCERPT_LENGTH, ArticleBlocks::INVALID_MESSAGE ])
      .to eq([ 100, 10, 30, 10_000, 100, 100, 100, "記事の内容が正しくありません" ])
  end

  [ nil, [] ].each do |value|
    it "#{value.inspect} は空の結果" do
      expect(read(value)).to have_attributes(blocks: [], numbers: [], errors: {})
    end
  end

  [ {}, "a", 1, true ].each do |value|
    it "並びでない #{value.inspect} は全体の誤り" do
      expect(read(value).errors).to eq("blocks" => "記事の内容が正しくありません")
    end
  end

  it "5種類を整え、文字列キーで返す。段落と引用の改行は残す" do
    value = [ { type: "heading", text: "　見出し\r\n続き　" }, paragraph(" 段落\n続き "),
              { "type" => "quote", "text" => " 引用\n続き " },
              { "type" => "list", "items" => [ " a\nb ", "　", "c" ] },
              { type: "image", image_key: "key", caption: " 説明 " } ]
    expect(read(value)).to have_attributes(
      blocks: [ { "type" => "heading", "text" => "見出し 続き" }, paragraph("段落\n続き"),
                { "type" => "quote", "text" => "引用\n続き" },
                { "type" => "list", "items" => [ "a b", "c" ] }, image_block("key", "説明") ],
      numbers: [ 0, 1, 2, 3, 4 ], errors: {}
    )
  end

  %w[heading paragraph quote list image].each do |type|
    [ :missing, :null ].each do |mode|
      it "#{type} の #{mode} は空として除去" do
        block = { "type" => type }
        block.merge!("text" => nil, "items" => nil, "caption" => nil, "imageKey" => nil)
        block.select! { |key, _| [ "type", (type == "list" ? "items" : type == "image" ? "imageKey" : "text"),
                                  ("caption" if type == "image") ].include?(key) }
        block = { "type" => type } if mode == :missing
        expect(read([ block ])).to have_attributes(blocks: [], numbers: [], errors: {})
      end
    end

    it "#{type} の知らないキーを断る" do
      expect(read([ { "type" => type, "unknown" => "x" } ]).errors)
        .to eq("blocks.0" => "記事の内容が正しくありません")
    end

    it "#{type} の値の型が違えば断る" do
      key = type == "list" ? "items" : type == "image" ? "caption" : "text"
      expect(read([ { "type" => type, key => 123 } ]).errors)
        .to eq("blocks.0" => "記事の内容が正しくありません")
    end
  end

  [ nil, 1, [], "a", { "type" => "unknown" }, { "type" => 1 } ].each do |value|
    it "不正なブロック #{value.inspect} は元の番号で断る" do
      expect(read([ paragraph(" "), value ]).errors).to eq("blocks.1" => "記事の内容が正しくありません")
    end
  end

  [ [ nil ], [ 1 ], [ {} ], [ [] ] ].each do |items|
    it "箇条書きの文字でない項目 #{items.inspect} を断る" do
      expect(read([ { "type" => "list", "items" => items } ]).errors)
        .to eq("blocks.0" => "記事の内容が正しくありません")
    end
  end

  it "画像の imageUrl を送り返すことを断る" do
    expect(read([ image_block("key").merge("imageUrl" => "https://example.com/a") ]).errors)
      .to eq("blocks.0" => "記事の内容が正しくありません")
  end

  it "空を除去しても有効なブロックの番号を保持する" do
    expect(read([ paragraph("　"), paragraph("本文"), { "type" => "list", "items" => [] }, image_block("key") ]))
      .to have_attributes(blocks: [ paragraph, image_block("key") ], numbers: [ 1, 3 ], errors: {})
  end

  [ 100, 101 ].each do |size|
    it "ブロック #{size} 個は空の除去前に数える" do
      errors = size == 100 ? {} : { "blocks" => "ブロックは100個までです" }
      expect(read(Array.new(size) { paragraph(" ") }).errors).to eq(errors)
    end
  end

  [ 30, 31 ].each do |size|
    it "項目 #{size} 個は空の除去前に数える" do
      errors = size == 30 ? {} : { "blocks.0" => "箇条書きの項目は30個までです" }
      expect(read([ { "type" => "list", "items" => [ "a" ] + [ " " ] * (size - 1) } ]).errors).to eq(errors)
    end
  end

  [ 100, 101 ].each do |size|
    it "見出し #{size} 文字は前後の空白を除いて数える" do
      errors = size == 100 ? {} : { "blocks.0" => "見出しは100文字以内で入力してください" }
      expect(read([ { "type" => "heading", "text" => "　#{'😀' * size}\n" } ]).errors).to eq(errors)
    end

    it "画像の説明 #{size} 文字" do
      errors = size == 100 ? {} : { "blocks.0" => "画像の説明は100文字以内で入力してください" }
      expect(read([ image_block("key", "　#{'あ' * size}　") ]).errors).to eq(errors)
    end
  end

  [ 10, 11 ].each do |size|
    it "画像 #{size} 枚" do
      errors = size == 10 ? {} : { "blocks" => "記事の中の画像は10枚までです" }
      expect(read(Array.new(size) { |i| image_block("key#{i}") }).errors).to eq(errors)
    end
  end

  %w[あ 😀].each do |char|
    [ 10_000, 10_001 ].each do |size|
      it "#{char} の合計 #{size} 文字" do
        errors = size == 10_000 ? {} : { "blocks" => "本文は10,000文字以内で入力してください" }
        expect(read([ paragraph("　#{char * size}　") ]).errors).to eq(errors)
      end
    end
  end

  it "1か所の誤りは1つだけで、形・型・項目数・説明・画像キーの順" do
    value = [ { "type" => "heading", "text" => 1, "unknown" => true },
              { "type" => "list", "items" => [ 1 ] * 31 }, image_block(1, "あ" * 101), image_block(1) ]
    expect(read(value).errors).to eq("blocks.0" => "記事の内容が正しくありません",
      "blocks.1" => "記事の内容が正しくありません", "blocks.2" => "画像の説明は100文字以内で入力してください",
      "blocks.3" => missing_image_message)
  end

  it "101ブロックなら中を見ず、画像枚数は合計文字数より先" do
    expect(read([ nil ] * 101).errors).to eq("blocks" => "ブロックは100個までです")
    value = [ paragraph("あ" * 10_001) ] + Array.new(11) { |i| image_block("key#{i}") }
    expect(read(value).errors).to eq("blocks" => "記事の中の画像は10枚までです")
  end

  it "文字数は5種類の文字を合算し、題名や画像キーは数えない" do
    value = [ { "type" => "heading", "text" => "見出し" }, paragraph("段落"),
              { "type" => "quote", "text" => "引用" }, { "type" => "list", "items" => [ "a", "b" ] },
              image_block("long-key", "説明😀") ]
    expect(ArticleBlocks.char_count(value)).to eq(12)
  end

  [ 100, 101 ].each do |size|
    it "書き出し #{size} 文字では100文字を超えたときだけ …" do
      expect(ArticleBlocks.excerpt([ paragraph("あ" * size) ]))
        .to eq("あ" * 100 + (size == 101 ? "…" : ""))
    end
  end

  it "書き出しは見出し・段落・引用・項目を空白でつなぎ、説明は除く" do
    blocks = [ { "type" => "heading", "text" => "見出し" }, paragraph("段落\n\n続き"),
               { "type" => "quote", "text" => "引用" }, { "type" => "list", "items" => [ "a", "b" ] },
               image_block("key", "秘密の説明") ]
    expect(ArticleBlocks.excerpt(blocks)).to eq("見出し 段落 続き 引用 a b")
  end

  it "ハッシュタグ用の文字は段落・引用・項目だけを改行でつなぐ" do
    blocks = [ { "type" => "heading", "text" => "#見出し" }, paragraph("#段落"),
               { "type" => "quote", "text" => "#引用" }, { "type" => "list", "items" => [ "#a", "b" ] },
               image_block("key", "#説明") ]
    expect(ArticleBlocks.hashtag_text(blocks)).to eq("#段落\n#引用\n#a\nb")
  end

  it "画像キーを順に取り出し、元を変更せず写したキーに置き換える" do
    blocks = [ paragraph, image_block("first"), image_block("second", "説明") ]
    original = blocks.deep_dup
    expect(ArticleBlocks.image_keys(blocks)).to eq(%w[first second])
    expect(ArticleBlocks.replace_keys(blocks, { "first" => "new", "second" => "second" }))
      .to eq([ paragraph, image_block("new"), image_block("second", "説明") ])
    expect(blocks).to eq(original)
  end
end
