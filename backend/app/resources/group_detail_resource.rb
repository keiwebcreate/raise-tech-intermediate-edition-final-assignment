# 1件の Group の返事（GET・POST・PATCH /api/groups、参加・退会。detailed-design.md 3.6）。
# 一覧の Group には入れないので、クラスを分ける。params は stats と applications_to_cancel
class GroupDetailResource < GroupResource
  # いま退会すると取り消しになる申し込みの数（退会の確認の文に出す）
  attribute(:applications_to_cancel) { params.fetch(:applications_to_cancel) }
end
