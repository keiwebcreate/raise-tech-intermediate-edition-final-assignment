# 投稿とコメントで同じ API の約束を確かめる。
RSpec.shared_examples "送り直しの番号を受ける API" do |model|
  let(:request_key) { "a1" * 16 }

  [ "a" * 31, "a" * 33, "A" * 32, "g" * 32, "", 123, [ "a" * 32 ], "a" * 32 + "\n" ].each do |value|
    it "形の違う番号 #{value.inspect} は 400 で、何も作らない", openapi: false do
      expect { submit(requestKey: value) }.not_to change(model, :count)
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end

    it "形の違う番号 #{value.inspect} は 404・422 より先に断る", openapi: false do
      params = model == Post ? { bookId: 0, content: "" } : { id: 0, parentCommentId: 0, content: "" }
      submit(requestKey: value, **params)
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
      expect(model.count).to eq(0)
    end
  end

  it "同じ番号の2回目は同じ形・同じ id の 201 で、番号を返事に出さない" do
    Prosopite.pause do
      submit(requestKey: request_key)
      expect(response).to have_http_status(:created)
      first = response.parsed_body
      expect(model.sole.request_key).to eq(request_key)
      submit(requestKey: request_key)
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(first)
      expect(response.parsed_body.keys).not_to include("requestKey", "request_key")
      expect(model.count).to eq(1)
    end
  end

  it "番号の 400 は、本文の 422 より先", openapi: false do
    submit(requestKey: "invalid", content: "")
    expect(response).to have_http_status(:bad_request)
    expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    expect(model.count).to eq(0)
  end

  [ {}, { requestKey: nil } ].each do |params|
    it "番号がない・null（#{params.inspect}）なら毎回作る", openapi: false do
      Prosopite.pause do
        2.times do
          expect { submit(**params) }.to change(model, :count).by(1)
          expect(response).to have_http_status(:created)
        end
      end
    end
  end

  it "番号がおかしくてもログインしていなければ 401", openapi: false do
    cookies.delete("access_token")
    submit(requestKey: "invalid")
    expect(response).to have_http_status(:unauthorized)
    expect(model.count).to eq(0)
  end

  it "番号がおかしくても画面の人が違えば 409", openapi: false do
    submit(requestKey: "invalid", headers: { "X-User-Id" => (user.id + 1).to_s })
    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body["code"]).to eq("USER_CHANGED")
    expect(model.count).to eq(0)
  end

  it "同じ番号で本文が違っても、前のものを返す", openapi: false do
    Prosopite.pause do
      submit(requestKey: request_key)
      first = response.parsed_body
      submit(requestKey: request_key, content: "別の本文")
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(first)
      expect(model.count).to eq(1)
    end
  end
end
