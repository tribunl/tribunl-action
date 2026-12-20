'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  computeReleaseState,
  parseReceiptMarker,
  run,
} = require('../src/index.js');

const SHA = 'abc123def456abc123def456abc123def456abcd';
const BASE_SHA = '1111111111111111111111111111111111111111';
const JUDGED_AT = '2026-12-20T12:00:00.000Z';
const JUDGED_MS = Date.parse(JUDGED_AT);
const DEADLINE = '2026-12-22T12:00:00.000Z';

function verdictTask(verdict = 'complete', overrides = {}) {
  const bundle = {
    jobId: 9,
    evaluator: '0xsigner',
    judgedAt: JUDGED_AT,
    checks: [{ id: 'does-the-job', result: verdict === 'complete' ? 'pass' : 'fail', detail: 'x' }],
    ...(overrides.bundle || {}),
  };
  if (overrides.unsigned) delete bundle.evaluator;
  return {
    id: 'task-1',
    status: { state: 'TASK_STATE_COMPLETED' },
    artifacts: [
      { name: 'tribunl-verdict-text', parts: [{ text: 'Summary.' }] },
      {
        name: 'tribunl-verdict-data',
        parts: [
          {
            data: {
              verdict,
              leaf: overrides.noLeaf ? '' : 'leaf-xyz',
              rubricVersion: 'code-v3',
              receiptUrl: 'https://thetribunl.com/verdicts/9',
              evidenceBundle: bundle,
            },
          },
        ],
      },
    ],
  };
}

function prEvent() {
  return {
    pull_request: {
      number: 7,
      title: 'Fix the retry loop',
      body: 'Retries must stop after three attempts.',
      base: { sha: BASE_SHA, repo: { full_name: 'acme/widgets' } },
      head: { sha: SHA, repo: { full_name: 'acme/widgets', fork: false } },
    },
  };
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
}

function harness({ inputs = {}, tribunl, githubComments = [], nowMs = JUDGED_MS + 1000, event }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tribunl-action-'));
  const eventPath = path.join(dir, 'event.json');
  const outputPath = path.join(dir, 'output.txt');
  const summaryPath = path.join(dir, 'summary.md');
  fs.writeFileSync(eventPath, JSON.stringify(event || prEvent()));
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
    'INPUT_DELIVERABLE': 'the delivered code',
    'INPUT_DIFF': 'false',
  };
  for (const [key, value] of Object.entries(inputs)) env[`INPUT_${key.toUpperCase()}`] = value;
  const calls = [];
  const logs = [];
  const fetchFn = async (url, options = {}) => {
    const call = { url, method: options.method || 'GET', headers: options.headers || {}, body: options.body };
    calls.push(call);
    if (url.startsWith('https://a2a.thetribunl.com')) return tribunl(call);
    if (url.startsWith('https://api.github.test')) {
      if (call.method === 'GET' && url.includes('/comments')) return jsonResponse(githubComments);
      if (call.method === 'POST' && url.includes('/comments')) return jsonResponse({ id: 555 }, 201);
      if (call.method === 'PATCH' && url.includes('/comments/')) return jsonResponse({ id: 555 });
    }
    throw new Error(`Unexpected fetch: ${call.method} ${url}`);
  };
  const parseOutputs = () => {
    const text = fs.readFileSync(outputPath, 'utf8');
    const out = {};
    const re = /^([a-z-]+)<<(tribunl_[0-9a-f]+)\n([\s\S]*?)\n\2$/gm;
    let m;
    while ((m = re.exec(text)) !== null) out[m[1]] = m[3];
    return out;
  };
  return {
    env,
    dir,
    calls,
    logs,
    deps: { fetchFn, sleepFn: async () => {}, log: (line) => logs.push(line), now: () => nowMs },
    outputs: parseOutputs,
    summary: () => fs.readFileSync(summaryPath, 'utf8'),
    commentBody: () => {
      const post = calls.find((c) => c.method === 'POST' && c.url.includes('/comments'));
      return post ? JSON.parse(post.body).body : '';
    },
  };
}

function judgeOnce(task) {
  return (call) => {
    if (call.method === 'POST') return jsonResponse({ result: { task: { id: 'task-1' } } });
    return jsonResponse(task);
  };
}

const RECEIPT_KEYS = new Set([
  'specVersion', 'agreementId', 'idempotencyKey', 'rail', 'railJobId', 'buyer',
  'seller', 'verdictId', 'taskId', 'jobId', 'verdict', 'state', 'reason',
  'checklistId', 'checklistHash', 'deliverableHash', 'evidenceRef', 'leaf',
  'receiptUrl', 'signer', 'judgedAt', 'appealDeadline', 'finality',
  'releaseState', 'jobValueUsd', 'failedChecks',
]);

function assertReceiptShape(receipt) {
  for (const key of Object.keys(receipt)) {
    assert.ok(RECEIPT_KEYS.has(key), `receipt key ${key} is in the v0.1 schema`);
  }
  for (const required of [
    'agreementId', 'idempotencyKey', 'verdict', 'state', 'checklistId',
    'deliverableHash', 'appealDeadline', 'finality', 'releaseState',
  ]) {
    assert.ok(required in receipt, `receipt has ${required}`);
  }
  assert.equal(receipt.specVersion, '0.1');
  assert.equal(receipt.state, receipt.releaseState);
  assert.ok(!JSON.stringify(receipt).includes('test-secret-key'), 'key never in receipt');
}

test('computeReleaseState matrix fails closed', () => {
  const base = { leaf: 'l', signer: 's', finality: 'appeal-window', appealWaived: false, appealDeadline: DEADLINE, nowMs: JUDGED_MS };
  assert.deepEqual(computeReleaseState({ ...base, verdict: 'complete' }), {
    state: 'pending-finality', reason: 'appeal-window', releasable: false,
  });
  assert.equal(computeReleaseState({ ...base, verdict: 'complete', nowMs: Date.parse(DEADLINE) }).releasable, true);
  assert.equal(computeReleaseState({ ...base, verdict: 'complete', finality: 'immediate' }).releasable, true);
  assert.equal(computeReleaseState({ ...base, verdict: 'complete', appealWaived: true }).releasable, true);
  assert.equal(computeReleaseState({ ...base, verdict: 'reject', finality: 'immediate' }).reason, 'reject');
  assert.equal(computeReleaseState({ ...base, verdict: 'maybe' }).reason, 'unknown-verdict');
  assert.equal(computeReleaseState({ ...base, verdict: 'complete', signer: '' }).reason, 'unsigned-verdict');
  assert.equal(computeReleaseState({ ...base, verdict: 'complete', leaf: '' }).reason, 'unsigned-verdict');
});

test('complete inside appeal window is pending-finality with receipt', async () => {
  const h = harness({ tribunl: judgeOnce(verdictTask('complete')) });
  assert.equal(await run(h.env, h.deps), 0);
  const out = h.outputs();
  assert.equal(out.verdict, 'complete');
  assert.equal(out.releasable, 'false');
  assert.equal(out.state, 'pending-finality');
  assert.equal(out.reason, 'appeal-window');
  assert.equal(out['appeal-deadline'], DEADLINE);
  assert.ok(out['idempotency-key'].startsWith('tribunl-action-'));
  const receipt = JSON.parse(out['release-signal']);
  assertReceiptShape(receipt);
  assert.equal(receipt.verdict, 'complete');
  assert.equal(receipt.checklistId, 'core-code');
  assert.equal(receipt.rail, 'github-actions');
  assert.equal(receipt.railJobId, `acme/widgets#7@${SHA}`);
  assert.equal(receipt.signer, '0xsigner');
  assert.ok(receipt.deliverableHash.startsWith('sha256:'));
  const fromComment = parseReceiptMarker(h.commentBody());
  assert.deepEqual(fromComment, receipt);
  assert.match(h.commentBody(), /pending finality/);
  assert.ok(!h.logs.filter((l) => !l.startsWith('::add-mask::')).join('\n').includes('test-secret-key'));
});

test('complete with immediate finality is releasable', async () => {
  const h = harness({ inputs: { finality: 'immediate' }, tribunl: judgeOnce(verdictTask('complete')) });
  assert.equal(await run(h.env, h.deps), 0);
  const out = h.outputs();
  assert.equal(out.releasable, 'true');
  assert.equal(out.state, 'released');
  assert.equal(out.reason, '');
  assertReceiptShape(JSON.parse(out['release-signal']));
});

test('complete with appeal waiver is releasable inside the window', async () => {
  const h = harness({ inputs: { 'appeal-waived': 'true' }, tribunl: judgeOnce(verdictTask('complete')) });
  assert.equal(await run(h.env, h.deps), 0);
  assert.equal(h.outputs().releasable, 'true');
});

test('reject, unsigned, and unknown verdicts hold', async () => {
  const reject = harness({ inputs: { 'fail-on-reject': 'false' }, tribunl: judgeOnce(verdictTask('reject')) });
  assert.equal(await run(reject.env, reject.deps), 0);
  assert.equal(reject.outputs().releasable, 'false');
  assert.equal(reject.outputs().state, 'held');
  assert.equal(reject.outputs().reason, 'reject');
  assertReceiptShape(JSON.parse(reject.outputs()['release-signal']));

  const unsigned = harness({
    inputs: { finality: 'immediate' },
    tribunl: judgeOnce(verdictTask('complete', { unsigned: true })),
  });
  assert.equal(await run(unsigned.env, unsigned.deps), 0, 'unsigned complete holds without failing the step');
  assert.equal(unsigned.outputs().releasable, 'false');
  assert.equal(unsigned.outputs().reason, 'unsigned-verdict');

  const unknown = harness({ tribunl: judgeOnce(verdictTask('maybe')) });
  assert.equal(await run(unknown.env, unknown.deps), 0);
  assert.equal(unknown.outputs().releasable, 'false');
  assert.equal(unknown.outputs().reason, 'unknown-verdict');
  assert.equal(JSON.parse(unknown.outputs()['release-signal']).verdict, null);
});

test('payment required, judge error, and timeout hold with receipt', async () => {
  const auth = harness({
    inputs: { comment: 'false' },
    tribunl: (call) => {
      if (call.method === 'POST') return jsonResponse({ result: { task: { id: 'task-1' } } });
      return jsonResponse({ id: 'task-1', status: { state: 'TASK_STATE_AUTH_REQUIRED' } });
    },
  });
  assert.equal(await run(auth.env, auth.deps), 1);
  assert.equal(auth.outputs().releasable, 'false');
  assert.equal(auth.outputs().reason, 'payment-required');
  assertReceiptShape(JSON.parse(auth.outputs()['release-signal']));

  const errored = harness({
    tribunl: () => jsonResponse({ error: { message: 'bridge down' } }, 500),
  });
  assert.equal(await run(errored.env, errored.deps), 1);
  assert.equal(errored.outputs().releasable, 'false');
  assert.equal(errored.outputs().reason, 'error');
  assertReceiptShape(JSON.parse(errored.outputs()['release-signal']));

  const timedOut = harness({
    inputs: { 'poll-timeout-seconds': '1' },
    tribunl: (call) => {
      if (call.method === 'POST') return jsonResponse({ result: { task: { id: 'task-1' } } });
      return jsonResponse({ id: 'task-1', status: { state: 'TASK_STATE_WORKING' } });
    },
  });
  assert.equal(await run(timedOut.env, timedOut.deps), 1);
  assert.equal(timedOut.outputs().releasable, 'false');
  assert.equal(timedOut.outputs().reason, 'timeout');
});

test('rerun after the deadline finalizes from the recorded receipt', async () => {
  const first = harness({ tribunl: judgeOnce(verdictTask('complete')) });
  assert.equal(await run(first.env, first.deps), 0);
  assert.equal(first.outputs().releasable, 'false');
  const comment = first.commentBody();

  const rerun = harness({
    githubComments: [{ id: 42, body: comment }],
    nowMs: Date.parse(DEADLINE) + 1000,
    tribunl: (call) => {
      assert.equal(call.method, 'GET', 'no new submit on rerun');
      return jsonResponse(verdictTask('complete'));
    },
  });
  assert.equal(await run(rerun.env, rerun.deps), 0);
  const out = rerun.outputs();
  assert.equal(out.releasable, 'true');
  assert.equal(out.state, 'released');
  assert.equal(out['idempotency-key'], first.outputs()['idempotency-key']);
  const patch = rerun.calls.find((c) => c.method === 'PATCH');
  assert.ok(patch, 'comment updated on finalize');
  const patched = JSON.parse(patch.body).body;
  assert.match(patched, /Pay on Complete: releasable/);
  assert.equal(parseReceiptMarker(patched).state, 'released');
});

test('rerun before the deadline stays pending; waiver finalizes; finality change is ignored', async () => {
  const first = harness({ tribunl: judgeOnce(verdictTask('complete')) });
  await run(first.env, first.deps);
  const comment = first.commentBody();
  const refresh = () => jsonResponse(verdictTask('complete'));

  const pending = harness({ githubComments: [{ id: 42, body: comment }], tribunl: refresh });
  assert.equal(await run(pending.env, pending.deps), 0);
  assert.equal(pending.outputs().releasable, 'false');
  assert.equal(pending.outputs().state, 'pending-finality');

  const waived = harness({
    inputs: { 'appeal-waived': 'true' },
    githubComments: [{ id: 42, body: comment }],
    tribunl: refresh,
  });
  assert.equal(await run(waived.env, waived.deps), 0);
  assert.equal(waived.outputs().releasable, 'true');

  const flipped = harness({
    inputs: { finality: 'immediate' },
    githubComments: [{ id: 42, body: comment }],
    tribunl: refresh,
  });
  assert.equal(await run(flipped.env, flipped.deps), 0);
  assert.equal(flipped.outputs().releasable, 'false', 'immediate after the verdict cannot release');
  assert.match(flipped.logs.join('\n'), /cannot\s+change after the verdict/);
});

test('rerun holds when the recorded verdict changed or cannot be verified', async () => {
  const first = harness({ tribunl: judgeOnce(verdictTask('complete')) });
  await run(first.env, first.deps);
  const comment = first.commentBody();
  const after = Date.parse(DEADLINE) + 1000;

  const changed = harness({
    githubComments: [{ id: 42, body: comment }],
    nowMs: after,
    tribunl: () => jsonResponse(verdictTask('reject')),
  });
  assert.equal(await run(changed.env, changed.deps), 0);
  assert.equal(changed.outputs().releasable, 'false');
  assert.equal(changed.outputs().reason, 'reject');

  const unverifiable = harness({
    githubComments: [{ id: 42, body: comment }],
    nowMs: after,
    tribunl: () => jsonResponse({ error: { message: 'down' } }, 500),
  });
  assert.equal(await run(unverifiable.env, unverifiable.deps), 0);
  assert.equal(unverifiable.outputs().releasable, 'false');
  assert.equal(unverifiable.outputs().reason, 'error');
});

test('old verdict comment without a receipt holds complete', async () => {
  const oldComment = [
    `<!-- tribunl-verdict:${SHA} -->`,
    '## Tribunl verdict: COMPLETE',
    '',
    '- Receipt: https://thetribunl.com/verdicts/9',
    '- Evidence leaf: `leaf-xyz`',
    '- Task: `task-1`',
  ].join('\n');
  const h = harness({
    githubComments: [{ id: 42, body: oldComment }],
    tribunl: () => {
      throw new Error('must not submit');
    },
  });
  assert.equal(await run(h.env, h.deps), 0);
  assert.equal(h.outputs().verdict, 'complete');
  assert.equal(h.outputs().releasable, 'false');
  assert.match(h.logs.join('\n'), /predates the Pay on Complete receipt/);
});

test('fork skip and invalid finality emit releasable false', async () => {
  const forkEvent = prEvent();
  forkEvent.pull_request.head.repo = { full_name: 'outsider/widgets', fork: true };
  const fork = harness({
    event: forkEvent,
    inputs: { 'api-key': '' },
    tribunl: () => {
      throw new Error('must not submit');
    },
  });
  assert.equal(await run(fork.env, fork.deps), 0);
  assert.equal(fork.outputs().releasable, 'false');
  assert.equal(fork.outputs().reason, 'skipped');

  const invalid = harness({
    inputs: { finality: 'whenever' },
    tribunl: () => {
      throw new Error('must not submit');
    },
  });
  assert.equal(await run(invalid.env, invalid.deps), 1);
  assert.equal(invalid.outputs().releasable, 'false');
  assert.equal(invalid.outputs().reason, 'validation');
});

test('receipt-file is written and idempotency key can be overridden', async () => {
  const h = harness({
    inputs: { finality: 'immediate', 'idempotency-key': 'rail-job-123' },
    tribunl: judgeOnce(verdictTask('complete')),
  });
  const receiptPath = path.join(h.dir, 'nested', 'receipt.json');
  h.env['INPUT_RECEIPT-FILE'] = receiptPath;
  assert.equal(await run(h.env, h.deps), 0);
  assert.equal(h.outputs()['idempotency-key'], 'rail-job-123');
  const written = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  assertReceiptShape(written);
  assert.equal(written.idempotencyKey, 'rail-job-123');
  assert.equal(written.state, 'released');
});

test('action.yml declares the Pay on Complete inputs and outputs', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', 'action.yml'), 'utf8');
  for (const input of ['finality', 'appeal-waived', 'idempotency-key', 'rail-job-id', 'receipt-file']) {
    assert.ok(yml.includes(`  ${input}:`), `input ${input} declared`);
  }
  for (const output of ['releasable', 'state', 'reason', 'appeal-deadline', 'idempotency-key', 'release-signal']) {
    assert.ok(yml.includes(`  ${output}:`), `output ${output} declared`);
  }
  assert.match(yml, /default: appeal-window/);
});
