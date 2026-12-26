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
    end

    # ★いちばん最後に置く。上のどれにも当てはまらない /api の URL は 404 の JSON
    match "*path", to: "errors#not_found", via: :all
  end
end
