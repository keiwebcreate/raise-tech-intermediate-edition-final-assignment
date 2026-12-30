# 各一覧の request spec で明示的に使う。
RSpec.shared_examples "記事カードの一覧（PR A）" do |mode|
  include ArticleHelpers
  let(:article_reader) { create(:user) }
  let(:article_author) { create(:user) }
  let(:article_book) { create(:book) }
  let(:article_group) { create(:group, owner: article_reader) }

  before { sign_in(article_reader) }

  define_method(:add_list_article) do |**attributes|
    row = published_article(user: article_author,
                            post_attributes: { book: article_book, group: (article_group unless mode == :timeline), **attributes },
                            blocks: [ paragraph("#articlelist") ])
    Prosopite.pause { Post.transaction { HashtagRecorder.call(post: row.post, text: "#articlelist") } }
    row
  end

  define_method(:get_article_list) do
    case mode
    when :timeline then get "/api/timeline"
    when :group then get "/api/groups/#{article_group.id}/posts"
    when :book then get "/api/books/#{article_book.id}/posts"
    when :hashtag then get "/api/hashtags/articlelist/posts"
    when :repost then get "/api/users/#{article_reader.username}/posts"
    end
  end

  define_method(:article_list_rows) do
    response.parsed_body.fetch("items").map { |item| %i[timeline repost].include?(mode) ? item.fetch("post") : item }
  end

  it "#{mode} に記事カードが出て blocks を読む SQL はない" do
    article = add_list_article
    create(:repost, post: article.post, user: article_reader) if mode == :repost
    queries = recorded_sql { get_article_list }
    expect(response).to have_http_status(:ok)
    expect_article_card(article_list_rows.find { |row| row.fetch("id") == article.post_id }, article)
    expect_no_article_body_sql(queries)
  end

  it "#{mode} は記事1件と3件で SQL 本数が増えず、全文も読まない" do
    article = add_list_article
    create(:repost, post: article.post, user: article_reader) if mode == :repost
    counts = []
    # 同じURLを2回読むことだけで Prosopite が反応するため、実SQLの本数を直接比較する。
    Prosopite.pause do
      ActiveRecord::Base.uncached do
        first = recorded_sql { get_article_list }
        expect(response).to have_http_status(:ok)
        expect(article_list_rows.size).to eq(1)
        expect_no_article_body_sql(first)
        2.times do
          added = add_list_article
          create(:repost, post: added.post, user: article_reader) if mode == :repost
        end
        last = recorded_sql { get_article_list }
        expect(response).to have_http_status(:ok)
        expect(article_list_rows.size).to eq(3)
        expect_no_article_body_sql(last)
        counts = [ first, last ].map { |queries| queries.grep(/\ASELECT/i).size }
      end
    end
    expect(counts.last).to eq(counts.first)
  end

  it "#{mode} に他人の承認制記事も、その古いリポストも漏れない" do
    article = add_list_article(group: article_group)
    create(:repost, post: article.post, user: article_reader)
    # 公開時のリポストが残ったまま承認制に変わった場合。
    article_group.update!(join_policy: "approval")
    outsider = create(:user)
    sign_in(outsider)
    get_article_list
    if mode == :group
      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body.fetch("code")).to eq("GROUP_MEMBERS_ONLY")
    else
      expect(response).to have_http_status(:ok)
      expect(article_list_rows.map { |row| row.fetch("id") }).not_to include(article.post_id)
    end
    expect(response.body).not_to include("#articlelist", "記事の題名")
  end
end
