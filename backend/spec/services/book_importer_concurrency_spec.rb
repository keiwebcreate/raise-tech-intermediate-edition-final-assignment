require "rails_helper"

# 同時に同じ本が取り込まれても1冊（book.md 5.2。detailed-design.md 8.1 の同時の spec の形）
RSpec.describe BookImporter, "の同時の取り込み" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  after { Book.delete_all }

  def import_at_once(attributes, count: 4)
    ready = Queue.new
    start = Queue.new
    # DB の接続は5つ（このテスト自身も使う）
    threads = Array.new(count) do
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          described_class.call(attributes)
        end
      end
    end
    count.times { ready.pop }
    count.times { start << true }
    threads.map(&:value)
  end

  [
    [ "ISBN がある本", { source: "ndl", ndl_id: "033816429", title: "愚かな薔薇 上", isbn: "9784198949792" } ],
    [ "ISBN がない NDL の本", { source: "ndl", ndl_id: "000009369780", title: "古い本" } ]
  ].each do |label, attributes|
    it "#{label}は1冊になり、作ったのは1回だけ" do
      # たまたま順番に流れて通ることがないように、何回か繰り返す
      3.times do
        results = import_at_once(attributes)

        expect(Book.count).to eq(1)
        expect(results.map { |_, created| created }.count(true)).to eq(1)
        expect(results.map { |book, _| book.id }.uniq.size).to eq(1)
        Book.delete_all
      end
    end
  end
end
