---
name: architecture-audit
description: Run a read-only architectural audit of a repository or subsystem — mapping boundaries, dependency cycles, split-SSOT drift, and safety/concurrency flaws, mutation-checking the test suite, and proposing reversible refactoring slices for fresh contexts. Use when auditing a fast-moving or agent-written codebase, diagnosing repeat bug loops or structural debt, or planning refactoring before editing code.
---

# architecture-audit

Audit a codebase **read-only** to expose structural defects, split sources of truth, and weak tests, then deliver prioritized **reversible slices**. Discovery ends at report delivery; execution runs later in fresh contexts so the auditor never rushes into ad-hoc rewrites.

## Core rules

- **Read-only on the target tree.** Inspect files, git history, and runtime metadata without modifying the audited repository. Run all code and test execution — both baseline suites and **mutation** probes — inside a disposable scratch copy outside the target repository, and remove it afterward.
- **Side-effect isolation.** Exclude `.env`/secret files from the scratch copy, clear live credentials and external endpoints, and run only suites that execute offline or against disposable resources. Any test that can touch live databases, external APIs, shared state, or attached hardware stays `UNEXECUTED`.
- **Evidence over opinion.** Every defect cites an exact file, line range, symbol, and reachable failure mechanism. Every structural smell cites real counts (LOC, co-change commits, duplicate sites, import cycle hops).
- **Test the tests first.** A green test suite proves nothing until deliberate **mutations** of real invariants turn a passing baseline **red** for the expected reason. Mock theater and skipped test suites are structural findings on par with production bugs.
- **Simplicity over abstraction.** Propose the smallest change that restores a **single source of truth (SSOT)** and clear ownership. Prefer deleting duplicate tables, extracting cohesive leaf modules, and narrowing lock scope over adding frameworks, build chains, or speculative factories.
- **Compile lessons into fitness guards.** Pair every systemic bug class with a deterministic CI **fitness guard** proposal for `guardrails` so future sessions cannot silently regress it.
- **Respect sibling boundaries.** Route durable verified call-flow diagrams to `arch-map`, CI guard implementation to `guardrails`, scope challenges to `constraint-challenge`, systemic or critical slice designs to `design-doc`, bounded slice execution to `development-loop`, and pre-land diff review to `multi-review`.

## 1. Bound scope, snapshot state, and map topology (read-only)

Identify the repository root, exact audited snapshot (commit SHA plus whether in-scope uncommitted/untracked working-tree files are included), target subsystem or delta range, and any available bug-history sources (git log, issue tracker, or session transcripts). Record a content-level baseline manifest of the audited tree (paths, file types, permission modes, and content hashes covering tracked, untracked, and ignored files) outside the repository so Step 5 can verify zero modification even on dirty or non-git trees.

Map the live system from source evidence:
- entry points, transports, background workers, and persistent storage roots;
- package/module dependency graph (highlighting bidirectional cycles and upward imports from leaf utilities);
- largest files/classes by LOC and git co-change hotspots (pairs of files repeatedly modified together);
- repeat-bug loops in recent commit or transcript history (3+ consecutive patches to the same symptom signal a missing SSOT or state machine).

For large repositories (>15k LOC), partition inspection by subsystem (for example: backend/persistence, frontend/UI, CLI/API/integrations, tests/build). Use the host's read-only subagent delegation when available (including the read-only rule in each prompt); otherwise run the same subsystem partitions sequentially in the current context.

**Complete when:** the audited snapshot and external baseline manifest are recorded, and every entry point, storage root, dependency cycle, top hotspot, and repeat-bug cluster is mapped with exact file paths.

## 2. Trace real flows and hunt failure classes

Trace at least one real end-to-end user or data workflow across process, network, lock, cache, and storage boundaries — following both success and failure/cancellation/shutdown paths.

Read [`references/PATTERNS.md`](references/PATTERNS.md) and check every in-scope subsystem against all 12 empirical failure classes (split-SSOT drift, ambient defaults, dual-channel/cache races, lock traps, phantom cleanups, fail-open safety/security boundaries, override/undo bugs, lifecycle leaks, god-file coupling, and verification blind spots).

Classify every confirmed finding as `P0` (active bug, data loss, deadlock, security, or physical/financial safety), `P1` (concurrency stall, leak, scalability/UX break, severe coupling), `P2` (duplication, god-file hotspot, moderate debt), or `P3` (verified dead code safe to prune).

**Complete when:** at least one end-to-end flow is traced across all layers, every applicable pattern in `references/PATTERNS.md` has been checked against real code, and every kept finding carries exact file:line citations and a concrete trigger.

## 3. Test the tests (baseline and mutation checks in scratch)

Evaluate the safety net against the exact audited snapshot before recommending refactors:

1. **Create an isolated scratch copy first.** Copy the audited snapshot (including in-scope uncommitted and untracked source files, excluding secrets/credentials) into a temporary directory outside the target repository without creating a shared git worktree. Verify the test runner loads source from the scratch copy rather than an editable install or absolute path to the original repository.
2. **Inventory every test file and run safe baselines.** Compare all test files in the snapshot against what CI or the default test command actually executes. Run offline/disposable suites inside the scratch copy; record pre-existing failures, environment mismatches, and skipped suites. Flag large or high-churn modules with zero unit tests and suites relying on echo-`200` mocks or shape-only assertions.
3. **Run targeted mutation checks.** Pick up to 13 load-bearing invariants across the audited scope (typically 5–13 for a full repo, fewer for a small subsystem) and state why each was chosen. For each invariant whose selected tests pass unmutated in the scratch copy and can run offline/disposably: invert or neuter the production condition in the scratch copy, run the selected tests, and restore. Record `KILLED` only for a new failure attributable to the mutated invariant, `SURVIVED` for a valid passing run, or `UNEXECUTED` with the exact reason whenever the probe produces an unrelated/invalid failure (such as a syntax, import, or collection error), baseline tests already fail, scratch loading cannot be confirmed, isolation is unsafe, or execution prerequisites are absent. Remove the scratch copy when finished.

**Complete when:** every test suite's baseline status and runner gaps are recorded, every selected invariant has a `KILLED`, `SURVIVED`, or `UNEXECUTED` verdict with rationale, and the scratch copy is deleted.

## 4. Synthesize guards and reversible slices

Assemble the audit report following [`references/REPORT-TEMPLATE.md`](references/REPORT-TEMPLATE.md):

1. **Phase 0 (Test Gate):** List every pre-existing test failure, runner gap, `SURVIVED` mutation, and `UNEXECUTED` invariant (including the prerequisite/isolation fix needed to prove it) that must close before structural refactoring touches that area.
2. **Deterministic CI Fitness Guards:** Propose concrete, cheap CI guards (AST check, static import-graph cycle check, schema/enum SSOT check, contract round-trip check, or token/size cap) ready for `guardrails`.
3. **Prioritized, Reversible Slices:** Sequence 3–6 slices (fewer for a small subsystem) from highest-leverage safety/correctness hotfixes through SSOT consolidation and god-file seam extraction to optional pruning. For each slice specify:
   - single cohesive objective and explicit non-goals (zero speculative abstractions);
   - exact files in scope;
   - concrete verification command and mutations it must kill;
   - clean rollback boundary (one commit/PR, executable in a fresh context).
4. **Decision Points:** End with 1–3 crisp decisions for the user before execution starts (scope cut, compatibility policy, parallel-work coordination).

**Complete when:** every `P0` finding, every `SURVIVED` mutation, and every `UNEXECUTED` invariant maps to Phase 0 or an explicit slice, every slice is independently testable and reversible, and the report matches `references/REPORT-TEMPLATE.md`.

## 5. Verify read-only integrity and hand off

Compare the target repository against the Step 1 external baseline manifest to confirm zero file edits, zero new untracked/ignored artifacts, and zero leftover scratch copies, then delete the temporary manifest. Present the report with the top `P0` risks and open decisions, and end the audit.

Approved follow-on work leaves this skill and routes by scope: bounded slices go to `development-loop` in fresh contexts, systemic or critical slices go to `design-doc` first, proposed CI guards go to `guardrails`, and non-trivial diffs go through `multi-review`.

**Complete when:** the target repository matches its Step 1 baseline manifest, temporary audit artifacts are cleaned up, and the report is delivered with zero target edits.
