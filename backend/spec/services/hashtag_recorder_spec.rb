require "rails_helper"

# 投稿のハッシュタグを、本文に合わせて記録し直す（hashtag.md 4.1）
RSpec.describe HashtagRecorder do
  let(:base) { Time.utc(2026, 12, 1, 0, 0, 0) }
  let(:target) { create(:post) }

  def record(text, post: target, at: base)
    Post.transaction { described_class.call(post: post, text: text, at: at) }
  end

  def names_of(post)
    PostHashtag.where(post_id: post.id).joins(:hashtag).order("hashtags.name").pluck("hashtags.name")
  end

  def last_used(name)
    Hashtag.find_by!(name: name).last_used_at
  end

  it "本文のハッシュタグを、そろえた名前で記録する。同じものを2回書いても1つ" do
    record("#読書 と ＃ＳＦ と #sf")

    expect(names_of(target)).to eq(%w[sf 読書])
    expect(Hashtag.pluck(:name)).to contain_exactly("sf", "読書")
    expect(last_used("sf")).to eq(base)
    expect(Hashtag.find_by!(name: "sf").created_at).to eq(base)
  end

  it "もうある名前は行が増えず、last_used_at だけ新しくなる" do
    record("#読書")

    record("#読書", post: create(:post), at: base + 60)

    expect(Hashtag.count).to eq(1)
    expect(PostHashtag.count).to eq(2)
    expect(last_used("読書")).to eq(base + 60)
  end

  it "編集で外したものだけ消し、残したものの行はそのまま。last_used_at は足したものだけ変わる" do
    record("#読書 #映画")
    kept_row = PostHashtag.joins(:hashtag).find_by!(hashtags: { name: "読書" })

    record("#読書 #音楽", at: base + 60)

    expect(names_of(target)).to eq(%w[読書 音楽].sort)
    expect(PostHashtag.find(kept_row.id).created_at).to eq(kept_row.created_at)
    expect(last_used("読書")).to eq(base)
    expect(last_used("音楽")).to eq(base + 60)
    expect(Hashtag.exists?(name: "映画")).to be(true) # 使われなくなった行は残す
  end

  it "ハッシュタグを全部外すと、記録だけ消える" do
    record("#読書")

    record("本文だけ", at: base + 60)

    expect(names_of(target)).to eq([])
    expect(Hashtag.count).to eq(1)
  end

  it "ほかの投稿の記録に触らない" do
    other = create(:post)
    record("#読書", post: other)
    record("#読書")

    record("本文だけ")

    expect(names_of(other)).to eq(%w[読書])
  end

  it "ハッシュタグがなければ hashtags に書かない" do
    expect(Hashtag).not_to receive(:insert_all)

    record("本文だけ #1")

    expect(Hashtag.count).to eq(0)
  end
end

RSpec.describe HashtagRecorder, "グループの検索順位の秘密" do
  %w[outside open approval].each do |place|
    %w[create edit].each do |action|
      it "#{place}・#{action}：既存の言葉の日時は承認制だけ変えない。新しい言葉は作る" do
        user = create(:user)
        group = create(:group, owner: user, join_policy: place) unless place == "outside"
        before = 2.days.ago.change(usec: 0)
        existing = Hashtag.create!(name: "既存", last_used_at: before)
        now = Time.current.change(usec: 0)
        travel_to(now) do
          if action == "create"
            target = PostCreator.call(user: user, attributes: { type: "normal", content: "#既存 #新規", group_id: group&.id })
          else
            attributes = { user: user, content: "変更前" }
            attributes[:group] = group if group
            target = create(:post, **attributes)
            PostEditor.call(user: user, post_id: target.id, attributes: { content: "#既存 #新規" })
          end
          expect(existing.reload.last_used_at).to eq(place == "approval" ? before : now)
          expect(Hashtag.find_by!(name: "新規")).to have_attributes(created_at: now, last_used_at: now)
          expect(PostHashtag.where(post_id: target.id).count).to eq(2)
        end
      end
    end
  end
end
