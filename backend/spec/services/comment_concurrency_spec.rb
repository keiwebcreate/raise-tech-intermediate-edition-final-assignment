require "rails_helper"

# コメントを書く・消すと、投稿を消すのが同時でも、デッドロックにならず、返信だけが残ることもない
# （database-design.md 7.2。どれも最初に投稿の行をロックする）
RSpec.describe "コメントの同時の書き込みと削除" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  let!(:user) { create(:user) }

  it "同じ番号を2つ同時に送っても、毎回1件で同じ id を返す" do
    target = create(:post, user: user)
    5.times do |n|
      ids = Queue.new
      request_key = format("%032x", n)
      actions = Array.new(2) do
        lambda do
          ids << CommentCreator.call(user: user, post_id: target.id,
                                     attributes: { content: "本文", request_key: request_key }).id
        end
      end
      expect(run_at_once(actions)).to eq([ :done, :done ])
      expect(Array.new(ids.size) { ids.pop }.uniq.size).to eq(1)
      expect(Comment.where(user: user, post: target, request_key: request_key).count).to eq(1)
    end
  end

  after { User.delete_all }

  # 6段の返信が付いた投稿
  def build_thread
    target = create(:post, user: user)
    list = [ create(:comment, post: target, user: user) ]
    5.times { list << create(:comment, parent_comment: list.last, user: user) }
    [ target, list ]
  end

  # 同時に始めて、それぞれの結果を返す。ApiError（404）だけは、相手が先に消した正しい結果として受ける
  def run_at_once(actions)
    ready = Queue.new
    start = Queue.new
    threads = actions.map do |action|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          action.call
          :done
        rescue ApiError => error
          error.status
        end
      end
    end
    actions.size.times { ready.pop }
    actions.size.times { start << true }
    threads.map(&:value)
  end

  # DB の接続は5つ（このテスト自身も使う）なので、4つずつ
  it "返信する・途中を消す・一番上を消す・投稿を消す、を同時にしても、失敗は「もうない」だけで何も残らない" do
    10.times do
      target, list = build_thread

      results = run_at_once([
        -> { CommentCreator.call(user: user, post_id: target.id, attributes: { content: "返信", parent_comment_id: list.last.id }) },
        -> { CommentRemover.call(user: user, comment_id: list[2].id) },
        -> { CommentRemover.call(user: user, comment_id: list.first.id) },
        -> { PostDeletionService.call(user: user, post_id: target.id) }
      ])

      expect(results - [ :done, :not_found ]).to be_empty
      expect(Post.exists?(target.id)).to be(false)
      expect(Comment.count).to eq(0)
    end
  end

  it "返信する・途中を消す・コメントにいいねする・投稿を消す、を同時にしても、500 にならない" do
    10.times do
      target, list = build_thread
      other = create(:user)

      results = run_at_once([
        -> { CommentCreator.call(user: user, post_id: target.id, attributes: { content: "返信", parent_comment_id: list.last.id }) },
        -> { CommentRemover.call(user: user, comment_id: list[1].id) },
        -> { CommentLikeCreator.call(user: other, comment_id: list.last.id) },
        -> { PostDeletionService.call(user: user, post_id: target.id) }
      ])

      expect(results - [ :done, :not_found ]).to be_empty
      expect(Comment.count).to eq(0)
      expect(CommentLike.count).to eq(0)
    end
  end
end
