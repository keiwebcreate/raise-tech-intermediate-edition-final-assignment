# タイムラインに並ぶ行（投稿とリポスト）の順と、続きの目印の前後。
# 並びは 日時↓ → 種類↓（リポストが先）→ id↓。include する側は TIMELINE_KIND（目印の種類 k）を決める。
# position は { t:, i:, k: }（目印の中身）。k がなければ投稿
module TimelineOrder
  extend ActiveSupport::Concern

  class_methods do
    def newest_first
      order(created_at: :desc, id: :desc)
    end

    # 目印より古いもの（一覧の続き）
    def older_than(position)
      beyond(position, :lt)
    end

    # 目印より新しいもの（新しい数）
    def newer_than(position)
      beyond(position, :gt)
    end

    private

    def beyond(position, comparison)
      kind = position.fetch(:k, Post::TIMELINE_KIND)
      time = arel_table[:created_at]
      same_time = time.eq(position[:t])
      further = time.public_send(comparison, position[:t])
      # 同じ日時の行：目印と同じ種類なら id で決まる。違う種類なら、種類の順で、全部入るか全部入らないか
      if self::TIMELINE_KIND == kind
        further = further.or(same_time.and(arel_table[:id].public_send(comparison, position[:i])))
      elsif self::TIMELINE_KIND.public_send(comparison == :lt ? :< : :>, kind)
        further = further.or(same_time)
      end
      where(further)
    end
  end
end
