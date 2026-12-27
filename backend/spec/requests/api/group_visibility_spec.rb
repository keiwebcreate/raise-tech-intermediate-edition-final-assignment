require "rails_helper"

# #86「漏れのテスト」の全マス。操作を分け、各例で元の状態を作り直す。
RSpec.describe "承認制グループの中身が漏れない", type: :request, openapi: false do
  include GroupPostsHelpers
  let(:group) { create(:group, :approval) }
  let(:author) { create(:user) }
  let(:member) { create(:user) }
  let(:pending) { create(:user) }
  let(:stranger) { create(:user) }
  let(:book) { create(:book) }
  let(:secrets) { %w[極秘通常本文 極秘イベント本文 極秘専用タグ 極秘親コメント 極秘返信 極秘題名 極秘会場] }
  let(:common_tag) { "共通読書" }
  let(:normal) { @normal }
  let(:event_post) { @event.post }
  let(:outside) { @outside }

  before do
    Prosopite.pause do
      create(:group_membership, group: group, user: member)
      create(:group_membership, :pending, group: group, user: pending)
      membership = create(:group_membership, group: group, user: author)
      @normal = create(:post, group: group, user: author, book: book, content: "極秘通常本文 #極秘専用タグ #共通読書")
      @event = create(:event, title: "極秘題名", venue: "極秘会場", post: create(:post, group: group, user: author,
        book: book, post_type: "event", content: "極秘イベント本文 #極秘専用タグ #共通読書"))
      @outside = create(:post, user: author, book: book, content: "外の投稿 #共通読書")
      [ normal, event_post, outside ].each do |target|
        Post.transaction { HashtagRecorder.call(post: target, text: target.content) }
      end
      @comments = [ normal, event_post ].to_h do |target|
        top = create(:comment, post: target, user: author, content: "極秘親コメント")
        create(:comment, parent_comment: top, user: member, content: "極秘返信")
        create(:post_like, post: target, user: author)
        create(:comment_like, comment: top, user: author)
        [ target.id, top ]
      end
      membership.destroy! # 在籍中に書き、そのあと抜けた投稿者
    end
  end

  def assert_no_secret
    secrets.each { |word| expect(response.body).not_to include(word) }
  end

  def assert_hidden(code, status = :not_found)
    expect(response).to have_http_status(status)
    expect(response.parsed_body.fetch("code")).to eq(code)
    assert_no_secret
  end

  def comment_of(target)
    @comments.fetch(target.id)
  end

  %w[owner member author pending stranger].each do |role|
    context "見る人=#{role}" do
      let(:viewer) { role == "owner" ? group.owner : public_send(role) }
      let(:allowed) { %w[owner member author].include?(role) }
      before { sign_in(viewer) }

      %w[normal event_post].each do |kind|
        context "投稿=#{kind}" do
          let(:target) { public_send(kind) }

          it "詳細" do
            get "/api/posts/#{target.id}"
            if allowed
              expect(response).to have_http_status(:ok)
              expect(response.parsed_body).to include("id" => target.id, "content" => target.content,
                "group" => group_option(group), "canDelete" => %w[author owner].include?(role))
            else
              assert_hidden("POST_NOT_FOUND")
            end
          end

          [ :put, :delete ].each do |method|
            it "投稿のいいね #{method}" do
              create(:post_like, post: target, user: viewer) if method == :delete && role != "author"
              before_count = PostLike.where(post: target).count
              public_send(method, "/api/posts/#{target.id}/like")
              if allowed
                expect(response).to have_http_status(:ok)
                expect(response.parsed_body["liked"]).to be(method == :put)
                expect(PostLike.exists?(post: target, user: viewer)).to be(method == :put)
              else
                assert_hidden("POST_NOT_FOUND")
                expect(PostLike.where(post: target).count).to eq(before_count)
              end
            end
          end

          it "投稿のいいねした人" do
            get "/api/posts/#{target.id}/likes"
            if allowed
              expect(response).to have_http_status(:ok)
              expect(response.parsed_body.fetch("items").map { |item| item["id"] }).to include(author.id)
            else
              assert_hidden("POST_NOT_FOUND")
            end
          end

          it "コメント一覧" do
            get "/api/posts/#{target.id}/comments"
            if allowed
              expect(response).to have_http_status(:ok)
              expect(response.parsed_body.fetch("items").map { |item| item["content"] }).to include("極秘親コメント")
            else
              assert_hidden("POST_NOT_FOUND")
            end
          end

          [ false, true ].each do |reply|
            it "コメントを書く reply=#{reply}" do
              input = { content: "新しいコメント" }
              input[:parentCommentId] = comment_of(target).id if reply
              count = Comment.count
              post "/api/posts/#{target.id}/comments", params: input, as: :json
              if allowed
                expect(response).to have_http_status(:created)
                expect(Comment.count).to eq(count + 1)
                expect(Comment.order(:id).last.user_id).to eq(viewer.id)
              else
                assert_hidden("POST_NOT_FOUND")
                expect(Comment.count).to eq(count)
              end
            end
          end

          it "返信一覧" do
            get "/api/comments/#{comment_of(target).id}/replies"
            if allowed
              expect(response).to have_http_status(:ok)
              expect(response.parsed_body.fetch("items").map { |item| item["content"] }).to include("極秘返信")
            else
              assert_hidden("COMMENT_NOT_FOUND")
            end
          end

          [ :put, :delete, :get ].each do |method|
            it "コメントのいいね #{method}" do
              top = comment_of(target)
              create(:comment_like, comment: top, user: viewer) if method == :delete && role != "author"
              count = CommentLike.count
              suffix = method == :get ? "likes" : "like"
              public_send(method, "/api/comments/#{top.id}/#{suffix}")
              if allowed
                expect(response).to have_http_status(:ok)
                if method == :get
                  expect(response.parsed_body.fetch("items").map { |item| item["id"] }).to include(author.id)
                else
                  expect(CommentLike.exists?(comment: top, user: viewer)).to be(method == :put)
                end
              else
                assert_hidden("COMMENT_NOT_FOUND")
                expect(CommentLike.count).to eq(count)
              end
            end
          end
        end
      end

      it "申し込み" do
        put "/api/posts/#{event_post.id}/participation"
        if role == "author"
          assert_hidden("HOST_CANNOT_APPLY", :unprocessable_content)
        elsif allowed
          expect(response).to have_http_status(:ok)
          expect(EventParticipation.where(event: @event, user: viewer).pluck(:status)).to eq([ "participating" ])
        else
          assert_hidden("POST_NOT_FOUND")
          expect(EventParticipation.where(event: @event, user: viewer)).to be_empty
        end
      end

      it "取り消し" do
        row = create(:event_participation, event: @event, user: viewer) unless role == "author"
        delete "/api/posts/#{event_post.id}/participation"
        if allowed
          expect(response).to have_http_status(:ok)
          expect(EventParticipation.where(event: @event, user: viewer)).to be_empty
        else
          assert_hidden("POST_NOT_FOUND")
          expect(EventParticipation.exists?(row.id)).to be(true)
        end
      end

      it "参加者の一覧" do
        create(:event_participation, event: @event, user: member)
        get "/api/posts/#{event_post.id}/participants"
        if allowed
          expect(response).to have_http_status(:ok)
          expect(response.body).to include(member.username)
        else
          assert_hidden("POST_NOT_FOUND")
        end
      end

      it "中止は抜けた開催者だけ" do
        post "/api/posts/#{event_post.id}/event_cancellation"
        if role == "author"
          expect(response).to have_http_status(:ok)
          expect(@event.reload.canceled_at).to be_present
        else
          assert_hidden("POST_NOT_FOUND")
          expect(@event.reload.canceled_at).to be_nil
        end
      end

      %w[all following groups].each do |tab|
        it "タイムライン #{tab}" do
          create(:follow, follower: viewer, following: author) unless role == "author"
          get "/api/timeline", params: { tab: tab }
          expect(response).to have_http_status(:ok)
          ids = response.parsed_body.fetch("items").map { |item| item.dig("post", "id") }
          expected = tab == "groups" ? (%w[owner member].include?(role) ? [ normal.id, event_post.id ] : []) : [ outside.id ]
          expect(ids).to match_array(expected)
          assert_no_secret if tab != "groups" || !%w[owner member].include?(role)
        end

        it "タイムライン #{tab} の new_count" do
          create(:follow, follower: viewer, following: author) unless role == "author"
          get "/api/timeline/new_count", params: { tab: tab }
          expect(response).to have_http_status(:ok)
          expected = tab == "groups" ? (%w[owner member].include?(role) ? 2 : 0) : (role == "author" ? 0 : 1)
          expect(response.parsed_body).to eq("count" => expected)
          assert_no_secret
        end
      end

      %w[profile book_posts book_events hashtag_posts].each do |place|
        it "一覧 #{place}" do
          path = case place
          when "profile" then "/api/users/#{author.username}/posts"
          when "book_posts" then "/api/books/#{book.id}/posts"
          when "book_events" then "/api/books/#{book.id}/events"
          else "/api/hashtags/#{ERB::Util.url_encode(common_tag)}/posts"
          end
          get path
          expect(response).to have_http_status(:ok)
          expected = place == "book_events" ? (allowed ? [ event_post.id ] : []) :
            (allowed ? [ normal.id, event_post.id, outside.id ] : [ outside.id ])
          expect(response.parsed_body.fetch("items").map { |item| (item["post"] || item)["id"] }).to match_array(expected)
          assert_no_secret unless allowed
        end
      end

      it "グループだけで使ったハッシュタグの検索" do
        get "/api/hashtags", params: { q: "極秘" }
        expect(response).to have_http_status(:ok)
        names = response.parsed_body.fetch("items").map { |item| item["name"] }
        expect(names).to eq(allowed ? [ "極秘専用タグ" ] : [])
        assert_no_secret unless allowed
      end

      it "開いた自分のイベント" do
        get "/api/events", params: { tab: "hosting" }
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body.fetch("items").map { |item| item["id"] }).to eq(role == "author" ? [ event_post.id ] : [])
        assert_no_secret unless role == "author"
      end

      %w[posts events].each do |section|
        it "グループ内 #{section}" do
          get "/api/groups/#{group.id}/#{section}"
          if %w[owner member].include?(role)
            expect(response).to have_http_status(:ok)
            expect(response.parsed_body.fetch("items").map { |item| item["id"] })
              .to match_array(section == "posts" ? [ normal.id, event_post.id ] : [ event_post.id ])
          else
            assert_hidden("GROUP_MEMBERS_ONLY", :conflict)
          end
        end
      end
    end
  end

  it "見られなくなった投稿でも、抜けた人が前に書いたコメントは本人が消せる" do
    own_comment = create(:comment, post: normal, user: member)
    GroupMembership.where(group: group, user: member).delete_all
    sign_in(member)
    delete "/api/comments/#{own_comment.id}"
    expect(response).to have_http_status(:no_content)
    expect(Comment.exists?(own_comment.id)).to be(false)
    expect(Comment.exists?(comment_of(normal).id)).to be(true)
  end
end
