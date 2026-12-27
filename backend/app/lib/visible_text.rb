# 見える文字があるかの確かめ（authentication.md 3.1、group.md 3章）。画面の shared/text.ts の hasVisibleCharacter と同じ
module VisibleText
  # 見えない文字は、空白・無視される文字（U+200B やハングルの詰め物 U+3164 など）・点字の空白（U+2800）。
  # それ以外の文字が1つでもあれば「ある」
  VISIBLE = /[^[:space:]\p{Default_Ignorable_Code_Point}\u2800]/

  def self.any?(text)
    text.to_s.match?(VISIBLE)
  end
end
