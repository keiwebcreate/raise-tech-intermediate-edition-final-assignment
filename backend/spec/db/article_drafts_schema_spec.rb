require "rails_helper"

RSpec.describe "article_drafts の表（PR B）" do
  include ArticleDraftHelpers
  let(:connection) { ActiveRecord::Base.connection }
  let(:user) { create(:user) }
  let(:rows) { Class.new(ActiveRecord::Base) { self.table_name = "article_drafts" } }

  def raw_draft(**attributes)
    rows.insert!({ user_id: user.id, title: "", blocks: [], created_at: Time.current, updated_at: Time.current, **attributes })
  end

  it "列・型・長さ・NULL・日時の精度・JSON の初期値" do
    columns = connection.columns(:article_drafts).index_by(&:name)
    expect(columns.keys).to contain_exactly(*%w[id user_id group_id book_id title header_image_key blocks created_at updated_at])
    { "user_id" => [ :integer, 8, false ], "group_id" => [ :integer, 8, true ], "book_id" => [ :integer, 8, true ],
      "title" => [ :string, 100, false ], "header_image_key" => [ :string, 255, true ] }.each do |name, expected|
      column = columns.fetch(name)
      expect([ column.type, column.limit, column.null ]).to eq(expected)
    end
    expect(columns.fetch("blocks")).to have_attributes(type: :json, null: false, default: nil)
    %w[created_at updated_at].each do |name|
      expect(columns.fetch(name)).to have_attributes(type: :datetime, precision: 6, null: false)
    end
  end

  it "索引は user_id と updated_at の複合・group_id・book_id の3つだけ" do
    expect(connection.indexes(:article_drafts).map { |index| [ index.columns, index.unique ] })
      .to contain_exactly([ %w[user_id updated_at], false ], [ [ "group_id" ], false ], [ [ "book_id" ], false ])
  end

  it "外部キーは user が cascade・group が nullify・book が restrict" do
    expect(connection.foreign_keys(:article_drafts).map { |key| [ key.to_table, key.column, key.on_delete ] })
      .to contain_exactly([ "users", "user_id", :cascade ], [ "groups", "group_id", :nullify ], [ "books", "book_id", :restrict ])
    expect(connection.check_constraints(:article_drafts)).to be_empty
  end

  %i[user_id title blocks created_at updated_at].each do |column|
    it "#{column} の NULL を DB が断る" do
      expect { raw_draft(**{ column => nil }) }.to raise_error(ActiveRecord::NotNullViolation)
    end
  end

  it "グループを消すと行は残り、group_id だけ NULL" do
    group = create(:group)
    raw_draft(group_id: group.id)
    before = rows.sole.attributes
    Group.where(id: group.id).delete_all
    expect(rows.sole.attributes).to eq(before.merge("group_id" => nil))
  end

  it "利用者を消すと連鎖で消える" do
    raw_draft
    expect { User.where(id: user.id).delete_all }.to change(rows, :count).by(-1)
  end

  it "下書きが付いた本は消せない" do
    book = create(:book)
    raw_draft(book_id: book.id)
    expect { Book.where(id: book.id).delete_all }.to raise_error(ActiveRecord::InvalidForeignKey)
    expect(rows.sole.book_id).to eq(book.id)
  end

  it "文字の照合順序と日本語・絵文字・改行の往復" do
    columns = connection.exec_query("SHOW FULL COLUMNS FROM article_drafts").to_a
    expect(columns.select { |column| %w[title header_image_key].include?(column.fetch("Field")) }
                  .map { |column| column.fetch("Collation") }).to eq([ "utf8mb4_0900_bin" ] * 2)
    value = [ paragraph("日本語😀\n次") ]
    raw_draft(blocks: value)
    expect(rows.sole.blocks).to eq(value)
    expect(rows.sole.blocks.first.fetch("text").encoding).to eq(Encoding::UTF_8)
  end
end
