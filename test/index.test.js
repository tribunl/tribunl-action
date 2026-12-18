'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  CAPS,
  truncateToCap,
  normalizeState,
  markerFor,
  parseVerdictTask,
  renderComment,
  buildDiffDeliverable,
  gitDiff,
  findMarkedComment,
  parseExistingVerdict,
  isForkPullRequest,
  run,
} = require('../src/index.js');

const SHA = 'abc123def456abc123def456abc123def456abcd';
const BASE_SHA = '1111111111111111111111111111111111111111';

function completedTask(verdict = 'reject') {
  return {
    id: 'task-1',
    status: { state: 'TASK_STATE_COMPLETED' },
    artifacts: [
      { name: 'tribunl-verdict-text', parts: [{ text: 'The retry fix works, but the timeout path is untested.' }] },
      {
        name: 'tribunl-verdict-data',
        parts: [
          {
            data: {
              verdict,
              leaf: 'leaf-xyz',
              rubricVersion: 'code-v3',
              receiptUrl: 'https://thetribunl.com/verdicts/job-9',
              evidenceBundle: {
                jobId: 'job-9',
                checks: [
                  { id: 'does-the-job', result: 'pass' },
                  { id: 'edge-cases', result: 'fail', detail: 'Timeout path has no test | and no handling.' },
                  { id: 'no-regressions', result: 'pass' },
                ],
              },
            },
          },
        ],
      },
    ],
  };
}

function prEvent(overrides = {}) {
  return {
    pull_request: {
      number: 7,
      title: 'Fix the retry loop',
      body: 'Retries must stop after three attempts.',
      base: { sha: BASE_SHA, repo: { full_name: 'acme/widgets' } },
      head: { sha: SHA, repo: { full_name: 'acme/widgets', fork: false } },
      ...overrides,
    },
  };
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

// Builds a run() environment backed by temp files, plus a recording fetch
// mock that routes Tribunl and GitHub calls to the supplied handlers.
function harness({ event, inputs = {}, tribunl, githubComments = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tribunl-action-'));
  const eventPath = path.join(dir, 'event.json');
  const outputPath = path.join(dir, 'output.txt');
  const summaryPath = path.join(dir, 'summary.md');
  fs.writeFileSync(eventPath, JSON.stringify(event));
  fs.writeFileSync(outputPath, '');
  fs.writeFileSync(summaryPath, '');

  const env = {
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_OUTPUT: outputPath,
    GITHUB_STEP_SUMMARY: summaryPath,
    GITHUB_REPOSITORY: 'acme/widgets',
    GITHUB_SHA: SHA,
    GITHUB_API_URL: 'https://api.github.test',
    'INPUT_API-KEY': 'test-secret-key',
    'INPUT_GITHUB-TOKEN': 'gh-token',
    'INPUT_POLL-INTERVAL-SECONDS': '0',
  };
  for (const [key, value] of Object.entries(inputs)) {
    env[`INPUT_${key.toUpperCase()}`] = value;
  }

  const calls = [];
  const logs = [];
  const fetchFn = async (url, options = {}) => {
    const call = { url, method: options.method || 'GET', headers: options.headers || {}, body: options.body };
    calls.push(call);
    if (url.startsWith('https://a2a.thetribunl.com')) {
      return tribunl(call);
    }
    if (url.startsWith('https://api.github.test')) {
      if (call.method === 'GET' && url.includes('/comments')) {
        return jsonResponse(githubComments);
      }
      if (call.method === 'POST' && url.includes('/comments')) {
        return jsonResponse({ id: 555 }, 201);
      }
      if (call.method === 'PATCH' && url.includes('/comments/')) {
        return jsonResponse({ id: 555 });
      }
    }
    throw new Error(`Unexpected fetch: ${call.method} ${url}`);
  };

  return {
    env,
    calls,
    logs,
    deps: { fetchFn, sleepFn: async () => {}, log: (line) => logs.push(line) },
    outputs: () => fs.readFileSync(outputPath, 'utf8'),
    summary: () => fs.readFileSync(summaryPath, 'utf8'),
  };
}

test('truncateToCap caps length and leaves an explicit note', () => {
  const long = 'x'.repeat(50000);
  const result = truncateToCap(long, CAPS.deliverable, 'Diff');
  assert.equal(result.truncated, true);
  assert.equal(result.originalLength, 50000);
  assert.ok(result.text.length <= CAPS.deliverable);
  assert.match(result.text, /truncated by the Tribunl action/);
  assert.match(result.text, /judge did not see the omitted tail/);

  const short = truncateToCap('hello', CAPS.brief, 'Brief');
  assert.deepEqual(short, { text: 'hello', truncated: false, originalLength: 5 });
});

test('buildDiffDeliverable lists changed files and truncates huge diffs', () => {
  const built = buildDiffDeliverable({
    files: ['src/a.js', 'src/b.js'],
    diff: 'diff --git a/src/a.js b/src/a.js\n' + '+line\n'.repeat(20000),
  });
  assert.match(built.text, /Changed files \(2\):/);
  assert.match(built.text, /- src\/a\.js/);
  assert.equal(built.truncated, true);
  assert.ok(built.text.length <= CAPS.deliverable);
  assert.match(built.text, /truncated/);
});

test('gitDiff uses base...head and explains shallow checkouts', () => {
  const seen = [];
  const built = gitDiff({
    baseSha: BASE_SHA,
    headSha: SHA,
    exec: (args) => {
      seen.push(args);
      return args.includes('--name-only') ? 'src/a.js\n' : 'diff body';
    },
  });
  assert.deepEqual(seen[0], ['diff', '--name-only', `${BASE_SHA}...${SHA}`]);
  assert.match(built.text, /diff body/);

  assert.throws(
    () =>
      gitDiff({
        baseSha: BASE_SHA,
        headSha: SHA,
        exec: () => {
          throw new Error('unknown revision');
        },
      }),
    /fetch-depth: 0/
  );
});

test('normalizeState handles TASK_STATE_ and plain forms', () => {
  assert.equal(normalizeState('TASK_STATE_COMPLETED'), 'completed');
  assert.equal(normalizeState('TASK_STATE_AUTH_REQUIRED'), 'auth-required');
  assert.equal(normalizeState('input-required'), 'input-required');
  assert.equal(normalizeState(''), '');
});

test('parseVerdictTask reads summary, data, and check counts', () => {
  const parsed = parseVerdictTask(completedTask('reject'));
  assert.equal(parsed.verdict, 'reject');
  assert.match(parsed.summary, /timeout path is untested/);
  assert.equal(parsed.leaf, 'leaf-xyz');
  assert.equal(parsed.rubricVersion, 'code-v3');
  assert.equal(parsed.receiptUrl, 'https://thetribunl.com/verdicts/job-9');
  assert.equal(parsed.jobId, 'job-9');
  assert.equal(parsed.passedCount, 2);
  assert.equal(parsed.failedChecks.length, 1);
  assert.equal(parsed.failedChecks[0].id, 'edge-cases');
});

test('renderComment carries marker, stamp, failed table, and receipt', () => {
  const markdown = renderComment({ sha: SHA, parsed: parseVerdictTask(completedTask()), taskId: 'task-1' });
  assert.ok(markdown.includes(markerFor(SHA)));
  assert.match(markdown, /## Tribunl verdict: REJECT/);
  assert.match(markdown, /\| edge-cases \| fail \| Timeout path has no test \\\| and no handling\. \|/);
  assert.match(markdown, /Passed checks: 2 of 3\. Failed checks: 1\./);
  assert.match(markdown, /Receipt: https:\/\/thetribunl\.com\/verdicts\/job-9/);
  assert.match(markdown, /Evidence leaf: `leaf-xyz`/);
  assert.match(markdown, /Rubric version: code-v3/);
  assert.match(markdown, /https:\/\/thetribunl\.com\/verdicts/);
  assert.ok(!markdown.includes('\u2014'), 'no em dashes in rendered comment');
});

test('parseExistingVerdict round-trips a rendered comment', () => {
  const markdown = renderComment({ sha: SHA, parsed: parseVerdictTask(completedTask()), taskId: 'task-1' });
  const prior = parseExistingVerdict(markdown);
  assert.equal(prior.verdict, 'reject');
  assert.equal(prior.receiptUrl, 'https://thetribunl.com/verdicts/job-9');
  assert.equal(prior.leaf, 'leaf-xyz');
  assert.equal(prior.taskId, 'task-1');
  assert.deepEqual(prior.failedIds, ['edge-cases']);
  assert.equal(findMarkedComment([{ id: 1, body: markdown }], SHA).id, 1);
  assert.equal(findMarkedComment([{ id: 1, body: 'other' }], SHA), null);
});

test('isForkPullRequest detects fork heads only', () => {
  assert.equal(isForkPullRequest(prEvent()), false);
  const fork = prEvent();
  fork.pull_request.head.repo = { full_name: 'outsider/widgets', fork: true };
  assert.equal(isForkPullRequest(fork), true);
  assert.equal(isForkPullRequest({}), false);
});

test('run submits, polls, comments once, and fails on reject', async () => {
  const h = harness({
    event: prEvent(),
    inputs: { deliverable: 'the delivered code', diff: 'false' },
    tribunl: (call) => {
      if (call.method === 'POST') {
        return jsonResponse({ jsonrpc: '2.0', result: { task: { id: 'task-1', status: { state: 'TASK_STATE_WORKING' } } } });
      }
      return jsonResponse(completedTask('reject'));
    },
  });
  const code = await run(h.env, h.deps);
  assert.equal(code, 1, 'reject plus fail-on-reject fails the step');

  const submit = h.calls.find((c) => c.method === 'POST' && c.url === 'https://a2a.thetribunl.com/');
  assert.ok(submit, 'submit call made');
  assert.equal(submit.headers['X-API-Key'], 'test-secret-key');
  const payload = JSON.parse(submit.body);
  assert.equal(payload.method, 'SendMessage');
  assert.equal(payload.params.message.role, 'ROLE_USER');
  assert.ok(payload.params.message.messageId);
  assert.match(payload.params.message.parts[0].text, /Fix the retry loop/);
  const data = payload.params.message.parts[1].data;
  assert.equal(data.deliverable, 'the delivered code');
  assert.equal(data.jobType, 'code');
  assert.equal(data.jobValueUsd, 100);
  assert.deepEqual(data.sources, []);

  const poll = h.calls.find((c) => c.url === 'https://a2a.thetribunl.com/tasks/task-1');
  assert.ok(poll, 'poll call made');

  const commentPost = h.calls.find((c) => c.method === 'POST' && c.url.includes('/issues/7/comments'));
  assert.ok(commentPost, 'comment created');
  const commentBody = JSON.parse(commentPost.body).body;
  assert.ok(commentBody.includes(markerFor(SHA)));
  assert.match(commentBody, /REJECT/);

  const outputs = h.outputs();
  assert.match(outputs, /verdict<<[\s\S]*?reject/);
  assert.match(outputs, /leaf<<[\s\S]*?leaf-xyz/);
  assert.match(outputs, /receipt-url<<[\s\S]*?https:\/\/thetribunl\.com\/verdicts\/job-9/);
  assert.match(outputs, /task-id<<[\s\S]*?task-1/);
  assert.match(outputs, /failed-checks<<[\s\S]*?edge-cases/);
  assert.match(h.summary(), /Tribunl verdict: REJECT/);

  // The secret appears only in the add-mask line; the deliverable never logs.
  const nonMaskLogs = h.logs.filter((l) => !l.startsWith('::add-mask::'));
  assert.ok(h.logs.some((l) => l === '::add-mask::test-secret-key'));
  assert.ok(!nonMaskLogs.join('\n').includes('test-secret-key'));
  assert.ok(!h.logs.join('\n').includes('the delivered code'));
});

test('run updates the existing comment instead of duplicating when re-judging', async () => {
  const existing = renderComment({ sha: SHA, parsed: parseVerdictTask(completedTask('reject')), taskId: 'task-old' });
  const h = harness({
    event: prEvent(),
    inputs: { deliverable: 'v2', diff: 'false', 'skip-if-judged': 'false', 'fail-on-reject': 'false' },
    githubComments: [{ id: 42, body: existing }],
    tribunl: (call) => {
      if (call.method === 'POST') return jsonResponse({ result: { task: { id: 'task-2' } } });
      return jsonResponse(completedTask('complete'));
    },
  });
  const code = await run(h.env, h.deps);
  assert.equal(code, 0);
  const patch = h.calls.find((c) => c.method === 'PATCH');
  assert.ok(patch, 'existing comment updated');
  assert.ok(patch.url.endsWith('/issues/comments/42'));
  assert.match(JSON.parse(patch.body).body, /COMPLETE/);
  assert.ok(!h.calls.some((c) => c.method === 'POST' && c.url.includes('/comments')), 'no duplicate comment');
});

test('skip-if-judged avoids a second submit for the same commit', async () => {
  const existing = renderComment({ sha: SHA, parsed: parseVerdictTask(completedTask('reject')), taskId: 'task-1' });
  const h = harness({
    event: prEvent(),
    inputs: { deliverable: 'v2', diff: 'false' },
    githubComments: [{ id: 42, body: existing }],
    tribunl: () => {
      throw new Error('Tribunl must not be called when already judged');
    },
  });
  const code = await run(h.env, h.deps);
  assert.equal(code, 1, 'prior reject still fails the gate');
  assert.ok(!h.calls.some((c) => c.url.startsWith('https://a2a.thetribunl.com')));
  assert.match(h.outputs(), /verdict<<[\s\S]*?reject/);
  assert.match(h.logs.join('\n'), /already judged/);
});

test('auth-required surfaces the checkout URL and payment advice', async () => {
  const h = harness({
    event: prEvent(),
    inputs: { deliverable: 'code', diff: 'false', comment: 'false' },
    tribunl: (call) => {
      if (call.method === 'POST') return jsonResponse({ result: { task: { id: 'task-3' } } });
      return jsonResponse({
        id: 'task-3',
        status: { state: 'TASK_STATE_AUTH_REQUIRED' },
        checkoutUrl: 'https://thetribunl.com/checkout/abc',
      });
    },
  });
  const code = await run(h.env, h.deps);
  assert.equal(code, 1);
  const logText = h.logs.join('\n');
  assert.match(logText, /payment/i);
  assert.match(logText, /CI cannot pay interactively/);
  assert.match(logText, /free trial, a prepaid balance, or a card on file/);
  assert.match(logText, /https:\/\/thetribunl\.com\/checkout\/abc/);
  assert.match(h.outputs(), /verdict<<[\s\S]*?auth-required/);
  assert.match(h.summary(), /payment needed/);
});

test('fork PR without a key skips gracefully by default', async () => {
  const fork = prEvent();
  fork.pull_request.head.repo = { full_name: 'outsider/widgets', fork: true };
  const h = harness({
    event: fork,
    inputs: { 'api-key': '' },
    tribunl: () => {
      throw new Error('must not submit from a fork without a key');
    },
  });
  const code = await run(h.env, h.deps);
  assert.equal(code, 0);
  assert.match(h.logs.join('\n'), /::notice::Tribunl verdict skipped/);
  assert.match(h.outputs(), /verdict<<[\s\S]*?skipped/);
});

test('fork PR with fork-behavior fail fails instead of skipping', async () => {
  const fork = prEvent();
  fork.pull_request.head.repo = { full_name: 'outsider/widgets', fork: true };
  const h = harness({
    event: fork,
    inputs: { 'api-key': '', 'fork-behavior': 'fail' },
    tribunl: () => jsonResponse({}),
  });
  assert.equal(await run(h.env, h.deps), 1);
});

test('job-value-usd below 25 for code fails before any submit', async () => {
  const h = harness({
    event: prEvent(),
    inputs: { deliverable: 'code', diff: 'false', 'job-value-usd': '10' },
    tribunl: () => {
      throw new Error('must not submit');
    },
  });
  assert.equal(await run(h.env, h.deps), 1);
  assert.match(h.logs.join('\n'), /at least 25/);
});

test('diff mode builds the deliverable from git and truncates it', async () => {
  const h = harness({
    event: prEvent(),
    inputs: {},
    tribunl: (call) => {
      if (call.method === 'POST') return jsonResponse({ result: { task: { id: 'task-4' } } });
      return jsonResponse(completedTask('complete'));
    },
  });
  h.deps.exec = (args) =>
    args.includes('--name-only') ? 'src/a.js\nsrc/b.js\n' : 'diff --git x\n' + '+y\n'.repeat(30000);
  const code = await run(h.env, h.deps);
  assert.equal(code, 0);
  const submit = h.calls.find((c) => c.method === 'POST' && c.url === 'https://a2a.thetribunl.com/');
  const data = JSON.parse(submit.body).params.message.parts[1].data;
  assert.match(data.deliverable, /Changed files \(2\):/);
  assert.ok(data.deliverable.length <= CAPS.deliverable);
  assert.match(data.deliverable, /truncated by the Tribunl action/);
});

test('action.yml declares a node20 action with the documented inputs and outputs', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', 'action.yml'), 'utf8');
  assert.match(yml, /using: node20/);
  assert.match(yml, /main: src\/index\.js/);
  for (const input of [
    'api-key', 'brief', 'brief-file', 'deliverable', 'deliverable-file', 'diff',
    'job-type', 'job-value-usd', 'rubric', 'fail-on-reject', 'comment',
    'base-url', 'poll-timeout-seconds', 'skip-if-judged', 'fork-behavior',
  ]) {
    assert.ok(yml.includes(`  ${input}:`), `input ${input} declared`);
  }
  for (const output of ['verdict', 'leaf', 'receipt-url', 'task-id', 'failed-checks']) {
    assert.ok(yml.includes(`  ${output}:`), `output ${output} declared`);
  }
});
