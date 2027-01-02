# Architecture Audit Report Template

Use this structure in Step 4 of `architecture-audit` so every audit report is concise, evidence-backed, and directly actionable by fresh subagents.

---

```markdown
# Architectural Audit: <Project or Subsystem>

> **Audit mode:** Strictly read-only on `<repo-path>` at `<commit-sha>` (`<clean|dirty working tree; snapshot scope>`). Zero repository files modified (verified against Step 1 baseline manifest). **Test & mutation execution:** `<N/M planned checks ran in an isolated scratch copy; K UNEXECUTED — see Section 2 | static fallback only — execution UNEXECUTED (<missing prerequisite>)>`.

## Executive Summary ("So What")

2–4 concise paragraphs covering:
- codebase footprint and primary components;
- what is genuinely strong (preserve, do not rewrite);
- the 3–4 structural problems driving most risk or velocity drag;
- recommended posture (Phase 0 test gate -> prioritized reversible slices; zero speculative frameworks).

---

## 1. System Architecture, Entry Points & Ownership

- Compact Mermaid diagram (if helpful; note if renderability was not verified locally).
- Table of entry points: `Entry Point | Transport/Runtime | Owns | Key Boundary Risk`.
- Persistent storage roots, **state-scoping matrix** (`Store / Sidecar / Setting | Current Scope | Intended Scope | Bleed / Clobber Risk`), and cross-package dependency cycles (exact import hops).
- Live service/daemon freshness table (when auditing an actively running local system: `Service | Process / Build Evidence | Verdict (matches snapshot / stale / unverifiable)`).
- Concrete end-to-end user/data flow AND (when multi-entity) cross-entity switch flow traced across all layers (including failure/shutdown path).
- Repeat-bug loop synthesis (if git/transcript history was audited).

---

## 2. Test the Tests: Baseline, Boundary Fidelity & Mutation Checks

### A. Baseline Test Suite Status

| Suite / File | Runner | Baseline | Finding (failures, runner drift, skipped in CI) |
|---|---|---|---|

### B. Boundary & External-Harness Coverage

| Boundary / Environment Matrix | Unmodified Prod Code Exercised E2E? | Covered Variants & Failure Modes | Uncovered Gaps & Recommended External Harness |
|---|---|---|---|

### C. Mutation Check Results (X Killed, Y Survived, Z Unexecuted)

State why each invariant was selected and confirm scratch-copy isolation + green baseline for executed rows.

| ID | Target (`file:line`) & Mutation | Selection Rationale | Test Run | Verdict (`KILLED`/`SURVIVED`/`UNEXECUTED`) | Takeaway / Reason |
|---|---|---|---|---|---|

---

## 3. Structural Findings Register (Ranked by Risk)

### P0 — Active Bugs, Data Loss, Deadlocks, Security & Safety (Fix First)

| # | Area | Exact Source (`file:line`) | Defect, Reachable Trigger & Real-World Impact |
|---|---|---|---|

### P1 — Concurrency, Resource Leaks, Scalability & Split-SSOT Seams

- Numbered, source-cited findings + Split-SSOT inventory table (`Seam | Duplicate Locations | Drift Failure Mode`).

### P2 — God Files, Shotgun Surgery & Co-Change Hotspots

- Hotspot table (`File | LOC | Commits | Primary God Symbol(s)`) + top co-change pairs.

### P3 — Verified Dead Code (Safe Pruning)

- Exact file:line symbols confirmed unused.

---

## 4. Proposed Deterministic CI Fitness Guards

List 3–8 concrete guards (AST/import-cycle/SSOT/contract/security/budget) to compile via `guardrails` so fixed invariants stay green.

---

## 5. Prioritized, Reversible Refactoring Roadmap

### Anti-Bloat Rules for Executing Subagents
- Keep existing stack and zero-speculation boundaries (name what NOT to introduce).
- Execute one slice per fresh subagent in order; every slice passes tests + kills its target mutations before merging.

### Phase 0 (Gate): Repair & Harden the Test Harness
- Fix pre-existing broken suites, unify the repo test command, close `UNEXECUTED` test-isolation/dependency prerequisites, close unexercised critical boundaries (variants and failure modes) via the external black-box harnesses recommended in Section 2.B, and add regression tests killing all `SURVIVED` mutations.

### Slice 1 — <Highest-ROI Safety, Persistence, Concurrency & Security Hotfixes>
- **Objective & Non-goals:**
- **Files in scope:**
- **Verification & Mutations Killed:**
- **Rollback boundary:**

### Slice 2 — <Primary SSOT Consolidation / Boundary Cleanup>
...

### Slice 3..N — <God-File Seam Extractions / Optional Pruning>
...

---

## 6. Decision Points Before Writing Code

1–3 concrete decisions for the user (scope/sequence, compatibility policy, parallel-work coordination).
```
