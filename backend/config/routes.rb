Rails.application.routes.draw do
  # Define your application routes per the DSL in https://guides.rubyonrails.org/routing.html

  # Reveal health status on /up that returns 200 if the app boots with no exceptions, otherwise 500.
  # Can be used by load balancers and uptime monitors to verify that the app is live.
  get "up" => "rails/health#show", as: :rails_health_check

  namespace :api do
    # 認証（authentication.md 8章）
    scope :auth, controller: :auth do
      get "csrf"
      post "signup"
      post "login"
      post "logout"
      post "refresh"
      get "me"
      get "withdrawal_preview"
      post "withdraw"
    end

    # 本・本棚（book.md 8章）。id は数字だけに当てる（"12abc" を 12 と読まない）。
    # search・import は {id} より前に書く
    scope format: false do
      scope :books, controller: :books do
        get "search"
        post "import"
        post "/", action: :create
        get ":id", action: :show, constraints: { id: /\d+/ }
        get ":id/reviews", action: :reviews, constraints: { id: /\d+/ }
        get ":id/posts", action: :posts, constraints: { id: /\d+/ }
        get ":id/events", action: :events, constraints: { id: /\d+/ }
      end
      # 投稿（post.md 7.2）
      scope :posts, controller: :posts do
        post "/", action: :create
        get ":id", action: :show, constraints: { id: /\d+/ }
        patch ":id", action: :update, constraints: { id: /\d+/ }
        delete ":id", action: :destroy, constraints: { id: /\d+/ }
      end
      # 記事の下書き（article.md 7.1）。本人だけ
      scope "articles/drafts", controller: :article_drafts do
        get "/", action: :index
        post "/", action: :create
        get ":id", action: :show, constraints: { id: /\d+/ }
        patch ":id", action: :update, constraints: { id: /\d+/ }
        delete ":id", action: :destroy, constraints: { id: /\d+/ }
      end
      # 記事（article.md 7.2）。読む・消すは、上の投稿の API
      scope :articles, controller: :articles do
        post "/", action: :create
        patch ":id", action: :update, constraints: { id: /\d+/ }
      end
      # イベントの申し込み・取り消し（event.md 7.2）。投稿の id で指す
      scope :posts, controller: :event_participations, constraints: { id: /\d+/ } do
        put ":id/participation", action: :update
        delete ":id/participation", action: :destroy
      end
      # 開催者のイベントの中止・参加者の一覧・複製の元・自分のイベント（event.md 7.2）
      scope :posts, controller: :events, constraints: { id: /\d+/ } do
        post ":id/event_cancellation", action: :cancellation
        get ":id/participants", action: :participants
        get ":id/event_copy", action: :copy
      end
      get "events", to: "events#index"
      # いいね（like.md 7章）
      scope :posts, controller: :post_likes, constraints: { id: /\d+/ } do
        put ":id/like", action: :update
        delete ":id/like", action: :destroy
        get ":id/likes", action: :index
      end
      # リポスト（repost.md 7章）
      scope :posts, controller: :reposts, constraints: { id: /\d+/ } do
        put ":id/repost", action: :update
        delete ":id/repost", action: :destroy
        get ":id/reposts", action: :index
      end
      # コメント（comment.md 7章）。投稿の下の URL と、コメントの id の URL がある
      scope :posts, controller: :comments, constraints: { id: /\d+/ } do
        get ":id/comments", action: :index
        post ":id/comments", action: :create
      end
      scope :comments, controller: :comments, constraints: { id: /\d+/ } do
        get ":id/replies", action: :replies
        delete ":id", action: :destroy
      end
      # コメントのいいね（like.md 7章）
      scope :comments, controller: :comment_likes, constraints: { id: /\d+/ } do
        put ":id/like", action: :update
        delete ":id/like", action: :destroy
        get ":id/likes", action: :index
      end
      # ハッシュタグ（hashtag.md 7章）。言葉は「.」を含んでも 404 にせず、空の一覧にする
      scope :hashtags, controller: :hashtags do
        get "/", action: :index
        get ":name/posts", action: :posts, constraints: { name: %r{[^/]+} }
      end
      # グループ（group.md 7章）。作る・読む・変える・消す。postable は {id} より前に書く
      scope :groups, controller: :groups do
        post "/", action: :create
        get "/", action: :index
        get "postable"
        get ":id", action: :show, constraints: { id: /\d+/ }
        patch ":id", action: :update, constraints: { id: /\d+/ }
        delete ":id", action: :destroy, constraints: { id: /\d+/ }
        get ":id/posts", action: :posts, constraints: { id: /\d+/ }
        get ":id/events", action: :events, constraints: { id: /\d+/ }
        get ":id/members", action: :members, constraints: { id: /\d+/ }
        get ":id/requests", action: :join_requests, constraints: { id: /\d+/ }
      end
      # 参加・退会・取り下げ・承認・お断り・外す。承認・お断り・外すは、相手をユーザー名で指す
      scope :groups, controller: :group_memberships, constraints: { id: /\d+/ } do
        put ":id/membership", action: :update
        delete ":id/membership", action: :destroy
        put ":id/members/:username", action: :approve
        delete ":id/members/:username", action: :remove
        delete ":id/requests/:username", action: :reject
      end
      # タイムライン（timeline.md 7章）
      scope :timeline, controller: :timeline do
        get "/", action: :index
        get "new_count"
      end
      # 通知（notification.md 7章）
      scope :notifications, controller: :notifications do
        get "/", action: :index
        get "unread_count"
        post "read"
      end
      scope :bookshelf, controller: :bookshelf, constraints: { book_id: /\d+/ } do
        put ":book_id", action: :update
        delete ":book_id", action: :destroy
      end
      scope :media, controller: :media do
        post "images" # 投稿の画像を一時置き場へ（post.md 7.1）
        post "covers" # 表紙の画像を一時置き場へ（同上）
        post "icons" # アイコンの画像を一時置き場へ（同上）
        post "videos" # 動画を一時置き場へ直接送るための URL（同上）
      end
      scope :users, controller: :users do
        get "/", action: :index # 検索（user-search.md 7章）
        patch "me", action: :update # 直せるのは自分だけ（ほかの人の名前への PATCH は作らない）
        get ":username", action: :show
        get ":username/posts", action: :posts
        get ":username/articles", action: :articles
        get ":username/bookshelf", action: :bookshelf
        get ":username/following", action: :following
        get ":username/followers", action: :followers
      end
      # フォローする・やめる（profile.md 7.2）
      scope :users, controller: :follows do
        put ":username/follow", action: :update
        delete ":username/follow", action: :destroy
      end
    end

    # ★いちばん最後に置く。上のどれにも当てはまらない /api の URL は 404 の JSON
    match "*path", to: "errors#not_found", via: :all
  end
end
