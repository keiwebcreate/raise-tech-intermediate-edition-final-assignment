# Hashtag（detailed-design.md 3.6）。名前だけを返す。
# 投稿の数や最後に使われた日時は返さない（見てはいけない投稿で使われたことが漏れるため。hashtag.md 4.3）
class HashtagResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :name
end
