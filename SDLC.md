# SDLC workflow

This repository uses the unified SDLC workflow (the `sdlc-*` agent skills). Configuration lives in [`.sdlc.yml`](.sdlc.yml); validate it with:

```bash
pnpm run sdlc:validate-config -- .sdlc.yml
```

`pnpm run validate` runs the configuration check plus the project's own checks. The validator in `scripts/sdlc/` is a vendored copy of the `sdlc` skill's `validate-config.mjs`; refresh it when the skill changes. The validator only strips comments that follow whitespace, so `.sdlc.yml` has no full-line comments. Document settings here instead.

## Records

| Record | Labels | Purpose |
| --- | --- | --- |
| Feature issue | `sdlc`, `sdlc/feature`, one phase label | Durable source of truth: outcome, scope, requirements, system design, flavor, child links, verification strategy, risks, decisions. |
| Work item issue | `sdlc`, `sdlc/work-item`, one state label | One deliverable slice with its own branch and PR, linked to its feature and design item. |

Each managed issue carries exactly one `<!-- sdlc-record ... -->` metadata block. Approval history is appended, never overwritten.

## Lifecycle

1. **Requirements** (`sdlc-wayfinder`): refine an idea into an approved requirements spec; creates the feature issue with `sdlc/requirements`.
2. **Design** (`sdlc-design`): adds the code-informed system design and delivery flavor to the feature issue (`sdlc/design`), then creates the work item issues.
3. **Implement** (`sdlc-implement`): one work item per branch, verified, with an evidence handoff.
4. **Orchestrate** (`sdlc-orchestrate`): review with the `general` and `risk-security-operability` reviewers (at most two remediation passes), then draft PR promotion.
5. **Reconcile** (`sdlc-reconcile`): after a human merges, verify the PR, close the work item and update the feature checklist.

Planning, requirements and design always need explicit human approval. Pull requests are never merged automatically.

## Label mappings

Canonical names map onto this repository's existing label scheme (`labels.mode: mapped`):

| Canonical | Forgejo label |
| --- | --- |
| `sdlc` | `sdlc` |
| `sdlc-feature` | `sdlc/feature` |
| `sdlc-work-item` | `sdlc/work-item` |
| `sdlc-requirements` | `sdlc/requirements` |
| `sdlc-design` | `sdlc/design` |
| `ready` | `status/committed` |
| `in-progress` | `status/in-progress` |
| `review` | `status/needs-review` |
| `complete` | `status/closed` |
| `blocked` | `status/blocked` |
| `needs-discovery` | `needs/refinement` |

Automation filters on `sdlc` first and then checks type, state and provenance locally; the `status/*` labels alone are never treated as SDLC records.

## Policies

- **Delivery flavors:** `thin-slice` (default), `stepwise`, `feature`. The flavor changes only how work is split into issues and PRs.
- **Branches:** `{issue-number}-{short-slug}` from `main`, for example `3-form-renderer`, in a worktree under `.claude/worktrees`. Commits reference their work item issue.
- **Pull requests:** created only after asking (`pull_request.creation: ask`); never merged by an agent.
- **Verification:** tests and acceptance checks are required, manual evidence when relevant, and unrelated changes are rejected.
- **Concurrency:** one work item at a time (`orchestration.max_concurrency: 1`); `automatic_lifecycle` is off.
- **Reconciliation:** a work item closes when its PR is verified merged; the feature closes when all children are complete.
