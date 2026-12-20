require "rails_helper"

# DB の照合順序（文字の比べ方）の見張り。
# MySQL の初期の utf8mb4_0900_ai_ci は「は＝ば」「あ＝ア」と同じに扱うので使わない。
# database.yml の collation の指定で、テストの DB が utf8mb4_0900_bin で作られていることを確かめる（database-design.md 1章）。
# CI の MySQL は初期の照合順序なので、database.yml の指定が消えたらここで失敗する。
RSpec.describe "DB の照合順序" do
  it "テストの DB は utf8mb4_0900_bin で作られている" do
    collation = ActiveRecord::Base.connection.select_value("SELECT @@collation_database")

    expect(collation).to eq("utf8mb4_0900_bin")
  end

  it "「は」と「ば」は別の文字として比べられる" do
    same = ActiveRecord::Base.connection.select_value("SELECT 'は' = 'ば'")

    expect(same).to eq(0)
  end
end
