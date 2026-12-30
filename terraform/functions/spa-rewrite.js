// CloudFront Functions（cloudfront-js-2.0）。画面の URL（/users/a_b など）を /index.html に書き換える。
// 最後の「/」より後ろに「.」がなければ画面の URL とみなす（ユーザー名もハッシュタグも「.」を使えない）。
// uri だけを書き換えるので、クエリ（?〜）はそのまま残る。
// CloudFront の関数は export できないので、handler を定義するだけにする。
function handler(event) {
  var request = event.request;
  var lastSegment = request.uri.substring(request.uri.lastIndexOf('/') + 1);

  if (lastSegment.indexOf('.') === -1) {
    request.uri = '/index.html';
  }

  return request;
}
