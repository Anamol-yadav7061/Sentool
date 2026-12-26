import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isGitHubPagesNotFoundBody,
  isHtmlLikeResponse,
  parseJsonOrThrow,
  resolveApiUrl,
} from '../src/core/apiConfig.ts';

test('apiConfig: detects GitHub Pages HTML 404 body and refuses raw HTML as JSON', async () => {
  const ghHtml = `<!DOCTYPE html><html><head><title>Site not found &middot; GitHub Pages</title></head><body><h1>404</h1><p>There isn't a GitHub Pages site here.</p></body></html>`;

  assert.equal(isHtmlLikeResponse('text/html; charset=utf-8', ghHtml), true);
  assert.equal(isGitHubPagesNotFoundBody(ghHtml), true);
  assert.equal(isHtmlLikeResponse('application/json', '{"status":"ok"}'), false);

  const fakeRes = new Response(ghHtml, {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

  await assert.rejects(
    () => parseJsonOrThrow(fakeRes, '/api/overview'),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /GitHub Pages/);
      assert.doesNotMatch(err.message, /<!DOCTYPE/i);
      return true;
    }
  );
});

test('apiConfig: parses valid JSON response and keeps same-origin path by default', async () => {
  assert.equal(resolveApiUrl('/api/health'), '/api/health');
  assert.equal(resolveApiUrl('https://api.example.com/api/health'), 'https://api.example.com/api/health');

  const okRes = new Response(JSON.stringify({ status: 'ok' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await parseJsonOrThrow<{ status: string }>(okRes, '/api/health');
  assert.equal(data.status, 'ok');
});
