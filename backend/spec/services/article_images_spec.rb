require "rails_helper"

RSpec.describe "ArticleImages" do
  include ArticleHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }
  let(:first) { tmp_image_key(user) }
  let(:second) { tmp_image_key(user, "b") }

  def validated(**attributes)
    input_for(user: user, **article_attributes(**attributes)).tap(&:validate!)
  end

  it "指定の置き場にコピーし、元と保存先の map を渡す" do
    input = validated(header_image_key: first, blocks: [ paragraph, image_block(second) ])
    map = nil
    ArticleImages.new(directory: "articles/2026/12").copying(input) { |value| map = value }
    expect(map.keys).to eq([ first, second ])
    expect(map.values).to all(match(%r{\Aarticles/2026/12/[0-9a-f]{32}\.webp\z}))
    expect(s3_copies.map { |request| request[:params][:key] }).to eq(map.values)
    expect(scheduled_s3_keys).to be_empty
  end

  it "keep は写さず同じキーで渡し、失敗しても消す予約に入れない" do
    current = published_article(user: user, header_image_key: "articles/2026/12/keep.webp")
    input = input_for(user: user, current: current, header_image_key: current.header_image_key)
    input.validate!
    expect(TemporaryImage).not_to receive(:copy)
    expect do
      ArticleImages.new(directory: "articles/2026/12", keep: current.image_keys).copying(input) do |map|
        expect(map.fetch(current.header_image_key)).to eq(current.header_image_key)
        raise "保存失敗"
      end
    end.to raise_error(RuntimeError, "保存失敗")
    expect(scheduled_s3_keys).to be_empty
  end

  it "途中で元が消えたら、その欄の422。既に写した分だけ消す予約" do
    allow(TemporaryImage).to receive(:copy).with(first, directory: "articles/2026/12").and_return("articles/2026/12/copied.webp")
    allow(TemporaryImage).to receive(:copy).with(second, directory: "articles/2026/12").and_raise(MediaStorage::NotFound)
    errors = validation_errors do
      ArticleImages.new(directory: "articles/2026/12").copying(
        validated(header_image_key: first, blocks: [ paragraph(" "), paragraph, image_block(second) ])
      ) { raise "ここまで来ない" }
    end
    expect(errors).to eq([ field_error("blocks.2", missing_image_message) ])
    expect(scheduled_s3_keys).to eq([ "articles/2026/12/copied.webp" ])
  end

  it "見出し画像の元がなければ headerImageKey の422" do
    allow(TemporaryImage).to receive(:copy).and_raise(MediaStorage::NotFound)
    expect(validation_errors do
      ArticleImages.new(directory: "articles/2026/12").copying(validated(header_image_key: first)) { nil }
    end).to eq([ field_error("headerImageKey", missing_image_message) ])
    expect(scheduled_s3_keys).to be_empty
  end

  [ :copy, :block ].each do |stage|
    it "#{stage} のその他の失敗はそのまま投げ、写した分だけ消す予約" do
      allow(TemporaryImage).to receive(:copy).with(first, directory: "articles/2026/12").and_return("articles/2026/12/first.webp")
      allow(TemporaryImage).to receive(:copy).with(second, directory: "articles/2026/12").and_raise("S3失敗") if stage == :copy
      input = validated(header_image_key: first, **(stage == :copy ? { blocks: [ paragraph, image_block(second) ] } : {}))
      expect do
        ArticleImages.new(directory: "articles/2026/12").copying(input) { raise "S3失敗" }
      end.to raise_error(RuntimeError, "S3失敗")
      expect(scheduled_s3_keys).to eq([ "articles/2026/12/first.webp" ])
    end
  end

  it "recheck! は送った keep が既に外れていれば422" do
    current = published_article(user: user, header_image_key: "articles/2026/12/keep.webp")
    input = input_for(user: user, current: current, header_image_key: current.header_image_key)
    input.validate!
    images = ArticleImages.new(directory: "articles/2026/12", keep: current.image_keys)
    expect(validation_errors { images.recheck!(input, []) })
      .to eq([ field_error("headerImageKey", missing_image_message) ])
    expect { images.recheck!(input, current.image_keys) }.not_to raise_error
  end

  it "recheck! は省略した欄の keep と、新しく写すキーは見ない" do
    current = published_article(user: user, header_image_key: "articles/2026/12/keep.webp")
    input = input_for(user: user, current: current, title: "変更", blocks: [ paragraph, image_block(first) ])
    input.validate!
    expect do
      ArticleImages.new(directory: "articles/2026/12", keep: current.image_keys).recheck!(input, [])
    end.not_to raise_error
  end
end
