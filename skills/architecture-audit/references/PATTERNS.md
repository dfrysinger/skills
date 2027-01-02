# Empirical Failure-Class Field Guide

Thirteen recurring structural defect classes observed across real fast-moving and agent-written codebases. Use this reference during Step 2 of `architecture-audit` to systematically inspect code rather than relying on ad-hoc impressions.

---

## 1. Split-SSOT Tables & Constant Drift

- **What to look for:** The same enum, capability table, regex, parser, shader/math formula, formatting helper, or config path defined in 2+ files or across two languages (for example, backend Python vs frontend JS, CLI vs MCP/OpenAPI schema).
- **How it fails:** A feature or bug fix updates copy A while copy B silently disagrees — UI display labels leak into machine enums, CLI rejects enum values advertised by an API/tool schema, or two parsers compute different geometry/state from the same input.
- **Target fix:** Consolidate into one zero-dependency leaf module (or server-emitted metadata payload) and delete the duplicate copies. Lock with an SSOT fitness guard.

## 2. Ambient Single-Case Defaults & Falsy-Empty Traps

- **What to look for:**
  - Hardcoded geometry, capacity, locale, tenant, or hardware dimensions (`256`, `128`, `[:1]`, default account/device) left over from the original single-case build.
  - Truthiness fallbacks (`val or DEFAULT`, `arr && arr.length ? arr : DEFAULT`) where an empty array `[]`, `0`, or `""` is a valid domain value.
  - Scalar assumptions on fields that upstream schemas/versions represent as arrays (or vice versa).
- **How it fails:** Adding a second device/tenant/size shifts calculations off-bounds, truncates multi-item collections to the first item, or resurrects a default rule when a profile explicitly sets `[]`.
- **Target fix:** Flow one typed context/spec object through all layers; check `is None` / `!== undefined` explicitly instead of truthiness.

## 3. Unversioned Dual-Channel State & Cache-Key Omissions

- **What to look for:**
  - Clients receiving state over two channels (HTTP responses + SSE/WebSocket push, or background workers + interactive handlers) without a monotonic revision number (`state_rev`, `version`, `etag`).
  - Caches (in-memory, disk, IndexedDB, CDN) keyed only by `(entity_id)` while omitting context axes (`tenant`, `target_config`, `session_uid`, `schema_version`).
  - Content/geometry signatures derived from mutable file `mtime`/`size` (`os.stat`) instead of logical content revision.
  - Navigation/view switches that reset some UI flags inline across 4 call sites instead of one atomic transition function.
- **How it fails:** Out-of-order HTTP responses rewind newer push updates; switching configs serves stale cached outputs; background metadata flushes trigger huge spurious re-downloads; state bleeds across views.
- **Target fix:** Monotonic revision fencing (`ignore rev < lastAppliedRev`), complete composite cache keys with session UIDs, immutable logical content signatures, and one transition owner.

## 4. Coarse-Lock I/O, Lock-Order Inversion & Cross-Lock Shared Files

- **What to look for:**
  - Global mutexes (`app.lock`, `registry.lock`) held across network requests, subprocess execution, or multi-megabyte disk flushes.
  - Lock-order inversion (AB-BA): request thread acquires `Lock A -> Lock B`, while an error/status callback acquires `Lock B -> Lock A`.
  - Two subsystems reading-modifying-writing the same file under different locks, or atomic tempfiles named only `.tmp` or `.tmp.<pid>` (colliding across threads).
  - Timeout fallback code treating `TimeoutError` as "daemon is down" and spawning an overlapping in-process worker.
- **How it fails:** Live deadlocks on error paths, 10–1800 s UI/API freezes behind slow workers, corrupted JSON/config files, or two processes mutating an exclusive resource simultaneously.
- **Target fix:** Snapshot minimal state under lock, run all I/O and subprocesses outside locks, unify file writers behind one `atomic_write` helper (PID + thread-ID/random tempfile) and one lock, and only fall back on explicit connection-refused errors.

## 5. Phantom Calls, Phantom Keys & Swallowed Cleanup Failures

- **What to look for:**
  - Optional-chained method calls (`obj.cleanupFoo?.()`) or dynamic dict reads/writes (`item.get("processed")`, `item["processed"] = False`) where the real method or key has a different name.
  - Shutdown, flush, or recovery paths wrapped in bare `except Exception: pass` / `catch (_) {}`.
  - Leftover references to deleted variables or collections (especially in dynamic JS/Python without `no-undef` lint).
- **How it fails:** Shutdown persistence, cache invalidation, or UI rollback silently becomes a no-op — or crashes at runtime on an untested edge path (such as deleting a project).
- **Target fix:** Run static symbol/undefined checks (`no-undef`, AST/export verification) in CI, audit optional-chained cleanups against actual class prototypes, and log/surface persistence failures loudly.

## 6. Fail-Open Boundaries, Upward Clamping & Missing Safety Bounds

- **What to look for:**
  - Clamping invalid/negative inputs *upward* into active values (for example `max(min_active, val)` turning `-10` into an active command instead of rejecting).
  - Single-axis safety checks that ignore secondary resources or actuators (for example checking a primary worker/channel while ignoring a secondary unit or active background task).
  - Fallback heuristics (hardcoded pixel coordinates, default allow) on destructive actions when verification/OCR/parsing fails.
  - Bundling destructive operations (`delete`, `stop`, `hard power off`, `reset`) under read-only/non-destructive tool annotations or permissions.
  - Advisory/heuristic linter warnings sharing the same channel as hard physical/security blockers.
  - Validation enforced on read paths but skipped on write endpoints (allowing arbitrary internal/structural keys).
- **How it fails:** Silent physical/financial/data damage, misleading safety prompts, or false-positive deadlocks blocking valid work.
- **Target fix:** Fail closed on out-of-range or unverified destructive actions, validate writes against an explicit allowlist/schema, separate destructive tool annotations from read-only ones, and split advisory warnings from hard blockers.

## 7. Unauthenticated Local/LAN Exposure & Unescaped Output Sinks

- **What to look for:**
  - Local dev/workspace HTTP servers documented for LAN/VPN/tunnel exposure without `Origin`/`Host` validation, auth tokens, or root path jails.
  - Path-traversal guards using `target.startswith(base_dir)` without trailing separator or `os.path.commonpath` (vulnerable to sibling directory prefix bypass like `/app/web_secrets`).
  - Endpoints accepting arbitrary `source_path` / `out_path`, unbounded upload bodies, or uncapped render `width`/`height` parameters.
  - Escaping helpers (`escHtml`, parameterized queries, argv lists) defined in the file while other call sites still interpolate untrusted strings into `innerHTML`, SQL, or `os.system` / shell strings.
- **How it fails:** Arbitrary local file read/write, CSRF from any visited webpage, stored XSS via imported third-party files, or trivial memory/CPU DoS.
- **Target fix:** Enforce `commonpath` root jails, reject cross-origin mutating requests, cap payload and render sizes, and route every sink through the single escaping/parameterized helper.

## 8. Silent Override Clobbering & Asymmetric Undo/Reset

- **What to look for:**
  - Translation, migration, or retargeting pipelines that copy only a short hardcoded whitelist of fields and silently drop all other user overrides.
  - Reset actions that delete keys when defaults are resolved from only one of several config scopes (for example base defaults only, missing project or user scopes).
  - Keyboard shortcuts (`Cmd+Z`) calling a different handler than toolbar buttons, or client-side undo stacks racing with server-side undo stacks on the same mutation.
- **How it fails:** Users lose careful configuration changes silently on export/run, Reset corrupts configs, or Undo inverts/re-applies changes out of order.
- **Target fix:** Carry explicit user-diff sets through retargeting, resolve defaults per scope, and route every undo/redo trigger through one authoritative owner.

## 9. Lifecycle Resource, Listener & GPU/Memory Leaks

- **What to look for:**
  - `dispose()` / `unmount()` / `close()` methods that omit `window`/`document` event listeners, `requestAnimationFrame` loops, intervals, timers, or child group geometries/materials.
  - Unbounded in-memory caches holding large parsed payloads, decoded media, or GPU textures with zero LRU cap or explicit disposal.
  - Idle 60 fps animation loops polling layout (`getBoundingClientRect()`) or mutating DOM styles when nothing is moving.
- **How it fails:** Progressive RAM/VRAM growth ending in mobile browser Jetsam crashes, background CPU/battery drain, and zombie callbacks firing on destroyed views.
- **Target fix:** Pair every allocation with symmetric disposal, cap every heavy cache with an explicit LRU + eviction disposer, and drive layout updates from events instead of idle polling loops.

## 10. God Files, Shotgun Surgery, Cycles & Adapter Bloat

- **What to look for:**
  - 3–5 files holding >40% of repository LOC, hub classes exceeding ~1,500 LOC or ~40 methods, and git co-change pairs shifting together in dozens of commits.
  - Cross-package import cycles caused by pure leaf schemas/math living inside an upper-layer server/UI package.
  - 30+ calls across module boundaries into `_private` attributes/helpers.
  - Multi-layer manual glue (for example MCP → subprocess CLI → HTTP router) duplicating the same flag/route table 3–4 times, or bloated tool/API schemas carrying redundant legacy endpoints that tax every model turn.
- **How it fails:** Every small change requires editing 5–7 files, breaks unrelated callers, causes circular import hacks (`sys.path.insert`, inline deferred imports), and slows down both humans and agents.
- **Target fix:** Extract pure leaf specs/math into an acyclic core package, split god files along existing cohesive seams (never into speculative abstract hierarchies), replace `_private` reaches with small public methods, and collapse redundant transport layers.

## 11. Mock Theater, Boundary Blind Spots & Missing External Harnesses

- **What to look for:**
  - Mocks targeting implementation internals (`subprocess.run`) after production code moved to another API (`Popen`), or mock HTTP handlers/stub CLIs that return `200 OK` for any route/flag.
  - Assertions checking only container shape (`len(out) == 4`, `res is not None`) instead of real invariants.
  - **Unit-green / production-broken boundary drift:** unit tests passing against hand-crafted in-process fakes while real integration boundaries (wire protocols, cloud/remote APIs, rendered UI/browser layouts, IPC/external-app automation, multi-entity switching) are never exercised end-to-end.
  - **Missing external fidelity harnesses:** when local development lacks the full user environment matrix (unowned target variants, remote services, multi-entity fleets, locale/OS/layout combinations, or network/disconnect faults), testing relies on patching mocks inside the code under test instead of running **unmodified production code** against an external black-box harness (stub protocol server, synthetic target farm, isolated real-client sandbox, or fault injector).
  - **Stale live runtimes:** running background daemons, sidecar services, or installed wrappers executing an older revision than the audited snapshot so verified fixes fail in live use.
  - Default CI or self-test scripts that hardcode a stale interpreter path or omit newer test files.
  - Zero unit tests on large frontend/UI/geometry modules because pure math was left tangled inside DOM/rendering classes.
  - Verification run solely on one runtime (for example desktop Chromium) when real users hit stricter environments (mobile Safari Range/media/viewport rules, real platform drivers).
- **How it fails:** Regressions ship green, real protocols or external clients diverge silently from mock assumptions, multi-target or unowned configurations fail immediately for real users, and live daemons run stale code after commits.
- **Target fix:** Prefer real-world end-to-end tests over in-process mocks at every external boundary; build reusable external black-box harnesses outside the code under test to flex unmodified production code across missing user environments and fault modes; run targeted mutation checks; unify all suites behind one repo test command; extract pure logic out of UI wrappers; and verify live service freshness after deploys/restarts.

## 12. Repeat-Bug Transcript & Git Loops (Meta-Signal)

- **What to look for:** Three or more commits or user turns patching the same symptom from slightly different angles, or "fix A broke B, revert A, band-aid B" sequences.
- **How it fails:** Point patches accumulate special cases, duplicate tables, and guard regressions faster than they close bugs.
- **Target fix:** Stop point-patching. Trace the loop back to the missing SSOT, state machine, entity scope, or boundary contract from Classes 1–11 and 13, fix it structurally in one reversible slice, and add a CI fitness guard.

## 13. Entity-Scoping Bleed & Capability-Conditioned Clobbering

- **What to look for:**
  - Settings, preferences, sidecar files, caches, temp paths, log files, locks, `localStorage` keys, or singleton UI/module state objects stored globally when they logically belong **per entity** (per target, device, account, tenant, or workspace) or **per document/project**.
  - Legacy single-entity top-level fields kept alongside a newer multi-entity map (e.g., top-level `active_state` coexisting with `entities[id]`) where some readers/writers still consult the global singleton.
  - **Capability-conditioned destructive clamping:** switching from a richer entity A to a simpler entity B writes B's clamped/disabled values back into shared state, silently erasing A's configuration when the user switches back.
  - Endpoints, CLI commands, or background workers that silently fall back to a "default" or "first" entity when an explicit entity ID is missing, ambiguous, or disconnected.
- **How it fails:** Changing a setting on one entity mutates all entities; switching between heterogeneous entities corrupts preferences or routes commands to the wrong target; shared sidecars overwrite each other during concurrent multi-entity activity.
- **Target fix:** Partition every persisted and in-memory state bucket explicitly into `global`, `document/project`, or `per-entity` (keyed by stable entity ID); delete legacy singleton shadows; isolate per-entity state in memory and on disk; clamp or filter strictly at read/render/dispatch boundaries without mutating stored state; and fail closed when an entity target is ambiguous.
