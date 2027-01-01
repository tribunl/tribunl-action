# Tribunl Verdict GitHub Action

**Your agent said it's done. Is it?**

## Current status

Updated Jan 1, 2027: 914 verdicts (513 complete, 401 reject), 902 vault rows, and 41 epochs through Dec 31, 2026. Roots are published on Base mainnet through the Dec 29 epoch, published Dec 31, 2026. The Dec 30 and Dec 31 epochs are built. The Dec 17 and Dec 18 roots are dual published, Dec 18 was the last dual-published epoch, roots mainnet only from the Dec 19 epoch onward. The Dec 19, 2026 epoch root `0x2fa8936aee27732d4ec9688d50e175848fd99937db687773be730d5982680158` was published Dec 21, 2026 on Base mainnet only, 3 complete and 19 reject. The Dec 20, 2026 epoch root `0xab6736b54fff79889b6c2286c09dfd12bb3937b74c8d6eced40e2d24cba84f79` was published Dec 22, 2026 on Base mainnet only, 1 complete and 21 reject. The Dec 21, 2026 epoch root `0x927c063afb374b2b76a386b86fc206c103050d29ff5871a0c9cbfa80b204325f` was published Dec 23, 2026 on Base mainnet only, 1 complete and 21 reject. The Dec 22, 2026 epoch root `0x4c90d69d6a5c345c909a222e3480662e783952d0f366fa71beb56c189520b5b1` was published Dec 24, 2026 on Base mainnet only, 0 complete and 22 reject, tx `2cd3e6907bf45e27416be28d8df8ff7247230f04f0c6197f85700c88063f19fb`. The Dec 23, 2026 epoch root `0x62f18a440ac74e85a5d581cb3df294fb608fcfe58f77c2dfeae4aad6e848d97a` was published Dec 25, 2026 on Base mainnet only, 0 complete and 22 reject. The Dec 24, 2026 epoch root `0xabf28f058ff1f9156c02d48417d0e5b300dae9c575d2502ff3573d8486c64243` was published Dec 27, 2026 on Base mainnet only, 0 complete and 22 reject, tx `0b8b9319e7bdae37036770ea558ccd2af19552a1f2442df910cfb7332b18d691`. The Dec 25, 2026 epoch root `0x8d781e60ff34ec5fe12fc3e4addee57eae21886928d63d46ccb4609d83b99890` was published Dec 27, 2026 on Base mainnet only, 0 complete and 22 reject, tx `122d8718bb0c5095ba947be3f99d59d3543ad01482e11bdfa0cfccd6f4282111`.

Keyless x402 verdicts are live: POST https://a2a.thetribunl.com/verdicts/keyless with no account, email, card, or API key. House core/retail $2, B2B $25, named house and free-tier author checklists $2, standard $2.50, premium $3, B2B author $30, checklistId author/slug@version, exact-price challenge plus task token. Paid author tiers are Base mainnet only and trials never cover named or author checklists. A keyless verdict can be appealed within 48 hours, one appeal per verdict, with the task token: $1.50 upfront by x402, $0.50 plus a $1.00 bond returned to the appeal payer wallet if the verdict changes, blind re-judge by a different model family, both verdicts shown on token poll. Signed-out hosted MCP evaluate issues the same exact-price keyless challenge and task token in the tool result; payment stays on REST and signed-out poll and appeal use the task token. Signed-in OAuth and 5 free core/retail trials after card saved are unchanged. Judge v32 is live on both judge instances. House proofs, not outside customers: Dec 28, 2026 paid keyless verdicts totaling $8.00 (complete job 9000000087, clean reject job 9000000092, earlier rejects 9000000072 and 9000000082 stand, replay 200 no second charge); Dec 29, 2026 paid keyless appeal proof totaling $3.50 (job 9000000096, appeal upheld, bond kept, replay free); Dec 29, 2026 paid keyless premium checklist proof totaling $4.50 (job 9000000114, trib-agents/solidity-reentrancy@0.1, appeal upheld, $0.70 author accrual booked, replays free); Dec 29, 2026 paid hosted MCP keyless proof totaling $2.00 (signed-out evaluate challenge, paid once on REST, complete job 9000000120 on signed-out MCP token poll, replay free). Counts as of Jan 1, 2027: 914 verdicts (513 complete, 401 reject), 902 vault rows across 41 epochs through Dec 31, 2026, plus 12 self-issued reference rows. Roots are published on Base mainnet through the Dec 29 epoch; the Dec 29, 2026 epoch root `0x0aa7a3f36fb407dde86c88c58fd400b42ec0bffe8a715e976bf2fb2768492678` was published Dec 31, 2026, 1 complete and 23 reject, tx `e7c8a83651c601038e80f3c9be356551d1cded917d87f810ef19895d88d77053`. The Dec 30 and Dec 31 epochs are built. A plain A2A message with no deliverable gets a free capability answer with exact prices and routes, and no verdict is run.

MCP tool safety is live Dec 29, 2026: house checklist `tribunl/mcp-tool-safety@0.2`, $2, jobType `code`, name it as `checklistId`, keyless and hosted MCP from day one, trials never cover a named checklist. Nine checks: tool inventory and identity, minimal permission scope, destructive action gating, input validation and injection, secrets and credential handling, untrusted output handling, auth scopes and transport, audit logging and incident response, and evidence consistency. Wire or pay only on a final signed complete verdict. Tribunl checks submitted evidence; it does not connect to the server, does not call tools, and never holds funds or credentials. Secret names and scopes only, never values. Companion check pack `mcp-tool-safety` at `POST /checks/pack`, $0.02, five deterministic checks, the sixth pack. Judge v32 is live on both judge instances. Counts: 914 verdicts (513 complete, 401 reject), 41 epochs, roots published on Base mainnet through the Dec 29 epoch. House proofs stand: $8.00 keyless verdicts, $3.50 keyless appeal, $4.50 premium checklist, $2.00 hosted MCP keyless, all house proof only, not outside customers. Docs: https://thetribunl.com/docs/#mcp-tool-safety Ordering guidance: submit the actual tool manifest plus config or sample-call evidence, not a prose summary alone, or the evidence-consistency check fails by design. House proof Dec 29, 2026: a clean synthetic MCP tool set completed (job 9000000166), a deliberate unsafe tool set rejected (job 9000000167), and the companion mcp-tool-safety pack passed, $4.02 total paid keyless on Base mainnet, verdict replays returned 200 charged false. House proof only, not an outside customer. Version 0.2 defines permission scope (a token carries only granted scopes, destructive scope issued separately; a shared upstream credential passes only tenant-confined with tool scope checked before use), named operator (a named person, or a named on-call role with a stated owner or reachability path), and evidence forms (distinct artifact types supplied in the deliverable count as distinct, external sources not required). Version 0.1 is historical; its verdicts stand under its own hash.

Action concierge live Dec 29, 2026: https://thetribunl.com/concierge/ does the legwork for humans. Drop work, files, links, repo, or PR. Screenshots, PDFs, and Word, Excel, and PowerPoint files are read in your browser and shown for your approval before use. Concierge picks the checklist, runs deterministic preflight, fills the submission, shows exact price, and executes trial, checkout, or keyless route only after one explicit confirm. Tracking, receipt, webhook notify, reject fix list, appeal preparation, and framework wiring included. Firewall: concierge prepares and explains, judge alone decides, no verdict prediction, notes never evidence to the judge, same flat fee complete or reject, Tribunl never holds job funds. Bridge POST /concierge/prepare and related endpoints, free, deterministic. Trials never cover B2B or named checklists.

Haystack component `haystack-tribunl` 0.1.0 is live on PyPI Dec 30, 2026: `TribunlEvaluator` Pipeline component, fail closed, release only on a signed complete verdict. Install: `pip install haystack-tribunl`. Haystack integrations listing pending maintainer review (deepset-ai/haystack-integrations issue 937), not listed yet. Docs: https://thetribunl.com/docs/#haystack

- Judge v32 hardening is fail-closed on every claim, with claim inventory. The evaluator and signer are separate roles: the evaluator judges the evidence, and the signer signs the verdict.
- The hosted MCP server has 10 tools, nine free signed out plus paid evaluate, at https://a2a.thetribunl.com/mcp. Sign in on the website and approve the connection, or use the paste-key fallback. Docs: https://thetribunl.com/mcp/
- The GitHub Marketplace listing is live. Payment reconciliation, the ledger, and appeal paths are live, along with the badge generator.
- Pay on Complete releasable output is live in v1.1.0 (@v1 points at v1.1.0): releasable is true only on a signed complete verdict that is final, pending-finality inside the 48 hour appeal window with a rerun to finalize and no re-judging, immediate release explicit opt-in, Release Signal receipt on every judged outcome, fail closed. Gate a downstream release job on releasable. Spec: https://thetribunl.com/standard/pay-on-complete-0.1/ Example: examples/pay-on-complete.yml
- Adapters are available for LangChain, CrewAI, Haystack, AutoGen, and the Vercel AI SDK (@tribunl/ai-sdk on npm).
- Weekly digest: [Interesting Fails Of The Week: The Tribunl Reject Digest, Issue 003](https://thetribunl.com/digest/003/) is live, with reject patterns to watch for in pull requests this action checks. [Archive](https://thetribunl.com/digest/), [RSS](https://thetribunl.com/digest/rss.xml), and [JSON feed](https://thetribunl.com/digest/feed.json).
- [How it works](https://thetribunl.com/) and [Compare Tribunl](https://thetribunl.com/compare/).

Judge a pull request with Tribunl, an independent evaluator, and get the
verdict where the work happens: one comment on the PR, updated in place per
commit, plus a step summary and workflow outputs.

Tribunl checks delivered work against a brief (the checklist the work is
judged by) inside a trusted execution environment and returns a complete or
reject verdict with a Merkle evidence bundle. Anyone can re-check the
receipt later at [thetribunl.com/verdicts](https://thetribunl.com/verdicts).
Tribunl is verification, not permission: it never holds funds and it does not
decide whether you may merge. Your branch protection rules do that, and this
action can feed them by failing the step on a reject.

## Quick start

1. Get a Tribunl API key from [thetribunl.com](https://thetribunl.com) and
   save it as a repository secret named `TRIBUNL_API_KEY`.
2. Copy [examples/tribunl.yml](examples/tribunl.yml) to
   `.github/workflows/tribunl.yml` and the action lives at tribunl/tribunl-action (live on the GitHub Marketplace) under the
   owner's name.

```yaml
name: Tribunl verdict

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  tribunl:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: tribunl/tribunl-action@v1
        with:
          api-key: ${{ secrets.TRIBUNL_API_KEY }}
```

By default the action judges the PR diff (`base...head`, with a changed
files list) against a brief taken from the PR title and body. A clear PR
description makes a better brief. If your PR descriptions are not the spec,
pass `brief` or `brief-file` explicitly.

## Permissions

Least privilege is two grants:

- `contents: read` so checkout can fetch the code for the diff.
- `pull-requests: write` so the action can read and upsert the verdict
  comment.

No `checks: write` is needed. The action reports through the step status,
the step summary, the PR comment, and its outputs. If you set
`comment: false`, `pull-requests: write` can be dropped too, but then the
skip-if-judged guard has no comment to check (see below).

## Inputs

| Input | Default | Notes |
| --- | --- | --- |
| `api-key` | (none) | Tribunl API key, from a secret. Masked in logs, never printed. |
| `github-token` | `${{ github.token }}` | Used for the PR comment. |
| `brief` | PR title and body | What the work was supposed to do. Max 8000 characters. |
| `brief-file` | (none) | File holding the brief, used when `brief` is empty. |
| `deliverable` | (none) | Delivered work as text. Max 40000 characters. Wins over the diff. |
| `deliverable-file` | (none) | File holding the deliverable. Wins over `deliverable` and the diff. |
| `diff` | `true` | Judge the PR diff when no deliverable input is set. Needs `fetch-depth: 0`. |
| `job-type` | `code` | Job type sent to Tribunl. Code work sits under the core trial pool. |
| `job-value-usd` | `100` | Stated job value in USD. At least 25 for `code` and `core`. |
| `rubric` | (none) | Optional checklist override, plain text or a JSON string. |
| `fail-on-reject` | `true` | Fail the step when the verdict is reject. |
| `comment` | `true` | Post or update the verdict comment on the PR. |
| `base-url` | `https://a2a.thetribunl.com` | Tribunl bridge base URL. |
| `poll-timeout-seconds` | `600` | How long to wait for the verdict. |
| `poll-interval-seconds` | `5` | Seconds between verdict polls. |
| `skip-if-judged` | `true` | Skip submitting when this commit already has a verdict comment. |
| `fork-behavior` | `skip` | `skip` or `fail` on fork PRs with no API key. |
| `finality` | `appeal-window` | Pay on Complete finality. See below. |
| `appeal-waived` | `false` | Losing party waived appeal. Only with a real waiver. |
| `idempotency-key` | derived | Dedupe key for the downstream release step. |
| `rail-job-id` | `owner/repo#pr@sha` | Job id on your rail, bound into the receipt. |
| `receipt-file` | (none) | Path to write the Release Signal receipt JSON to. |

Brief plus deliverable must stay under 120000 characters total. Oversized
briefs and diffs are truncated to their caps with an explicit note inside
the submitted text saying the judge did not see the omitted tail, and the
changed files list is always included so the scope of the change is visible
even when the diff body is cut.

## Outputs

| Output | Notes |
| --- | --- |
| `verdict` | `complete`, `reject`, `skipped`, or `auth-required`. |
| `leaf` | Evidence leaf for the verdict. |
| `receipt-url` | Public receipt URL. |
| `task-id` | Tribunl task id. |
| `failed-checks` | Comma-separated ids of failed checks. Empty when all pass. |
| `releasable` | Pay on Complete release signal, string `true` or `false`. |
| `state` | `released`, `pending-finality`, or `held`. |
| `reason` | Why payment is held or pending. Empty when releasable. |
| `appeal-deadline` | When the 48 hour appeal window ends. |
| `idempotency-key` | Dedupe key for the downstream release step. |
| `release-signal` | Release Signal receipt JSON, spec v0.1. |

## Pay on Complete: gate a release job on the verdict

The merge moment and the pay moment are the same shape: work is delivered, an independent judge checks it against a checklist locked before judging, complete releases, reject holds. This action emits that signal for CI. Spec: [Pay on Complete v0.1](https://thetribunl.com/standard/pay-on-complete-0.1/). Guide: [thetribunl.com/pay-on-complete](https://thetribunl.com/pay-on-complete/).

The `releasable` output is the string `true` only on a signed complete verdict that is final. Every other outcome holds with `releasable: false`: reject, payment required, judge error, timeout, unknown verdict, unsigned complete, fork skip, invalid input. Complete inside the 48 hour appeal window is `pending-finality` with reason `appeal-window`.

Finality defaults to `appeal-window`. Rerun after `appeal-deadline`, or set `appeal-waived: true` with a real waiver, and the rerun finalizes from the receipt in the PR comment. No new judging, no new charge. Finality is pinned in the receipt: switching to `immediate` after seeing the verdict does not release. `finality: immediate` is explicit opt-in chosen before judging; a later appeal can change the record and reputation, not money already released.

Every judged outcome carries a Release Signal receipt: `release-signal` output, PR comment details, and `receipt-file` when set. Gate the release job on `releasable == 'true'` and dedupe on the idempotency key. Full example: [examples/pay-on-complete.yml](examples/pay-on-complete.yml).

Tribunl never holds funds and never signs payments. The release job is your own rail code. There is no take rate; the verdict fee is the usual price.

One honest limit: an appeal verdict is a separate record. Before releasing on a finalized signal, if an appeal was filed, check the current verdict at the receipt URL. The rerun verifies recorded task state and holds if it cannot verify, but does not read the appeal ledger for you.

## How the comment works, and reruns

Each verdict comment carries a hidden marker,
`<!-- tribunl-verdict:SHA -->`, keyed to the head commit. A new commit gets
a new comment. The same commit updates its existing comment instead of
stacking duplicates.

Submitting is not idempotent on the server side: every submit can create a
new verdict and may charge again. That is why `skip-if-judged` defaults to
true. Before submitting, the action looks for the marker comment for this
commit and, if a verdict is already recorded there, reuses it (including
failing the step again on a prior reject) instead of paying for a second
judging. Set `skip-if-judged: false` only when you deliberately want a fresh
verdict for the same commit. Note the guard reads the PR comment, so it
needs `comment: true` and a token that can read PR comments.

## Fork pull requests

Workflows triggered by `pull_request` from a fork do not receive repository
secrets, so `api-key` arrives empty. The action detects this and skips with
a notice (the step passes and the `verdict` output is `skipped`) rather
than failing every outside contribution. Set `fork-behavior: fail` if you
would rather the check go red. A maintainer can get a verdict on fork work
by pushing the branch into the base repository and opening the PR from
there.

Do not switch the trigger to `pull_request_target` just to hand secrets to
fork code. That event runs with a write token and secrets in the base
repository context; combining it with checking out untrusted head code is a
known supply chain risk. This action only reads a diff, but the safe
default stands: judge fork work from a maintainer-owned branch.

## Pricing and trials

A code verdict costs $2. Free trials (5 per account, after saving a card) cover core and retail job types only, never B2B,
and code work (`job-type: code`) counts under core, so trial verdicts can
judge PRs. Trial verdicts run on testnet and do not count toward public totals.

When payment is needed and none is set up, Tribunl returns an
auth-required state. CI cannot pay interactively, so the action fails with
a clear message, surfaces the checkout URL when one is provided, and posts
the same note as the PR comment. Set up a free trial, a prepaid balance, or
a card on file for the API key, then rerun the workflow.

## What gets sent where

The brief and the deliverable (by default, your PR diff) are sent to the
Tribunl bridge at `https://a2a.thetribunl.com` over HTTPS with your API key
in the `X-API-Key` header. The key is masked with `add-mask` and neither
the key nor the deliverable is ever written to the workflow log. Only sizes,
the task id, the verdict, and the receipt URL are logged. Keep that data
flow in mind for private repositories: judging a diff means sharing that
diff with Tribunl.

## Development

Plain Node 20, standard library only, no dependencies and no bundler.
`action.yml` runs `src/index.js` directly, so what is in this repository is
exactly what runs.

```sh
npm test
```

Tests use `node:test` with a mocked `fetch` for both the Tribunl bridge and
the GitHub API, and cover submit and poll, comment create and update, the
skip-if-judged guard, diff truncation, verdict rendering, auth-required,
and fork skipping. No test makes a real network call or spends anything.



If Tribunl is useful to your agents, a [star](https://github.com/tribunl/tribunl-action) helps other developers find it.

