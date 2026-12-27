FactoryBot.define do
  factory :comment do
    # parent_comment を渡すと返信になり、投稿と一番上のコメントは返信先から決まる（余分な投稿を作らない）
    post { parent_comment&.post || association(:post) }
    user
    root_comment { parent_comment && (parent_comment.root_comment || parent_comment) }
    content { "コメント" }
  end
end
