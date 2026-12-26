require "rails_helper"

# 本棚の記録の決まり（book.md 4.2・5.6）
RSpec.describe BookshelfEntry do
  def entry(**attributes)
    build(:bookshelf_entry, **attributes)
  end

  def errors_of(record)
    record.valid?
    record.errors.group_by_attribute.transform_values { |list| list.first.message }
  end

  describe "入力の確かめ" do
    {
      "状態がない" => [ { status: nil }, :status, "状態を選んでください" ],
      "知らない状態" => [ { status: "finished" }, :status, "状態を選んでください" ],
      "星が0" => [ { status: "read", rating: 0 }, :rating, "星は1〜5で選んでください" ],
      "星が6" => [ { status: "read", rating: 6 }, :rating, "星は1〜5で選んでください" ],
      "星が小数" => [ { status: "read", rating: 4.5 }, :rating, "星は1〜5で選んでください" ],
      "星が文字" => [ { status: "read", rating: "abc" }, :rating, "星は1〜5で選んでください" ],
      "読了でない本の星" => [ { status: "reading", rating: 4 }, :rating, "星は読了の本だけに付けられます" ],
      "感想が1001文字" => [ { review: "あ" * 1001 }, :review, "感想は1000文字以内で入力してください" ],
      "公開の指定がない" => [ { is_public: nil }, :is_public, "公開か自分だけかを選んでください" ]
    }.each do |label, (attributes, field, message)|
      it "#{label} は断る" do
        expect(errors_of(entry(**attributes))).to eq(field => message)
      end
    end

    it "感想は1000文字ちょうどまで（絵文字も1文字）" do
      expect(entry(review: "📚" * 1000)).to be_valid
    end

    it "どの状態でも感想を書ける" do
      expect(entry(status: "want_to_read", review: "気になる")).to be_valid
    end

    it "空白だけの感想は nil にする" do
      expect(entry(review: "　 \n").review).to be_nil
    end

    it "感想の改行はそのまま残す" do
      expect(entry(review: "一行目\n二行目").review).to eq("一行目\n二行目")
    end
  end

  describe "読了の日時（finished_at）" do
    it "読了で保存すると今の日時が入る" do
      freeze_time do
        expect(create(:bookshelf_entry, status: "read").finished_at).to eq(Time.current)
      end
    end

    it "読了のままなら変わらない" do
      record = create(:bookshelf_entry, status: "read")
      first = record.finished_at
      travel 1.day

      record.update!(review: "よかった")

      expect(record.reload.finished_at).to eq(first)
    end

    it "読了から戻すと消え、もう一度読了にするとその日時になる" do
      record = create(:bookshelf_entry, status: "read", rating: 5)

      record.update!(status: "reading", rating: nil)
      expect(record.reload.finished_at).to be_nil

      travel 1.day
      freeze_time do
        record.update!(status: "read")
        expect(record.reload.finished_at).to eq(Time.current)
      end
    end

    it "読了でない記録に日時は入らない" do
      expect(create(:bookshelf_entry, status: "want_to_read", finished_at: Time.current).finished_at).to be_nil
    end
  end

  describe ".visible_to" do
    it "公開の記録と、自分の記録だけが見える" do
      me = create(:user)
      public_other = create(:bookshelf_entry, is_public: true)
      private_mine = create(:bookshelf_entry, user: me, is_public: false)
      create(:bookshelf_entry, is_public: false)

      expect(described_class.visible_to(me)).to contain_exactly(public_other, private_mine)
    end

    it "ほかの条件と組み合わせても、他人の「自分だけ」は出ない" do
      me = create(:user)
      other = create(:user)
      create(:bookshelf_entry, user: other, is_public: false)

      expect(described_class.where(user_id: other.id).visible_to(me)).to be_empty
    end
  end
end
