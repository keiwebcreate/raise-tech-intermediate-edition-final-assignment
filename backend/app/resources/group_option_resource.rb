# GroupOption（投稿の上に出すグループと、「出す場所」の選択肢。detailed-design.md 3.6）
class GroupOptionResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :name, :join_policy
end
