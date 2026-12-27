require "rails_helper"

# グループの中身を返す API ごとに、実際の SQL の本数を比べる。
RSpec.describe "投稿の API：グループの読み込み回数", type: :request, openapi: false do
  include GroupPostsHelpers
  let(:viewer) { create(:user) }
  let(:book) { create(:book) }
  let(:group) { create(:group, owner: viewer) }

  def rows
    response.parsed_body.fetch("items").map { |item| item["post"] || item }
  end

  def read_count(path, expected)
    queries = recorded_sql { ActiveRecord::Base.uncached { get path } }
    expect(response).to have_http_status(:ok)
    expect(rows.map { |row| row.fetch("id") }).to match_array(expected.map(&:id))
    expect(rows.to_h { |row| [ row.fetch("id"), row.fetch("group") ] })
      .to eq(expected.to_h { |post| [ post.id, group_option(post.reload.group) ] })
    queries.count { |sql| sql.match?(/\ASELECT/i) }
  end

  def event_by_another_member
    author = create(:user)
    create(:group_membership, group: group, user: author)
    group_event(group: group, user: author)
  end

  %w[timeline book_posts book_events hashtag profile my_events].each do |place|
    description = {
      "timeline" => "グループの投稿を TimelineItem の形で返す",
      "book_posts" => "本に付いたグループの投稿を Post の形で返す",
      "book_events" => "本に付いたグループのイベントを Post の形で返す",
      "hashtag" => "ハッシュタグの付いたグループの投稿を返す",
      "profile" => "プロフィールのグループ投稿を TimelineItem の形で返す",
      "my_events" => "自分が開いたグループのイベントを返す"
    }.fetch(place)
    # group の object / null の両方を仕様書に残す。SQL 本数の確認は、従来どおり同じ例で行う。
    it description, openapi: true do
      Prosopite.pause do
        posts = 3.times.map do
          target = create(:post, group: group, user: viewer, book: book, post_type: "event", content: "#読書比較")
          create(:event, post: target)
          Post.transaction { HashtagRecorder.call(post: target, text: target.content) }
          target
        end
        path = case place
        when "timeline" then "/api/timeline?tab=groups"
        when "book_posts" then "/api/books/#{book.id}/posts"
        when "book_events" then "/api/books/#{book.id}/events"
        when "hashtag" then "/api/hashtags/#{ERB::Util.url_encode('読書比較')}/posts"
        when "profile" then "/api/users/#{viewer.username}/posts"
        else "/api/events?tab=hosting"
        end
        sign_in(viewer)
        get path # スキーマや認証の初回の読み込みを先に済ませる
        single = read_count(path, posts)
        posts.drop(1).each { |post| post.update!(group: create(:group, owner: viewer)) }
        multiple = read_count(path, posts)
        expect(single).to be_positive
        expect(multiple).to eq(single)
      end
    end
  end

  %w[posts events].each do |section|
    it "グループの #{section}：別々の投稿者の1件と3件で SQL の本数は同じ" do
      Prosopite.pause do
        event = event_by_another_member
        posts = [ event.post ]
        sign_in(viewer)
        path = "/api/groups/#{group.id}/#{section}"
        get path
        single = read_count(path, posts)
        2.times { posts << event_by_another_member.post }
        multiple = read_count(path, posts)
        expect(posts.map(&:user_id).uniq.size).to eq(3)
        expect(single).to be_positive
        expect(multiple).to eq(single)
      end
    end
  end
end
