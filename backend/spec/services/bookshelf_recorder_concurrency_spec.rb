require "rails_helper"

# 同じ本を同時に2回入れても1件（book.md 4.2。detailed-design.md 8.1 の同時の spec の形）
RSpec.describe BookshelfRecorder, "の同時の保存" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  after do
    BookshelfEntry.delete_all
    Book.delete_all
    User.delete_all
  end

  it "記録は1件で、どの呼び出しも失敗しない" do
    user = create(:user)

    # たまたま順番に流れて通ることがないように、何回か繰り返す
    3.times do
      book = create(:book)
      ready = Queue.new
      start = Queue.new
      # DB の接続は5つ（このテスト自身も使う）
      threads = Array.new(4) do
        Thread.new do
          ActiveRecord::Base.connection_pool.with_connection do
            ready << true
            start.pop
            described_class.call(user: user, book: book,
                                 attributes: { status: "reading", rating: nil, review: nil, is_public: true })
          end
        end
      end
      4.times { ready.pop }
      4.times { start << true }
      results = threads.map(&:value)

      expect(results.map(&:id).uniq.size).to eq(1)
      expect(BookshelfEntry.where(book_id: book.id).count).to eq(1)
    end
  end
end
