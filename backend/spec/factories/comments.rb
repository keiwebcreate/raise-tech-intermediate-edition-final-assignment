FactoryBot.define do
  factory :comment do
    post
    user
    content { "コメント" }

    # parent_comment を渡すと返信になり、投稿と一番上のコメントは返信先から決まる
    after(:build) do |comment|
      parent = comment.parent_comment
      next unless parent

      comment.post = parent.post
      comment.root_comment = parent.root_comment || parent
    end
  end
end
