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

  # 4つのスレッドが、そろってから同時に保存する。それぞれの結果を返す
  def save_together(user, book, attributes_list)
    ready = Queue.new
    start = Queue.new
    # DB の接続は5つ（このテスト自身も使う）
    threads = attributes_list.map do |attributes|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          described_class.call(user: user, book: book,
                               attributes: { status: "reading", rating: nil, review: nil, is_public: true }.merge(attributes))
        end
      end
    end
    threads.size.times { ready.pop }
    threads.size.times { start << true }
    threads.map(&:value)
  end

  it "記録は1件で、どの呼び出しも失敗しない" do
    user = create(:user)

    # たまたま順番に流れて通ることがないように、何回か繰り返す
    3.times do
      book = create(:book)
      results = save_together(user, book, Array.new(4) { {} })

      expect(results.map(&:id).uniq.size).to eq(1)
      expect(BookshelfEntry.where(book_id: book.id).count).to eq(1)
    end
  end

  it "表紙を同時に付けても、使われないファイルは残らない（どれも消すか、記録に残る）" do
    user = create(:user)
    deleted = []
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| deleted.concat(keys) }
    created = []
    allow(MediaStorage).to receive(:copy) { |from:, to:| created << to }

    3.times do
      created.clear
      deleted.clear
      book = create(:book)
      tmp_keys = Array.new(4) { |i| "tmp/#{user.id}/#{i.to_s * 32}.webp" }

      # 1回目は4つとも「まだない」記録に、2回目は4つとも「ある」記録の差し替え
      2.times { save_together(user, book, tmp_keys.map { |key| { cover_key: key } }) }

      entry = BookshelfEntry.find_by!(book_id: book.id)
      expect(created.size).to eq(8)
      expect(deleted.sort).to eq((created - [ entry.cover_image_key ]).sort)
    end
  end
end
