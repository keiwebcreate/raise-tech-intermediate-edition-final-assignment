import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const functionUrl = new URL('./spa-rewrite.js', import.meta.url);

function loadHandler() {
  // CloudFront Functions では export できないため、スクリプトとして読み込む。
  const source = readFileSync(functionUrl, 'utf8');
  return runInNewContext(`${source}\nhandler;`, {}, {
    filename: fileURLToPath(functionUrl),
    timeout: 1000,
  });
}

const rewriteUris = [
  '/',
  '/login',
  '/users/a_b',
  '/hashtags/%E8%AA%AD%E6%9B%B8',
  '/groups/1/settings',
  '/users/a_b/',
  '/v1.0/page',
];

for (const uri of rewriteUris) {
  test(`${uri} は /index.html に書き換わる`, () => {
    const handler = loadHandler();
    const request = { uri, method: 'GET', headers: {}, querystring: {} };

    const result = handler({ request });

    assert.equal(result.uri, '/index.html');
    assert.deepEqual(result.querystring, {});
  });
}

for (const uri of ['/favicon.svg', '/assets/index-abc.js', '/index.html']) {
  test(`${uri} は書き換わらず、そのまま返る`, () => {
    const handler = loadHandler();
    const request = { uri, method: 'GET', headers: {}, querystring: {} };

    const result = handler({ request });

    assert.equal(result.uri, uri);
    assert.deepEqual(result.querystring, {});
  });
}

for (const [uri, expectedUri] of [
  ['/login', '/index.html'],
  ['/assets/index-abc.js', '/assets/index-abc.js'],
]) {
  test(`${uri} のクエリは書き換えの有無によらず保持される`, () => {
    const handler = loadHandler();
    // CloudFront の形式で、エンコード済みの値・空の値・同じキーの複数の値を渡す。
    const querystring = {
      next: { value: '%2Fusers%2Fa_b' },
      q: { value: '%E8%AA%AD%E6%9B%B8' },
      empty: { value: '' },
      tag: {
        value: 'books',
        multiValue: [{ value: 'books' }, { value: 'reading' }],
      },
    };
    const expectedQuerystring = structuredClone(querystring);
    const request = { uri, method: 'GET', headers: {}, querystring };

    const result = handler({ request });

    assert.equal(result.uri, expectedUri);
    assert.deepEqual(result.querystring, expectedQuerystring);
    assert.deepEqual(request.querystring, expectedQuerystring);
  });
}
