FactoryBot.define do
  factory :bookshelf_entry do
    user
    book
    status { "reading" }
    is_public { true }
  end
end
