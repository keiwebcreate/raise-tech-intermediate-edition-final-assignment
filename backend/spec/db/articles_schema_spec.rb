require "rails_helper"

RSpec.describe "articles の表（PR A）" do
  include ArticleHelpers
  let(:connection) { ActiveRecord::Base.connection }
  let(:rows) { Class.new(ActiveRecord::Base) { self.table_name = "articles" } }

  def raw_article(**attributes)
    now = Time.current
    rows.insert!({ post_id: article_post.id, title: "題名", blocks: [ paragraph ], excerpt: "本文",
                   char_count: 2, created_at: now, updated_at: now, **attributes })
  end

  it "列の型・長さ・NULL・JSON の初期値・日時の精度" do
    columns = connection.columns(:articles).index_by(&:name)
    expect(columns.keys).to contain_exactly(*%w[id post_id title header_image_key blocks excerpt char_count created_at updated_at])
    { "post_id" => [ :integer, 8, false ], "title" => [ :string, 100, false ],
      "header_image_key" => [ :string, 255, true ], "excerpt" => [ :string, 101, false ],
      "char_count" => [ :integer, 4, false ] }.each do |name, expected|
      column = columns.fetch(name)
      expect([ column.type, column.limit, column.null ]).to eq(expected)
    end
    expect(columns.fetch("blocks")).to have_attributes(type: :json, null: false, default: nil)
    %w[created_at updated_at].each do |name|
      expect(columns.fetch(name)).to have_attributes(type: :datetime, precision: 6, null: false)
    end
  end

  it "post_id だけが一意の索引で、外部キーは連鎖削除" do
    expect(connection.indexes(:articles).map { |index| [ index.columns, index.unique ] })
      .to eq([ [ [ "post_id" ], true ] ])
    key = connection.foreign_keys(:articles).sole
    expect([ key.to_table, key.column, key.on_delete ]).to eq([ "posts", "post_id", :cascade ])
  end

  %i[post_id title blocks excerpt char_count created_at updated_at].each do |column|
    it "#{column} の NULL を DB が断る" do
      expect { raw_article(**{ column => nil }) }.to raise_error(ActiveRecord::NotNullViolation)
    end
  end

  it "同じ投稿に2件は入らず、投稿を消すと記事も消える" do
    post = article_post
    raw_article(post_id: post.id)
    expect { raw_article(post_id: post.id) }.to raise_error(ActiveRecord::RecordNotUnique)
    expect { Post.where(id: post.id).delete_all }.to change(rows, :count).by(-1)
  end

  it "存在しない投稿には付けられない" do
    expect { raw_article(post_id: 0) }.to raise_error(ActiveRecord::InvalidForeignKey)
  end

  it "文字列は utf8mb4_0900_bin" do
    columns = connection.exec_query("SHOW FULL COLUMNS FROM articles").to_a
    expect(columns.select { |column| %w[title header_image_key excerpt].include?(column.fetch("Field")) }
                  .map { |column| column.fetch("Collation") }).to eq([ "utf8mb4_0900_bin" ] * 3)
  end

  it "日本語・絵文字・改行を JSON に入れ、同じ UTF-8 で読める" do
    value = [ paragraph("日本語😀\n次の行") ]
    raw_article(blocks: value)
    expect(rows.last.blocks).to eq(value)
    expect(rows.last.blocks.first.fetch("text").encoding).to eq(Encoding::UTF_8)
  end
end
