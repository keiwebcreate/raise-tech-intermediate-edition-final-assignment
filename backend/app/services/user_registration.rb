# 新規登録（authentication.md 4.1）。入力の誤りは ActiveRecord::RecordInvalid（422 になる）
class UserRegistration
  def self.call(email:, password:, username:, display_name:)
    user = User.new(email: email, password: password, username: username, display_name: display_name)
    user.save!
    user
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じものが登録された（確かめたあとに、ほかの人が保存した）。
    # 保存のトランザクションの外で確かめ直して、「登録済み」の入力の誤りにする
    raise if user.valid?

    raise ActiveRecord::RecordInvalid.new(user)
  end
end
