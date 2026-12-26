require "rails_helper"

# 新規登録（authentication.md 4.1）。同時に同じものが登録されたときは DB の一意制約で止めて、同じエラーにする
RSpec.describe UserRegistration do
  let(:attributes) do
    { email: "taro@example.com", password: "password123", username: "taro", display_name: "山田太郎" }
  end

  it "登録して、ユーザーを返す" do
    user = described_class.call(**attributes)

    expect(user).to be_persisted
    expect(user.email).to eq("taro@example.com")
  end

  it "確かめたあと、保存の直前に同じメールが登録されたら、入力の誤りにする" do
    user = User.new(attributes)
    allow(User).to receive(:new).and_return(user)
    allow(user).to receive(:save!) do
      User.insert!({ email: "taro@example.com", password_digest: "x", username: "other",
                     display_name: "別の人", display_name_normalized: "別の人" })
      raise ActiveRecord::RecordNotUnique, "Duplicate entry"
    end

    expect { described_class.call(**attributes) }.to raise_error(ActiveRecord::RecordInvalid) do |error|
      expect(error.record.errors[:email]).to eq([ "このメールアドレスは登録済みです" ])
    end
  end

  it "一意の誤りではない失敗は、そのまま投げる" do
    user = User.new(attributes)
    allow(User).to receive(:new).and_return(user)
    allow(user).to receive(:save!).and_raise(ActiveRecord::RecordNotUnique, "Duplicate entry")

    expect { described_class.call(**attributes) }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  describe "同じメールアドレスで同時に登録" do
    # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
    self.use_transactional_tests = false

    after { User.delete_all }

    it "成功は1人で、残りは入力の誤り" do
      # DB の接続は5つ（このテスト自身も使う）
      count = 4
      ready = Queue.new
      start = Queue.new
      threads = Array.new(count) do |i|
        Thread.new do
          ActiveRecord::Base.connection_pool.with_connection do
            ready << true
            start.pop
            described_class.call(**attributes.merge(username: "taro#{i}"))
          rescue ActiveRecord::RecordInvalid => e
            e.record.errors[:email]
          end
        end
      end
      count.times { ready.pop }
      count.times { start << true }
      results = threads.map(&:value)

      expect(results.grep(User).size).to eq(1)
      expect(results.grep_v(User)).to all(eq([ "このメールアドレスは登録済みです" ]))
      expect(User.count).to eq(1)
    end
  end
end
