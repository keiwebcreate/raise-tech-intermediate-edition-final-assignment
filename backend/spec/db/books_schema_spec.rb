require "rails_helper"

# books・bookshelf_entries の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.4・3.5）。
# モデルの確かめ（validates）を通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "本・本棚の表の決まり" do
  let(:books) { Class.new(ActiveRecord::Base) { self.table_name = "books" } }
  let(:entries) { Class.new(ActiveRecord::Base) { self.table_name = "bookshelf_entries" } }

  def insert_book(attributes = {})
    books.insert!({ source: "manual", title: "テストの本" }.merge(attributes))
    books.order(:id).last
  end

  def insert_entry(user: create(:user), book: insert_book, **attributes)
    entries.insert!({ user_id: user.id, book_id: book.id, status: "reading" }.merge(attributes))
    entries.order(:id).last
  end

  describe "books" do
    it "source は ndl と manual だけ" do
      expect { insert_book(source: "openbd") }
        .to raise_error(ActiveRecord::StatementInvalid, /books_source/)
    end

    it "NDL の本は ndl_id が必要" do
      expect { insert_book(source: "ndl", ndl_id: nil) }
        .to raise_error(ActiveRecord::StatementInvalid, /books_ndl_id/)
    end

    it "手入力の本は ndl_id を持てない" do
      expect { insert_book(source: "manual", ndl_id: "000000001") }
        .to raise_error(ActiveRecord::StatementInvalid, /books_ndl_id/)
    end

    it "同じ ISBN の本は2冊作れない" do
      insert_book(isbn13: "9784198949792")

      expect { insert_book(isbn13: "9784198949792") }.to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "同じ NDL の ID の本は2冊作れない" do
      insert_book(source: "ndl", ndl_id: "033816429")

      expect { insert_book(source: "ndl", ndl_id: "033816429") }.to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "ISBN と NDL の ID がない本は何冊でも作れる" do
      expect { 2.times { insert_book } }.to change(books, :count).by(2)
    end
  end

  describe "bookshelf_entries" do
    it "status は want_to_read・reading・read だけ" do
      expect { insert_entry(status: "finished") }
        .to raise_error(ActiveRecord::StatementInvalid, /bookshelf_entries_status/)
    end

    it "星は1〜5" do
      expect { insert_entry(status: "read", rating: 6) }
        .to raise_error(ActiveRecord::StatementInvalid, /bookshelf_entries_rating_range/)
      expect { insert_entry(status: "read", rating: 0) }
        .to raise_error(ActiveRecord::StatementInvalid, /bookshelf_entries_rating_range/)
    end

    it "読了でない記録に星は付けられない" do
      expect { insert_entry(status: "reading", rating: 4) }
        .to raise_error(ActiveRecord::StatementInvalid, /bookshelf_entries_rating_only_read/)
    end

    it "読了でない記録に読了の日時は持てない" do
      expect { insert_entry(status: "want_to_read", finished_at: Time.current) }
        .to raise_error(ActiveRecord::StatementInvalid, /bookshelf_entries_finished_at_only_read/)
    end

    it "公開は初期値が TRUE" do
      expect(insert_entry.is_public).to be(true)
    end

    it "同じ人が同じ本を2回入れられない" do
      user = create(:user)
      book = insert_book
      insert_entry(user: user, book: book)

      expect { insert_entry(user: user, book: book) }.to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "同じ表紙のキーは2つの記録に付けられない" do
      insert_entry(cover_image_key: "covers/abc.webp")

      expect { insert_entry(cover_image_key: "covers/abc.webp") }.to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "利用者を消すと本棚の記録も消える" do
      user = create(:user)
      insert_entry(user: user)

      expect { User.where(id: user.id).delete_all }.to change(entries, :count).by(-1)
    end

    it "本棚にある本は消せない" do
      book = insert_book
      insert_entry(book: book)

      expect { books.where(id: book.id).delete_all }.to raise_error(ActiveRecord::InvalidForeignKey)
    end
  end
end
