# NDL サーチの代わりの返事（WebMock）。本物は呼ばない
module NdlStubs
  NDL_URL = "https://ndlsearch.ndl.go.jp/api/opensearch".freeze

  def ndl_xml(name)
    Rails.root.join("spec/fixtures/ndl/#{name}.xml").read
  end

  # query を指定しなければ、どんな条件の検索にも返す
  def stub_ndl(name: "search_orokana", status: 200, body: nil, query: nil)
    stub = stub_request(:get, NDL_URL)
    stub = stub.with(query: query || hash_including({}))
    stub.to_return(status: status, body: body || ndl_xml(name), headers: { "Content-Type" => "application/xml" })
  end
end

RSpec.configure do |config|
  config.include NdlStubs
end
