# フォローをやめる（profile.md 7章）。フォローしていなくても何もしないで終わる
class FollowRemover
  def self.call(user:, target:)
    follow = Follow.where(follower_id: user.id, following_id: target.id)
    begin
      follow.delete_all
    rescue ActiveRecord::Deadlocked
      # 相手の退会の連鎖削除とは、follows の行をロックする順が逆になり、こちらが負けることがある。
      # 1回だけやり直す（やり直しは退会の確定を待って、0件で終わる）。また同じなら、そのまま投げる
      follow.delete_all
    end
  end
end
