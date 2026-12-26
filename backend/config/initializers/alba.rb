# JSON を作る Alba の設定（detailed-design.md 2.2・4.1）
# active_support にしないと、日時が "2026-12-20 05:00:00 UTC" の形になる（ISO 8601 にならない）
Alba.inflector = :active_support
Alba.backend = :active_support
