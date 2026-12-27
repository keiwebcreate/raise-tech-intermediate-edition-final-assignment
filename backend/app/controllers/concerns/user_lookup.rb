# URL のユーザー名から人を探す（detailed-design.md 2.1）。me はログインしている自分
module UserLookup
  private

  # 大文字の URL でも同じ人（User の normalizes がそろえる）。いなければ 404
  def target_user
    return current_user if params[:username] == "me"

    User.find_by(username: params[:username]) || raise(ApiError.user_not_found)
  end
end
