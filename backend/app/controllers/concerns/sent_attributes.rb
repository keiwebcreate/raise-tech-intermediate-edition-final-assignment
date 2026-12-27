# 送られた項目だけを、型を変えずに取り出す。params.permit は違う型（配列など）を黙って落とし、
# 「送られていない」と区別できなくなるので使わない。型の確かめはサービスで行う（決めた項目しか渡さない）
module SentAttributes
  private

  def sent_attributes(*names)
    params.to_unsafe_h.symbolize_keys.slice(*names)
  end
end
