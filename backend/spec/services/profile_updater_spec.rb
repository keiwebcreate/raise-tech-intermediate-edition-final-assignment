require "rails_helper"

# プロフィールを直す（profile.md 3.2・7.1）
RSpec.describe ProfileUpdater do
  let(:user) { create(:user, display_name: "もとの名前", bio: "もとの紹介") }
  let(:tmp_key) { "tmp/#{user.id}/#{'a' * 32}.webp" }

  def update(**attributes)
    described_class.call(user: user, attributes: attributes)
  end

  def copies
    MediaStorage.client.api_requests.select { |request| request[:operation_name] == :copy_object }
  end

  def icon_error(message = "画像・動画が見つかりません。選び直してください")
    raise_error(ApiError) do |error|
      expect(error.errors).to eq([ { field: "iconKey", message: message } ])
    end
  end

  def icon_invalid
    raise_error(ActiveRecord::RecordInvalid) do |error|
      expect(error.record.errors[:icon_key]).to eq([ "画像・動画が見つかりません。選び直してください" ])
    end
  end

  it "一時置き場から icons/ へ写して付ける" do
    updated = update(icon_key: tmp_key)

    expect(updated.icon_image_key).to match(%r{\Aicons/[0-9a-f]{32}\.webp\z})
    expect(user.reload.icon_image_key).to eq(updated.icon_image_key)
    expect(copies.map { |request| request[:params].slice(:copy_source, :key) })
      .to eq([ { copy_source: "hontomo-test/#{tmp_key}", key: updated.icon_image_key } ])
  end

  it "差し替えると、前の画像だけを消す仕事を予約する" do
    user.update!(icon_image_key: "icons/old.webp")

    expect { update(icon_key: tmp_key) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ "icons/old.webp" ])

    expect(user.reload.icon_image_key).not_to eq("icons/old.webp")
  end

  it "nil なら外して、前の画像を消す仕事を予約する" do
    user.update!(icon_image_key: "icons/old.webp")

    expect { update(icon_key: nil) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ "icons/old.webp" ])

    expect(user.reload.icon_image_key).to be_nil
  end

  it "iconKey を送らなければ、アイコンはそのままで、S3 を呼ばない" do
    user.update!(icon_image_key: "icons/old.webp")

    expect { update(display_name: "新しい名前") }.not_to have_enqueued_job(S3ObjectsDeleteJob)

    expect(user.reload).to have_attributes(display_name: "新しい名前", bio: "もとの紹介",
                                           icon_image_key: "icons/old.webp")
    expect(MediaStorage.client.api_requests).to be_empty
  end

  it "何も送らなければ、何も変えない" do
    before = user.reload.attributes

    update

    expect(user.reload.attributes).to eq(before)
  end

  it "自己紹介は前後の空白と改行を取り、空になったら nil にする" do
    expect(update(bio: "　 1行目\n2行目 \n").bio).to eq("1行目\n2行目")
    expect(update(bio: " 　\n").bio).to be_nil
    expect(update(bio: nil).bio).to be_nil
  end

  it "表示名の検索用の列もそろえて直す" do
    update(display_name: "Ｔａｒｏ")

    expect(user.reload.display_name_normalized).to eq("taro")
  end

  it "渡したログイン中の人のオブジェクトは書き換えない" do
    update(display_name: "新しい名前")

    expect(user.display_name).to eq("もとの名前")
  end

  it "表示名が誤りなら、画像を写さない" do
    expect { update(display_name: "", icon_key: tmp_key) }.to raise_error(ActiveRecord::RecordInvalid)

    expect(MediaStorage.client.api_requests).to be_empty
  end

  it "自分の一時置き場のキーの形でなければ断り、何も写さない・変えない" do
    other = create(:user)
    bad_keys = [ "tmp/#{other.id}/#{'a' * 32}.webp", "tmp/#{user.id}/../#{other.id}/#{'a' * 32}.webp",
                 "covers/#{'a' * 32}.webp", "icons/#{'a' * 32}.webp", "#{tmp_key}\n.png",
                 "tmp/#{user.id}/a.webp", "", 1, [ tmp_key ], { "a" => "b" } ]

    bad_keys.each do |key|
      expect { update(display_name: "新しい名前", icon_key: key) }.to icon_invalid
    end

    expect(user.reload).to have_attributes(display_name: "もとの名前", icon_image_key: nil)
    expect(MediaStorage.client.api_requests).to be_empty
  end

  it "一時置き場にもうないときは iconKey の誤り" do
    MediaStorage.client.stub_responses(:copy_object, "NoSuchKey")

    expect { update(icon_key: tmp_key) }.to icon_error
    expect(user.reload.icon_image_key).to be_nil
  end

  it "写したあとの保存に失敗したら、写したほうを消し、前の画像は残る" do
    user.update!(icon_image_key: "icons/old.webp")
    allow_any_instance_of(User).to receive(:save!).and_raise(ActiveRecord::StatementInvalid, "失敗")
    deleted = []
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| deleted.concat(keys) }

    expect { update(icon_key: tmp_key) }.to raise_error(ActiveRecord::StatementInvalid)

    expect(deleted).to eq([ copies.first[:params][:key] ])
    expect(user.reload.icon_image_key).to eq("icons/old.webp")
  end

  it "写している間にアイコンが替わったら、ロックで読み直したほうのキーを消す" do
    user.update!(icon_image_key: "icons/old.webp")
    allow(MediaStorage).to receive(:copy) do
      User.where(id: user.id).update_all(icon_image_key: "icons/newer.webp")
    end

    expect { update(icon_key: tmp_key) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ "icons/newer.webp" ])
  end

  it "写している間に退会したら 401 で、写したほうを消す" do
    allow(MediaStorage).to receive(:copy) { User.where(id: user.id).delete_all }

    expect { update(icon_key: tmp_key) }
      .to raise_error(ApiError) { |error| expect(error.code).to eq("UNAUTHENTICATED") }
      .and have_enqueued_job(S3ObjectsDeleteJob)
  end
end
