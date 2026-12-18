'use strict';

/*
 * Tribunl Verdict GitHub Action.
 *
 * Plain Node 20, standard library only, global fetch. No dependencies and
 * no bundler: action.yml points straight at this file.
 *
 * Flow: build a brief and deliverable (PR diff by default), submit to the
 * Tribunl bridge as a JSON-RPC SendMessage call, poll the task to a
 * terminal state, then report through outputs, the step summary, and one
 * upserted PR comment per commit SHA.
 *
 * The API key is masked with add-mask and never logged. The deliverable is
 * never logged either; only sizes and verdict metadata reach the log.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const CAPS = { brief: 8000, deliverable: 40000, total: 120000 };
const DEFAULT_BASE_URL = 'https://a2a.thetribunl.com';
const VERDICTS_URL = 'https://thetribunl.com/verdicts';
const TERMINAL_STATES = new Set([
  'completed',
  'failed',
  'canceled',
  'cancelled',
  'input-required',
  'auth-required',
]);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function getInput(env, name) {
  // The runner exposes inputs as INPUT_<NAME> with hyphens preserved.
  // Accept the underscore form too so local runs and tests stay simple.
  const hyphen = `INPUT_${name.toUpperCase()}`;
  const underscore = hyphen.replace(/-/g, '_');
  const value = env[hyphen] !== undefined ? env[hyphen] : env[underscore];
  return value === undefined || value === null ? '' : String(value).trim();
}

function parseBool(value, fallback) {
  if (value === '' || value === undefined || value === null) return fallback;
  const v = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return fallback;
}

function parseNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function truncateToCap(text, cap, label) {
  const str = String(text == null ? '' : text);
  if (str.length <= cap) return { text: str, truncated: false, originalLength: str.length };
  const note =
    `\n\n[${label} truncated by the Tribunl action: ` +
    `${str.length} characters submitted as the first part only, ` +
    `cut to fit the ${cap} character cap. ` +
    `The judge did not see the omitted tail.]`;
  const room = Math.max(0, cap - note.length);
  return { text: str.slice(0, room) + note, truncated: true, originalLength: str.length };
}

function escapeTableCell(value) {
  return String(value == null ? '' : value)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function normalizeState(raw) {
  if (!raw) return '';
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/^task_state_/, '')
    .replace(/_/g, '-');
}

function markerFor(sha) {
  return `<!-- tribunl-verdict:${sha} -->`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Verdict parsing
// ---------------------------------------------------------------------------

function artifactParts(artifact) {
  if (!artifact || typeof artifact !== 'object') return [];
  if (Array.isArray(artifact.parts)) return artifact.parts;
  const parts = [];
  if (typeof artifact.text === 'string') parts.push({ text: artifact.text });
  if (artifact.data && typeof artifact.data === 'object') parts.push({ data: artifact.data });
  return parts;
}

function parseVerdictTask(task) {
  const artifacts = task && Array.isArray(task.artifacts) ? task.artifacts : [];
  let summary = '';
  let data = null;
  for (const artifact of artifacts) {
    const name = String((artifact && artifact.name) || '');
    for (const part of artifactParts(artifact)) {
      if (name === 'tribunl-verdict-text' && typeof part.text === 'string') {
        summary = part.text;
      }
      if (name === 'tribunl-verdict-data' && part.data && typeof part.data === 'object') {
        data = part.data;
      }
    }
  }
  // Fallbacks for shape drift: any data part carrying a verdict counts.
  if (!data) {
    for (const artifact of artifacts) {
      for (const part of artifactParts(artifact)) {
        if (part.data && typeof part.data === 'object' && part.data.verdict) data = part.data;
      }
    }
  }
  if (!summary) {
    for (const artifact of artifacts) {
      for (const part of artifactParts(artifact)) {
        if (typeof part.text === 'string' && part.text.trim()) {
          summary = part.text;
          break;
        }
      }
      if (summary) break;
    }
  }
  const bundle = (data && data.evidenceBundle) || {};
  const checks = Array.isArray(bundle.checks) ? bundle.checks : [];
  const failedChecks = checks.filter(
    (c) => String((c && c.result) || '').toLowerCase() !== 'pass'
  );
  const passedCount = checks.length - failedChecks.length;
  const leaf =
    data && data.leaf !== undefined && data.leaf !== null
      ? typeof data.leaf === 'string'
        ? data.leaf
        : JSON.stringify(data.leaf)
      : '';
  return {
    verdict: data && data.verdict ? String(data.verdict).toLowerCase() : '',
    summary: summary || '',
    leaf,
    rubricVersion: data && data.rubricVersion ? String(data.rubricVersion) : '',
    receiptUrl: data && data.receiptUrl ? String(data.receiptUrl) : '',
    jobId: bundle.jobId ? String(bundle.jobId) : '',
    checks,
    failedChecks,
    passedCount,
    data,
  };
}

function taskState(task) {
  if (!task || typeof task !== 'object') return '';
  const raw =
    (task.status && task.status.state) ||
    task.state ||
    (typeof task.status === 'string' ? task.status : '') ||
    '';
  return normalizeState(raw);
}

function taskMessage(task) {
  if (!task || typeof task !== 'object') return '';
  const status = task.status || {};
  const candidates = [
    status.message && status.message.parts
      ? status.message.parts.map((p) => p && p.text).filter(Boolean).join(' ')
      : '',
    typeof status.message === 'string' ? status.message : '',
    task.message || '',
    task.error && (task.error.message || String(task.error)),
  ];
  return candidates.filter(Boolean).join(' ').trim();
}

function findCheckoutUrl(task) {
  const seen = new Set();
  const queue = [task];
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        if (/checkout|payment/i.test(key) && /^https?:\/\//.test(value)) return value;
      } else if (value && typeof value === 'object') {
        queue.push(value);
      }
    }
  }
  const text = JSON.stringify(task || {});
  const match = text.match(/https?:\/\/[^\s"'\\]+(?:checkout|pay)[^\s"'\\]*/i);
  return match ? match[0] : '';
}

// ---------------------------------------------------------------------------
// Comment rendering
// ---------------------------------------------------------------------------

function renderComment({ sha, parsed, taskId }) {
  const verdict = (parsed.verdict || 'unknown').toLowerCase();
  const stamp =
    verdict === 'complete'
      ? '## Tribunl verdict: COMPLETE'
      : verdict === 'reject'
        ? '## Tribunl verdict: REJECT'
        : `## Tribunl verdict: ${verdict.toUpperCase()}`;
  const lines = [markerFor(sha), stamp, ''];
  if (parsed.summary) {
    lines.push(parsed.summary.trim().slice(0, 4000), '');
  }
  if (parsed.failedChecks.length) {
    lines.push('### Failed checks', '');
    lines.push('| Check | Result | Reasoning |');
    lines.push('| --- | --- | --- |');
    for (const check of parsed.failedChecks) {
      const reasoning = check.detail || check.reason || '';
      lines.push(
        `| ${escapeTableCell(check.id || 'check')} | ${escapeTableCell(check.result || 'fail')} | ${escapeTableCell(reasoning)} |`
      );
    }
    lines.push('');
  }
  lines.push(
    `Passed checks: ${parsed.passedCount} of ${parsed.checks.length}. Failed checks: ${parsed.failedChecks.length}.`,
    ''
  );
  const facts = [];
  if (parsed.receiptUrl) facts.push(`- Receipt: ${parsed.receiptUrl}`);
  if (parsed.leaf) facts.push(`- Evidence leaf: \`${parsed.leaf}\``);
  if (parsed.rubricVersion) facts.push(`- Rubric version: ${parsed.rubricVersion}`);
  if (parsed.jobId) facts.push(`- Job: \`${parsed.jobId}\``);
  if (taskId) facts.push(`- Task: \`${taskId}\``);
  facts.push(`- Commit: \`${sha}\``);
  facts.push(`- All verdicts: ${VERDICTS_URL}`);
  lines.push(...facts, '');
  lines.push(
    'Judged by Tribunl, an independent evaluator. The verdict is recorded with a Merkle evidence bundle so anyone can check it later.'
  );
  return lines.join('\n');
}

function renderPaymentComment({ sha, taskId, checkoutUrl }) {
  const lines = [
    markerFor(sha),
    '## Tribunl verdict: payment needed',
    '',
    'Tribunl returned auth-required for this commit, which means payment is needed before judging can run. CI cannot pay interactively, so no verdict was produced.',
    '',
  ];
  if (checkoutUrl) lines.push(`- Checkout: ${checkoutUrl}`);
  if (taskId) lines.push(`- Task: \`${taskId}\``);
  lines.push(`- Commit: \`${sha}\``);
  lines.push(`- All verdicts: ${VERDICTS_URL}`);
  lines.push(
    '',
    'Set up a free trial, a prepaid balance, or a card on file for the API key, then rerun the workflow.'
  );
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Diff deliverable
// ---------------------------------------------------------------------------

function buildDiffDeliverable({ files, diff }) {
  const header = [
    'Pull request diff submitted for judging.',
    '',
    `Changed files (${files.length}):`,
    ...files.map((f) => `- ${f}`),
    '',
    'Diff:',
    '',
  ].join('\n');
  const combined = header + diff;
  const { text, truncated, originalLength } = truncateToCap(
    combined,
    CAPS.deliverable,
    'Diff'
  );
  return { text, truncated, originalLength, files };
}

function gitDiff({ baseSha, headSha, exec }) {
  const run = exec || ((args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  const range = `${baseSha}...${headSha}`;
  let filesOut;
  let diffOut;
  try {
    filesOut = run(['diff', '--name-only', range]);
    diffOut = run(['diff', '--no-color', range]);
  } catch (err) {
    throw new Error(
      `git diff ${range} failed. The checkout likely does not contain both commits. ` +
        'Use actions/checkout with fetch-depth: 0 so the base and head commits are present.'
    );
  }
  const files = String(filesOut).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return buildDiffDeliverable({ files, diff: String(diffOut) });
}

// ---------------------------------------------------------------------------
// Tribunl bridge client
// ---------------------------------------------------------------------------

function createTribunlClient({ fetchFn, baseUrl, apiKey }) {
  const root = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const headers = {
    'Content-Type': 'application/json',
    'X-API-Key': apiKey,
  };

  async function readJson(res, what) {
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) {
      const detail =
        (body && body.error && (body.error.message || JSON.stringify(body.error))) ||
        (body && body.message) ||
        `HTTP ${res.status}`;
      throw new Error(`${what} failed: ${detail}`);
    }
    if (body && body.error) {
      throw new Error(`${what} failed: ${body.error.message || JSON.stringify(body.error)}`);
    }
    return body;
  }

  return {
    async submit({ brief, deliverable, jobType, jobValueUsd, rubric }) {
      const messageId = crypto.randomUUID();
      const data = {
        brief,
        deliverable,
        sources: [],
        jobType,
        jobValueUsd,
      };
      if (rubric !== undefined && rubric !== null && rubric !== '') data.rubric = rubric;
      const payload = {
        jsonrpc: '2.0',
        id: messageId,
        method: 'SendMessage',
        params: {
          message: {
            messageId,
            role: 'ROLE_USER',
            parts: [{ text: brief }, { data }],
          },
        },
      };
      const res = await fetchFn(`${root}/`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const body = await readJson(res, 'Tribunl submit');
      const task =
        (body && body.result && (body.result.task || body.result)) || (body && body.task) || null;
      const taskId = task && (task.id || task.taskId);
      if (!taskId) throw new Error('Tribunl submit returned no task id.');
      return { taskId: String(taskId), task };
    },

    async pollOnce(taskId) {
      const res = await fetchFn(`${root}/tasks/${encodeURIComponent(taskId)}`, {
        method: 'GET',
        headers,
      });
      const body = await readJson(res, 'Tribunl poll');
      const task =
        (body && body.result && (body.result.task || body.result)) || (body && body.task) || body;
      return task;
    },
  };
}

async function pollToTerminal({ client, taskId, timeoutSeconds, intervalSeconds, sleepFn, log }) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lastState = '';
  for (;;) {
    const task = await client.pollOnce(taskId);
    const state = taskState(task);
    if (state && state !== lastState) {
      log(`Tribunl task ${taskId} state: ${state}`);
      lastState = state;
    }
    if (TERMINAL_STATES.has(state)) return { task, state };
    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out after ${timeoutSeconds}s waiting for Tribunl task ${taskId} ` +
          `(last state: ${lastState || 'unknown'}). Raise poll-timeout-seconds if judging needs longer.`
      );
    }
    await sleepFn(Math.max(0, intervalSeconds * 1000));
  }
}

// ---------------------------------------------------------------------------
// GitHub comment upsert
// ---------------------------------------------------------------------------

function createGitHubClient({ fetchFn, apiUrl, token }) {
  const root = String(apiUrl || 'https://api.github.com').replace(/\/+$/, '');
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  async function request(method, urlPath, body) {
    const res = await fetchFn(`${root}${urlPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const detail = (parsed && parsed.message) || `HTTP ${res.status}`;
      throw new Error(`GitHub API ${method} ${urlPath} failed: ${detail}`);
    }
    return parsed;
  }

  return {
    async listComments(owner, repo, issueNumber) {
      const all = [];
      for (let page = 1; page <= 20; page += 1) {
        const batch = await request(
          'GET',
          `/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100&page=${page}`
        );
        if (!Array.isArray(batch) || batch.length === 0) break;
        all.push(...batch);
        if (batch.length < 100) break;
      }
      return all;
    },
    async createComment(owner, repo, issueNumber, body) {
      return request('POST', `/repos/${owner}/${repo}/issues/${issueNumber}/comments`, { body });
    },
    async updateComment(owner, repo, commentId, body) {
      return request('PATCH', `/repos/${owner}/${repo}/issues/comments/${commentId}`, { body });
    },
  };
}

function findMarkedComment(comments, sha) {
  const marker = markerFor(sha);
  return (comments || []).find((c) => c && typeof c.body === 'string' && c.body.includes(marker)) || null;
}

async function upsertComment({ github, owner, repo, issueNumber, sha, body, existing }) {
  const found =
    existing !== undefined
      ? existing
      : findMarkedComment(await github.listComments(owner, repo, issueNumber), sha);
  if (found) {
    await github.updateComment(owner, repo, found.id, body);
    return { action: 'updated', commentId: found.id };
  }
  const created = await github.createComment(owner, repo, issueNumber, body);
  return { action: 'created', commentId: created && created.id };
}

function parseExistingVerdict(commentBody) {
  const body = String(commentBody || '');
  let verdict = '';
  if (/Tribunl verdict: COMPLETE/.test(body)) verdict = 'complete';
  else if (/Tribunl verdict: REJECT/.test(body)) verdict = 'reject';
  const receipt = body.match(/Receipt:\s*(https?:\/\/\S+)/);
  const leaf = body.match(/Evidence leaf:\s*`([^`]+)`/);
  const task = body.match(/Task:\s*`([^`]+)`/);
  const failed = body.match(/Failed checks:\s*(\d+)/);
  const failedIds = [];
  const tableSection = body.split('### Failed checks')[1];
  if (tableSection) {
    for (const line of tableSection.split(/\r?\n/)) {
      const row = line.match(/^\|\s*([^|]+?)\s*\|/);
      if (row && row[1] !== 'Check' && !/^-+$/.test(row[1])) failedIds.push(row[1]);
      if (line.startsWith('Passed checks:')) break;
    }
  }
  return {
    verdict,
    receiptUrl: receipt ? receipt[1] : '',
    leaf: leaf ? leaf[1] : '',
    taskId: task ? task[1] : '',
    failedCount: failed ? Number(failed[1]) : null,
    failedIds,
  };
}

// ---------------------------------------------------------------------------
// Runner plumbing
// ---------------------------------------------------------------------------

function setOutput(env, name, value, appendFile) {
  const file = env.GITHUB_OUTPUT;
  const text = value === undefined || value === null ? '' : String(value);
  if (!file) return;
  const delimiter = `tribunl_${crypto.randomBytes(8).toString('hex')}`;
  appendFile(file, `${name}<<${delimiter}\n${text}\n${delimiter}\n`);
}

function appendSummary(env, markdown, appendFile) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  appendFile(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

function readEvent(env, readFile) {
  if (!env.GITHUB_EVENT_PATH) return {};
  try {
    return JSON.parse(readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function isForkPullRequest(event) {
  const pr = event && event.pull_request;
  if (!pr || !pr.head || !pr.base) return false;
  if (pr.head.repo && pr.head.repo.fork) return true;
  const headRepo = pr.head.repo && pr.head.repo.full_name;
  const baseRepo = pr.base.repo && pr.base.repo.full_name;
  return Boolean(headRepo && baseRepo && headRepo !== baseRepo);
}

// ---------------------------------------------------------------------------
// Main run
// ---------------------------------------------------------------------------

async function run(env, deps = {}) {
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const sleepFn = deps.sleepFn || sleep;
  const log = deps.log || ((line) => console.log(line));
  const readFile = deps.readFile || ((p, enc) => fs.readFileSync(p, enc));
  const appendFile = deps.appendFile || ((p, text) => fs.appendFileSync(p, text));
  const exec = deps.exec;

  const apiKey = getInput(env, 'api-key');
  if (apiKey) log(`::add-mask::${apiKey}`);

  const fail = (message) => {
    const safe = apiKey ? String(message).split(apiKey).join('***') : String(message);
    log(`::error::${safe}`);
    return 1;
  };

  try {
    const event = readEvent(env, readFile);
    const pr = event.pull_request || null;
    const sha =
      (pr && pr.head && pr.head.sha) || env.GITHUB_SHA || 'unknown';
    const forkBehavior = (getInput(env, 'fork-behavior') || 'skip').toLowerCase();
    const commentEnabled = parseBool(getInput(env, 'comment'), true);
    const failOnReject = parseBool(getInput(env, 'fail-on-reject'), true);
    const skipIfJudged = parseBool(getInput(env, 'skip-if-judged'), true);

    // Fork PRs do not receive repository secrets, so the key arrives empty.
    // Skip with a clear notice instead of failing every outside contribution.
    if (isForkPullRequest(event) && !apiKey) {
      const message =
        'Tribunl verdict skipped: this pull request comes from a fork, so repository ' +
        'secrets (including the Tribunl API key) are not available to the workflow. ' +
        'A maintainer can rerun judging from a branch in the base repository.';
      if (forkBehavior === 'fail') return fail(message);
      log(`::notice::${message}`);
      appendSummary(env, `## Tribunl verdict: skipped\n\n${message}`, appendFile);
      setOutput(env, 'verdict', 'skipped', appendFile);
      return 0;
    }
    if (!apiKey) {
      return fail(
        'Input api-key is empty. Pass a Tribunl API key from a repository secret, ' +
          'for example api-key: ${{ secrets.TRIBUNL_API_KEY }}.'
      );
    }

    const jobType = (getInput(env, 'job-type') || 'code').toLowerCase();
    const jobValueUsd = parseNumber(getInput(env, 'job-value-usd'), 100);
    if ((jobType === 'code' || jobType === 'core') && jobValueUsd < 25) {
      return fail(
        `job-value-usd must be at least 25 for job-type ${jobType}; got ${jobValueUsd}.`
      );
    }

    const repoFull = env.GITHUB_REPOSITORY || '';
    const [owner, repo] = repoFull.split('/');
    const issueNumber = pr ? pr.number : event.issue && event.issue.number;
    const githubToken = getInput(env, 'github-token') || env.GITHUB_TOKEN || '';
    const github = createGitHubClient({
      fetchFn,
      apiUrl: env.GITHUB_API_URL,
      token: githubToken,
    });
    const canComment = Boolean(commentEnabled && owner && repo && issueNumber && githubToken);
    if (commentEnabled && issueNumber && !githubToken) {
      log('::warning::comment is enabled but no github-token is available; skipping the PR comment.');
    }

    // Idempotency guard. Submit is not server-idempotent, so a rerun could
    // create (and charge for) a second verdict for the same commit. The
    // marker comment from the first run is the record that this SHA was
    // already judged.
    let existingComment = null;
    if (canComment && skipIfJudged) {
      try {
        existingComment = findMarkedComment(
          await github.listComments(owner, repo, issueNumber),
          sha
        );
      } catch (err) {
        log(`::warning::Could not check for an existing Tribunl comment: ${err.message}`);
      }
      if (existingComment) {
        const prior = parseExistingVerdict(existingComment.body);
        if (prior.verdict) {
          log(
            `Commit ${sha} was already judged (${prior.verdict}); ` +
              'skipping submit. Set skip-if-judged: false to judge again, ' +
              'which creates a new verdict and may charge again.'
          );
          setOutput(env, 'verdict', prior.verdict, appendFile);
          setOutput(env, 'leaf', prior.leaf, appendFile);
          setOutput(env, 'receipt-url', prior.receiptUrl, appendFile);
          setOutput(env, 'task-id', prior.taskId, appendFile);
          setOutput(env, 'failed-checks', prior.failedIds.join(','), appendFile);
          appendSummary(
            env,
            `## Tribunl verdict: ${prior.verdict.toUpperCase()} (already judged)\n\n` +
              `Commit \`${sha}\` already has a Tribunl verdict comment, so no new verdict was submitted.\n\n` +
              (prior.receiptUrl ? `- Receipt: ${prior.receiptUrl}\n` : '') +
              `- All verdicts: ${VERDICTS_URL}`,
            appendFile
          );
          if (prior.verdict === 'reject' && failOnReject) {
            return fail('Tribunl verdict for this commit is reject (from the earlier run).');
          }
          return 0;
        }
      }
    }

    // Brief: explicit input, then file, then PR title and body, then a default.
    let brief = getInput(env, 'brief');
    const briefFile = getInput(env, 'brief-file');
    if (!brief && briefFile) brief = readFile(path.resolve(briefFile), 'utf8');
    if (!brief && pr) {
      brief = [pr.title, pr.body].filter(Boolean).join('\n\n');
    }
    if (!brief) {
      brief =
        'Judge the delivered work against the brief. For a code change, check that ' +
        'the change does what it claims, handles edge cases, and does not break ' +
        'existing behavior.';
    }
    const briefCapped = truncateToCap(brief, CAPS.brief, 'Brief');
    brief = briefCapped.text;
    if (briefCapped.truncated) {
      log(`::warning::Brief truncated from ${briefCapped.originalLength} to ${CAPS.brief} characters.`);
    }

    // Deliverable: explicit file, then text, then the PR diff.
    let deliverable = '';
    const deliverableFile = getInput(env, 'deliverable-file');
    const deliverableText = getInput(env, 'deliverable');
    const useDiff = parseBool(getInput(env, 'diff'), true);
    if (deliverableFile) {
      deliverable = readFile(path.resolve(deliverableFile), 'utf8');
    } else if (deliverableText) {
      deliverable = deliverableText;
    } else if (useDiff) {
      const baseSha =
        (pr && pr.base && pr.base.sha) || event.before || '';
      const headSha = (pr && pr.head && pr.head.sha) || event.after || env.GITHUB_SHA || '';
      if (!baseSha || !headSha || /^0+$/.test(baseSha)) {
        return fail(
          'diff is enabled but no base and head commits were found in the event payload. ' +
            'Run on pull_request, or pass deliverable / deliverable-file instead.'
        );
      }
      const built = gitDiff({ baseSha, headSha, exec });
      deliverable = built.text;
      log(
        `Deliverable built from git diff ${baseSha}...${headSha}: ` +
          `${built.files.length} changed file(s), ${deliverable.length} characters` +
          (built.truncated ? ` (truncated from ${built.originalLength})` : '') +
          '.'
      );
    } else {
      return fail(
        'No deliverable: pass deliverable, deliverable-file, or set diff: true on a pull request.'
      );
    }
    const deliverableCapped = truncateToCap(deliverable, CAPS.deliverable, 'Deliverable');
    deliverable = deliverableCapped.text;
    if (deliverableCapped.truncated) {
      log(
        `::warning::Deliverable truncated from ${deliverableCapped.originalLength} to ${CAPS.deliverable} characters.`
      );
    }
    if (brief.length + deliverable.length > CAPS.total) {
      return fail(
        `Brief plus deliverable is ${brief.length + deliverable.length} characters, ` +
          `over the ${CAPS.total} total cap. Shorten the brief or deliverable.`
      );
    }

    let rubric = getInput(env, 'rubric');
    if (rubric && (rubric.startsWith('{') || rubric.startsWith('['))) {
      try {
        rubric = JSON.parse(rubric);
      } catch {
        return fail('Input rubric looks like JSON but does not parse. Fix it or pass plain text.');
      }
    }

    const client = createTribunlClient({
      fetchFn,
      baseUrl: getInput(env, 'base-url') || DEFAULT_BASE_URL,
      apiKey,
    });
    const { taskId } = await client.submit({
      brief,
      deliverable,
      jobType,
      jobValueUsd,
      rubric: rubric || undefined,
    });
    setOutput(env, 'task-id', taskId, appendFile);
    log(`Tribunl task submitted: ${taskId}. Polling for the verdict.`);

    const timeoutSeconds = parseNumber(getInput(env, 'poll-timeout-seconds'), 600);
    const intervalSeconds = parseNumber(getInput(env, 'poll-interval-seconds'), 5);
    const { task, state } = await pollToTerminal({
      client,
      taskId,
      timeoutSeconds,
      intervalSeconds,
      sleepFn,
      log,
    });

    if (state === 'auth-required') {
      const checkoutUrl = findCheckoutUrl(task);
      const message =
        'Tribunl needs payment before judging this commit (auth-required). ' +
        'CI cannot pay interactively. Set up a free trial, a prepaid balance, or a ' +
        'card on file for the API key, then rerun the workflow.' +
        (checkoutUrl ? ` Checkout: ${checkoutUrl}` : '');
      const markdown = renderPaymentComment({ sha, taskId, checkoutUrl });
      appendSummary(env, markdown, appendFile);
      if (canComment) {
        try {
          await upsertComment({
            github, owner, repo, issueNumber, sha, body: markdown, existing: existingComment || undefined,
          });
        } catch (err) {
          log(`::warning::Could not post the payment-needed comment: ${err.message}`);
        }
      }
      setOutput(env, 'verdict', 'auth-required', appendFile);
      return fail(message);
    }
    if (state === 'input-required') {
      return fail(
        `Tribunl task ${taskId} is waiting for more input (input-required), which CI cannot provide. ` +
          `Check the task at ${VERDICTS_URL} and rerun with a fuller brief or deliverable.`
      );
    }
    if (state === 'failed' || state === 'canceled' || state === 'cancelled') {
      const detail = taskMessage(task);
      return fail(
        `Tribunl task ${taskId} ended in state ${state}.` + (detail ? ` ${detail}` : '')
      );
    }

    const parsed = parseVerdictTask(task);
    if (!parsed.verdict) {
      return fail(
        `Tribunl task ${taskId} completed but no verdict artifact was found in the response.`
      );
    }

    setOutput(env, 'verdict', parsed.verdict, appendFile);
    setOutput(env, 'leaf', parsed.leaf, appendFile);
    setOutput(env, 'receipt-url', parsed.receiptUrl, appendFile);
    setOutput(
      env,
      'failed-checks',
      parsed.failedChecks.map((c) => c.id || 'check').join(','),
      appendFile
    );

    const markdown = renderComment({ sha, parsed, taskId });
    appendSummary(env, markdown, appendFile);
    if (canComment) {
      try {
        const result = await upsertComment({
          github, owner, repo, issueNumber, sha, body: markdown, existing: existingComment || undefined,
        });
        log(`Tribunl verdict comment ${result.action} on PR #${issueNumber}.`);
      } catch (err) {
        log(`::warning::Could not post the Tribunl verdict comment: ${err.message}`);
      }
    }

    log(
      `Tribunl verdict: ${parsed.verdict}. Passed ${parsed.passedCount} of ${parsed.checks.length} checks.` +
        (parsed.receiptUrl ? ` Receipt: ${parsed.receiptUrl}` : '')
    );
    if (parsed.verdict === 'reject' && failOnReject) {
      return fail(
        'Tribunl verdict is reject. See the PR comment and step summary for the failed checks.'
      );
    }
    return 0;
  } catch (err) {
    return fail(err && err.message ? err.message : String(err));
  }
}

if (require.main === module) {
  run(process.env).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.log(`::error::${err && err.message ? err.message : String(err)}`);
      process.exitCode = 1;
    }
  );
}

module.exports = {
  CAPS,
  DEFAULT_BASE_URL,
  getInput,
  parseBool,
  truncateToCap,
  normalizeState,
  markerFor,
  parseVerdictTask,
  taskState,
  findCheckoutUrl,
  renderComment,
  renderPaymentComment,
  buildDiffDeliverable,
  gitDiff,
  createTribunlClient,
  pollToTerminal,
  createGitHubClient,
  findMarkedComment,
  upsertComment,
  parseExistingVerdict,
  isForkPullRequest,
  run,
};
