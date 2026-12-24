#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { CRON, start } from './nbm-scheduler-worker.mjs';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const reply = (status, text = '') => ({ ok: status >= 200 && status < 300, status, text: async () => text });
// Runs start() against these answers in order; an Error is thrown as a network failure.
async function run(answers) {
  const calls = [], waits = [];
  const request = async (url, options) => {
    calls.push({ url, options });
    const answer = answers[calls.length - 1];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const result = await start('test-token', request, async ms => { waits.push(ms); }).catch(error => error);
  return { result, calls, waits };
}

// One request, to this workflow on main, marked as a scheduled run.
for (const status of [200, 204]) {
  const { result, calls } = await run([reply(status)]);
  assert.equal(result, status);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/mkasseb/lsxdashboard/actions/workflows/nbm-refresh.yml/dispatches');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-token');
  assert.ok(calls[0].options.headers['User-Agent'], 'GitHub refuses requests without one');
  assert.deepEqual(JSON.parse(calls[0].options.body), { ref: 'main', inputs: { scheduled: 'true' } });
}
// A short GitHub problem is retried, then reported.
{
  const { result, calls, waits } = await run([reply(502), new Error('timed out'), reply(204)]);
  assert.equal(result, 204); assert.equal(calls.length, 3); assert.equal(waits.length, 2);
  const failed = await run([reply(503), reply(503), reply(503, 'busy')]);
  assert.match(failed.result.message, /503: busy/); assert.equal(failed.calls.length, 3);
}
// A bad token, wrong name or redirect is reported at once, without the token in the message.
for (const status of [301, 401, 403, 404, 422]) {
  const { result, calls } = await run([reply(status, 'no')]);
  assert.match(result.message, new RegExp('answered ' + status)); assert.equal(calls.length, 1);
  assert.ok(!result.message.includes('test-token'));
}
await assert.rejects(worker.scheduled({}, {}), /GITHUB_TOKEN is not set/);

// NOAA posts a cycle 7.4 to 8.7 hours after its run time, so the first start in each six-hour publication
// window must come at least nine hours after 18Z and eight after the others, and every window needs a second.
const [minute, hours, ...rest] = CRON.split(' ');
assert.deepEqual(rest, ['*', '*', '*']);
const starts = hours.split(',').flatMap(part => {
  const [from, to = from] = part.split('-').map(Number);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
});
for (const [window, ready] of [[0, 3], [6, 8], [12, 14], [18, 20]]) {
  const inside = starts.filter(hour => hour >= window && hour < window + 6);
  assert.equal(inside[0], ready); assert.ok(inside.length >= 3);
}
// The slowest refresh (38 minutes, plus 5 to publish) still ends inside its own window.
assert.ok(Number(minute) + 43 < 60);

// The setup steps and the workflow must match this file.
assert.ok(read('docs/nbm.md').includes('`' + CRON + '`'));
assert.ok(read('tools/nbm-scheduler-worker.mjs').includes('Cron trigger (UTC):  ' + CRON));
assert.match(read('.github/workflows/nbm-refresh.yml'), /workflow_dispatch:\n    inputs:\n      scheduled:\n(?: {8}.*\n)*? {8}type: boolean\n/);
console.log('NBM scheduler tests passed');
