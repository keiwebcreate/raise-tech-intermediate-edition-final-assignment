# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_31_000010) do
  create_table "article_drafts", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "group_id"
    t.bigint "book_id"
    t.string "title", limit: 100, null: false
    t.string "header_image_key"
    t.json "blocks", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["book_id"], name: "index_article_drafts_on_book_id"
    t.index ["group_id"], name: "index_article_drafts_on_group_id"
    t.index ["user_id", "updated_at"], name: "index_article_drafts_on_user_id_and_updated_at"
  end

  create_table "articles", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.string "title", limit: 100, null: false
    t.string "header_image_key"
    t.json "blocks", null: false
    t.string "excerpt", limit: 101, null: false
    t.integer "char_count", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["post_id"], name: "index_articles_on_post_id", unique: true
  end

  create_table "books", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.string "source", limit: 10, null: false
    t.string "ndl_id"
    t.string "isbn13", limit: 13
    t.string "title", limit: 500, null: false
    t.string "authors", limit: 500
    t.string "publisher"
    t.integer "published_year", limit: 2
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["isbn13"], name: "index_books_on_isbn13", unique: true
    t.index ["ndl_id"], name: "index_books_on_ndl_id", unique: true
    t.check_constraint "(`source` = _utf8mb4'ndl') = (`ndl_id` is not null)", name: "books_ndl_id"
    t.check_constraint "`source` in (_utf8mb4'ndl',_utf8mb4'manual')", name: "books_source"
  end

  create_table "bookshelf_entries", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "book_id", null: false
    t.string "status", limit: 20, null: false
    t.integer "rating", limit: 1
    t.string "review", limit: 1000
    t.boolean "is_public", default: true, null: false
    t.string "cover_image_key"
    t.datetime "finished_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["book_id", "is_public", "status"], name: "index_bookshelf_entries_on_book_id_and_is_public_and_status"
    t.index ["book_id", "is_public", "updated_at"], name: "idx_on_book_id_is_public_updated_at_dc31c7dc09"
    t.index ["cover_image_key"], name: "index_bookshelf_entries_on_cover_image_key", unique: true
    t.index ["user_id", "book_id"], name: "index_bookshelf_entries_on_user_id_and_book_id", unique: true
    t.index ["user_id", "status", "finished_at"], name: "index_bookshelf_entries_on_user_id_and_status_and_finished_at"
    t.check_constraint "(`finished_at` is null) or (`status` = _utf8mb4'read')", name: "bookshelf_entries_finished_at_only_read"
    t.check_constraint "(`rating` is null) or (`status` = _utf8mb4'read')", name: "bookshelf_entries_rating_only_read"
    t.check_constraint "`rating` between 1 and 5", name: "bookshelf_entries_rating_range"
    t.check_constraint "`status` in (_utf8mb4'want_to_read',_utf8mb4'reading',_utf8mb4'read')", name: "bookshelf_entries_status"
  end

  create_table "comment_likes", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "comment_id", null: false
    t.bigint "user_id", null: false
    t.datetime "created_at", null: false
    t.index ["comment_id", "id"], name: "index_comment_likes_on_comment_id_and_id"
    t.index ["comment_id", "user_id"], name: "index_comment_likes_on_comment_id_and_user_id", unique: true
    t.index ["user_id"], name: "index_comment_likes_on_user_id"
  end

  create_table "comments", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.bigint "user_id", null: false
    t.bigint "parent_comment_id"
    t.bigint "root_comment_id"
    t.string "content", limit: 280, null: false
    t.datetime "created_at", null: false
    t.string "request_key", limit: 32
    t.index ["parent_comment_id"], name: "index_comments_on_parent_comment_id"
    t.index ["post_id", "parent_comment_id", "created_at", "id"], name: "idx_on_post_id_parent_comment_id_created_at_id_af47e05cbd"
    t.index ["root_comment_id", "created_at", "id"], name: "index_comments_on_root_comment_id_and_created_at_and_id"
    t.index ["user_id", "post_id", "request_key"], name: "index_comments_on_user_id_and_post_id_and_request_key", unique: true
    t.index ["user_id"], name: "index_comments_on_user_id"
    t.check_constraint "(`parent_comment_id` is null) = (`root_comment_id` is null)", name: "comments_parent_and_root"
  end

  create_table "event_participations", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "event_id", null: false
    t.bigint "user_id", null: false
    t.string "status", limit: 20, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["event_id", "status", "created_at", "id"], name: "idx_on_event_id_status_created_at_id_a7814fac5d"
    t.index ["event_id", "user_id"], name: "index_event_participations_on_event_id_and_user_id", unique: true
    t.index ["user_id", "status"], name: "index_event_participations_on_user_id_and_status"
    t.check_constraint "`status` in (_utf8mb4'participating',_utf8mb4'waiting')", name: "event_participations_status"
  end

  create_table "events", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.string "title", limit: 50, null: false
    t.datetime "starts_at", null: false
    t.datetime "ends_at", null: false
    t.string "location_type", limit: 10, null: false
    t.string "venue", limit: 100
    t.string "online_url", limit: 500
    t.integer "capacity", limit: 2, null: false
    t.datetime "deadline_at", null: false
    t.datetime "canceled_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["post_id"], name: "index_events_on_post_id", unique: true
    t.index ["starts_at"], name: "index_events_on_starts_at"
    t.check_constraint "((`location_type` = _utf8mb4'venue') and (`venue` is not null) and (`online_url` is null)) or ((`location_type` = _utf8mb4'online') and (`online_url` is not null) and (`venue` is null))", name: "events_location"
    t.check_constraint "`capacity` between 2 and 100", name: "events_capacity"
    t.check_constraint "`deadline_at` <= `starts_at`", name: "events_deadline_before_start"
    t.check_constraint "`ends_at` > `starts_at`", name: "events_ends_after_start"
    t.check_constraint "`online_url` like _utf8mb4'https://%'", name: "events_online_url_https"
  end

  create_table "follows", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "follower_id", null: false
    t.bigint "following_id", null: false
    t.datetime "created_at", null: false
    t.index ["follower_id", "following_id"], name: "index_follows_on_follower_id_and_following_id", unique: true
    t.index ["follower_id", "id"], name: "index_follows_on_follower_id_and_id"
    t.index ["following_id", "id"], name: "index_follows_on_following_id_and_id"
    t.check_constraint "`follower_id` <> `following_id`", name: "follows_not_self"
  end

  create_table "group_memberships", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "group_id", null: false
    t.bigint "user_id", null: false
    t.string "status", limit: 10, null: false
    t.datetime "joined_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["group_id", "status", "joined_at"], name: "index_group_memberships_on_group_id_and_status_and_joined_at"
    t.index ["group_id", "user_id"], name: "index_group_memberships_on_group_id_and_user_id", unique: true
    t.index ["user_id", "status", "joined_at"], name: "index_group_memberships_on_user_id_and_status_and_joined_at"
    t.check_constraint "(`status` = _utf8mb4'member') = (`joined_at` is not null)", name: "group_memberships_joined_at"
    t.check_constraint "`status` in (_utf8mb4'member',_utf8mb4'pending')", name: "group_memberships_status"
  end

  create_table "groups", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "owner_id", null: false
    t.string "name", limit: 50, null: false
    t.string "name_normalized", limit: 200, null: false
    t.string "description", limit: 500
    t.string "join_policy", limit: 10, default: "open", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_at"], name: "index_groups_on_created_at"
    t.index ["owner_id"], name: "index_groups_on_owner_id"
    t.check_constraint "`join_policy` in (_utf8mb4'open',_utf8mb4'approval')", name: "groups_join_policy"
  end

  create_table "hashtags", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.string "name", limit: 30, null: false
    t.datetime "last_used_at", null: false
    t.datetime "created_at", null: false
    t.index ["name"], name: "index_hashtags_on_name", unique: true
  end

  create_table "notifications", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "recipient_id", null: false
    t.bigint "actor_id"
    t.string "notification_type", limit: 40, null: false
    t.bigint "post_id"
    t.bigint "comment_id"
    t.bigint "group_id"
    t.string "subject_text", limit: 50
    t.string "excerpt", limit: 31
    t.string "dedupe_key", limit: 100
    t.datetime "read_at"
    t.datetime "created_at", null: false
    t.index ["actor_id"], name: "index_notifications_on_actor_id"
    t.index ["comment_id"], name: "index_notifications_on_comment_id"
    t.index ["created_at"], name: "index_notifications_on_created_at"
    t.index ["dedupe_key"], name: "index_notifications_on_dedupe_key", unique: true
    t.index ["group_id"], name: "index_notifications_on_group_id"
    t.index ["post_id"], name: "index_notifications_on_post_id"
    t.index ["recipient_id", "id"], name: "index_notifications_on_recipient_id_and_id"
    t.index ["recipient_id", "read_at"], name: "index_notifications_on_recipient_id_and_read_at"
    t.check_constraint "`notification_type` in (_utf8mb4'post_liked',_utf8mb4'comment_liked',_utf8mb4'post_commented',_utf8mb4'comment_replied',_utf8mb4'followed',_utf8mb4'post_reposted',_utf8mb4'event_applied',_utf8mb4'event_waitlisted',_utf8mb4'event_participation_canceled',_utf8mb4'event_promoted',_utf8mb4'event_time_changed',_utf8mb4'event_place_changed',_utf8mb4'event_canceled',_utf8mb4'event_application_revoked',_utf8mb4'group_join_requested',_utf8mb4'group_join_approved',_utf8mb4'group_deleted')", name: "notifications_type"
  end

  create_table "post_hashtags", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.bigint "hashtag_id", null: false
    t.datetime "created_at", null: false
    t.index ["hashtag_id", "post_id"], name: "index_post_hashtags_on_hashtag_id_and_post_id"
    t.index ["post_id", "hashtag_id"], name: "index_post_hashtags_on_post_id_and_hashtag_id", unique: true
  end

  create_table "post_likes", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.bigint "user_id", null: false
    t.datetime "created_at", null: false
    t.index ["post_id", "id"], name: "index_post_likes_on_post_id_and_id"
    t.index ["post_id", "user_id"], name: "index_post_likes_on_post_id_and_user_id", unique: true
    t.index ["user_id"], name: "index_post_likes_on_user_id"
  end

  create_table "post_media", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.string "media_type", limit: 10, null: false
    t.string "s3_key", null: false
    t.integer "position", limit: 1, null: false
    t.datetime "created_at", null: false
    t.index ["post_id", "position"], name: "index_post_media_on_post_id_and_position", unique: true
    t.index ["s3_key"], name: "index_post_media_on_s3_key", unique: true
    t.check_constraint "`media_type` in (_utf8mb4'image',_utf8mb4'video')", name: "post_media_media_type"
    t.check_constraint "`position` between 1 and 4", name: "post_media_position"
  end

  create_table "posts", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "book_id"
    t.string "post_type", limit: 10, null: false
    t.string "content", limit: 280
    t.datetime "edited_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "request_key", limit: 32
    t.bigint "group_id"
    t.index ["book_id", "created_at", "id"], name: "index_posts_on_book_id_and_created_at_and_id"
    t.index ["group_id", "created_at", "id"], name: "index_posts_on_group_id_and_created_at_and_id"
    t.index ["user_id", "created_at", "id"], name: "index_posts_on_user_id_and_created_at_and_id"
    t.index ["user_id", "request_key"], name: "index_posts_on_user_id_and_request_key", unique: true
    t.check_constraint "(`post_type` = _utf8mb4'article') = (`content` is null)", name: "posts_content_by_type"
    t.check_constraint "`post_type` in (_utf8mb4'normal',_utf8mb4'event',_utf8mb4'article')", name: "posts_post_type"
  end

  create_table "refresh_tokens", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.string "token_hash", limit: 64, null: false
    t.datetime "expires_at", null: false
    t.datetime "revoked_at"
    t.datetime "created_at", null: false
    t.index ["expires_at"], name: "index_refresh_tokens_on_expires_at"
    t.index ["token_hash"], name: "index_refresh_tokens_on_token_hash", unique: true
    t.index ["user_id"], name: "index_refresh_tokens_on_user_id"
  end

  create_table "reposts", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.bigint "post_id", null: false
    t.bigint "user_id", null: false
    t.datetime "created_at", null: false
    t.index ["created_at", "id"], name: "index_reposts_on_created_at_and_id"
    t.index ["post_id", "id"], name: "index_reposts_on_post_id_and_id"
    t.index ["post_id", "user_id"], name: "index_reposts_on_post_id_and_user_id", unique: true
    t.index ["user_id", "created_at", "id"], name: "index_reposts_on_user_id_and_created_at_and_id"
  end

  create_table "users", charset: "utf8mb4", collation: "utf8mb4_0900_bin", force: :cascade do |t|
    t.string "email", limit: 254, null: false
    t.string "password_digest", null: false
    t.string "username", limit: 15, null: false
    t.string "display_name", limit: 50, null: false
    t.string "display_name_normalized", limit: 200, null: false
    t.string "bio", limit: 160
    t.string "icon_image_key"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["email"], name: "index_users_on_email", unique: true
    t.index ["username"], name: "index_users_on_username", unique: true
    t.check_constraint "`email` = lower(`email`)", name: "users_email_lower"
    t.check_constraint "`username` = lower(`username`)", name: "users_username_lower"
  end

  add_foreign_key "article_drafts", "books"
  add_foreign_key "article_drafts", "groups", on_delete: :nullify
  add_foreign_key "article_drafts", "users", on_delete: :cascade
  add_foreign_key "articles", "posts", on_delete: :cascade
  add_foreign_key "bookshelf_entries", "books"
  add_foreign_key "bookshelf_entries", "users", on_delete: :cascade
  add_foreign_key "comment_likes", "comments", on_delete: :cascade
  add_foreign_key "comment_likes", "users", on_delete: :cascade
  add_foreign_key "comments", "comments", column: "parent_comment_id", on_delete: :cascade
  add_foreign_key "comments", "comments", column: "root_comment_id", on_delete: :cascade
  add_foreign_key "comments", "posts", on_delete: :cascade
  add_foreign_key "comments", "users", on_delete: :cascade
  add_foreign_key "event_participations", "events", on_delete: :cascade
  add_foreign_key "event_participations", "users", on_delete: :cascade
  add_foreign_key "events", "posts", on_delete: :cascade
  add_foreign_key "follows", "users", column: "follower_id", on_delete: :cascade
  add_foreign_key "follows", "users", column: "following_id", on_delete: :cascade
  add_foreign_key "group_memberships", "groups", on_delete: :cascade
  add_foreign_key "group_memberships", "users", on_delete: :cascade
  add_foreign_key "groups", "users", column: "owner_id", on_delete: :cascade
  add_foreign_key "notifications", "comments", on_delete: :cascade
  add_foreign_key "notifications", "groups", on_delete: :cascade
  add_foreign_key "notifications", "posts", on_delete: :nullify
  add_foreign_key "notifications", "users", column: "actor_id", on_delete: :cascade
  add_foreign_key "notifications", "users", column: "recipient_id", on_delete: :cascade
  add_foreign_key "post_hashtags", "hashtags"
  add_foreign_key "post_hashtags", "posts", on_delete: :cascade
  add_foreign_key "post_likes", "posts", on_delete: :cascade
  add_foreign_key "post_likes", "users", on_delete: :cascade
  add_foreign_key "post_media", "posts", on_delete: :cascade
  add_foreign_key "posts", "books"
  add_foreign_key "posts", "groups", on_delete: :cascade
  add_foreign_key "posts", "users", on_delete: :cascade
  add_foreign_key "refresh_tokens", "users", on_delete: :cascade
  add_foreign_key "reposts", "posts", on_delete: :cascade
  add_foreign_key "reposts", "users", on_delete: :cascade
end
