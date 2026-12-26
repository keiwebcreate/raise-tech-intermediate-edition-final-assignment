# Me（ログインしている自分。detailed-design.md 3.1）。メールアドレスを返すのはここだけ
class MeResource < UserSummaryResource
  attributes :email
end
