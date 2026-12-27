require "rails_helper"

# post_media の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.7・4章）
RSpec.describe "投稿の画像・動画の表の決まり" do
  let(:media) { Class.new(ActiveRecord::Base) { self.table_name = "post_media" } }
  let(:post) { create(:post) }

  def insert_medium(**attributes)
    media.insert!({ post_id: post.id, media_type: "image", s3_key: "posts/2026/12/a.webp", position: 1 }
                    .merge(attributes))
  end

  it "media_type は image・video だけ" do
    expect { insert_medium(media_type: "audio") }
      .to raise_error(ActiveRecord::StatementInvalid, /post_media_media_type/)
  end

  it "position は 1〜4 だけ" do
    [ 0, 5 ].each do |position|
      expect { insert_medium(position: position) }
        .to raise_error(ActiveRecord::StatementInvalid, /post_media_position/), "position: #{position}"
    end
  end

  it "1つの投稿の同じ並び順は1つだけ" do
    insert_medium

    expect { insert_medium(s3_key: "posts/2026/12/b.webp") }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "同じ S3 のキーは、ほかの投稿でも使えない" do
    insert_medium

    expect { insert_medium(post_id: create(:post).id) }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "投稿を消すと、画像の行も消える" do
    insert_medium

    expect { Post.where(id: post.id).delete_all }.to change(media, :count).by(-1)
  end
end
