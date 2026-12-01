# Run evaluations on GitHub Actions

Use this procedure for a single evaluation, a small comparison, or a larger
experiment. GitHub Actions hosts the evaluator in VMs; it does not replace the
evaluator with a native Copilot cloud-agent task.

For an implementation of this contract, see
[`distributed-campaign-tooling.md`](distributed-campaign-tooling.md). The
included scripts and workflow template are product-neutral. Keep each corpus,
hidden evaluator payload, release asset, and result in a private carrier
repository.

## Run one writable task

Use the corpus's existing split workflow when the agent needs to edit files,
build, or run tests. Use a response-only case for advice or a decision. Use a
live product run only when the claim depends on the deployed app or service.

```text
Candidate-only archive -> writable checkout -> patch + transcript
                                                   |
Full private archive -----------------> fresh checkout + independent checks
                                                   |
                                          verdict + judge results
```

1. **Start with source.** Reuse one existing case or a small source slice.
   Give the agent the normal build or test command and a public example that
   reaches the requested behavior. Keep the reference patch and held-out
   checks out of the checkout. Use the runner's installed tools or a pinned
   setup step. Add an image or dependency archive only when the case needs it.
2. **Choose the split host route.** In a carrier that supports macOS host
   grading, set `runtime.platform` to `os: macos`, `architecture: arm64` and
   `grading.execution: host`. Bind commands to the actual workspace, not a
   container-only path. Use `runtime.nodeVersion` when the carrier supports
   that optional binding. The split route does not support external dependency
   archives. Confirm the candidate job receives only the candidate archive and
   the fresh grading job receives the full archive.
3. **Seal and run one case.** Start from a working case in the same carrier.
   Reuse its package runtime and the
   [existing packer](distributed-campaign-tooling.md#build-split-payloads).
   Pin candidate and judge models available to that runner before sealing.
   Verify the candidate archive excludes hidden answers. If the route or
   grader is new, use the cheapest hosted control: the unchanged source
   should miss the target, and a known-good patch should pass it and preserve
   regressions. Reuse matching proof. Publish both archives and the completion
   map as private assets. [Dispatch the existing workflow](#start-with-the-existing-workflow)
   with those assets, their checksums, and one `attempt_id`. Set
   `max_parallel: "1"` in the input file for `gh workflow run --json`.
4. **Read what happened.** Verify the retained checksums. Read the transcript
   for actual edits and commands reaching the changed behavior, not just the
   final reply. Read the fresh reconstruction and test receipts for the
   executable verdict. Keep judge results separate. If judging or retention
   fails, [resume that stage](#6-recover-stages-without-replaying-candidates)
   from the original artifact, not from a new agent run.

The split route above is for source-based development tasks, not hostile-code
isolation. If your carrier cannot provide the split and its required tools,
name that prerequisite. Do not substitute a read-only case or hand the agent
the hidden package.

## Start with the existing workflow

1. Locate the corpus's private evaluation repository, Actions workflow,
   packaged task runtime, and saved dispatch inputs. Reuse them rather than
   creating a new runner. The reusable template is
   `templates/distributed-campaign.yml`; its required inputs define the setup
   needed when no applicable workflow exists.
2. Freeze the cases, skill snapshots, model settings, checks, limits, and
   attempt set. Reuse matching packages and route proof. A small comparison
   needs only its planned control and candidate attempts, not a large search.
3. Confirm the selected platform and task runtime support the required tools
   and checks. Read the tooling guide's
   [candidate-isolation limits](distributed-campaign-tooling.md#candidate-isolation)
   before selecting split payloads. Missing setup or unsupported routing is a
   concrete Actions prerequisite, not a reason to switch to local or CCA runs.
4. Dispatch the workflow from its pinned source using the complete saved input
   file. Keep credentials in repository secrets, not workflow inputs:

   ```sh
   gh workflow run distributed-campaign.yml \
     --repo OWNER/PRIVATE_CARRIER --ref FROZEN_REF \
     --json < dispatch-inputs.json
   ```

   Use the configured workflow's actual filename. Set `max_parallel` for the
   planned attempts and available capacity; the template default is not an
   experiment budget. `attempt_id` selects one planned attempt for a pilot.
   Record the exact returned run identity; if none is returned, resolve the
   dispatch by its source and inputs before observing or recovering it.
5. Observe that exact run with `gh run view RUN_ID --repo OWNER/PRIVATE_CARRIER`.
   Download its named retained artifact, verify its checksum, and read the
   embedded results. Workflow success alone is not a behavioral pass.

The sections below define packaging, stage recovery, and result interpretation.
Apply them to the frozen attempt set; they do not require extra treatments,
repetitions, or model pilots when unchanged route proof already applies.

## 1. Freeze the execution universe

Assign one stable attempt ID to every case, treatment, repetition, model, and
platform combination. Write the complete expected matrix before dispatch.

Seal one immutable campaign release with separately addressed candidate and
hidden payloads. The candidate payload contains:

- frozen candidate-visible cases;
- target-skill and treatment snapshots;
- pinned evaluator code;
- pinned tool and dependency identities;
- platform routing;
- timeouts and resource limits; and
- the expected attempt matrix.

The hidden payload contains deterministic graders, judge packets, reference
artifacts, and any evaluator-only fixtures. Publish both as private,
checksum-addressed assets under one manifest. Record archive, manifest,
evaluator commit, CLI, dependency, and container or runner identity. Do not
rebuild either payload to repair an outer orchestration defect when its sealed
inputs remain valid.

The candidate stage materializes only the candidate payload into an isolated
workdir. Hidden payloads remain unavailable to that process and session.
Structured tool logs must prove candidate reads stayed inside the candidate
workdir and its explicit allowlist. Download or materialize hidden payloads
only after candidate execution and patch capture have ended. Use a separate
job or runner for the hidden stage so a process left behind by candidate code
cannot observe later evaluator downloads. Reconstruct the candidate from its
captured patch and verify its Git tree before product proof.

Complete when workers can verify the campaign manifest, candidate execution
cannot address hidden bytes, and the expected attempt set is immutable.

## 2. Separate stages and outcomes

Model the attempt as independently receipted stages:

1. candidate setup and model execution;
2. candidate patch and status capture;
3. product build and exercise;
4. deterministic target and regression grading;
5. independent judges;
6. retention and checksum publication.

Write a receipt before crossing each destructive or expensive boundary. Record
whether the candidate model launched, its terminal state, the retained patch,
and every downstream stage result.

The first launched model outcome is immutable. A later evaluator failure does
not authorize another candidate run. Only a failure proven to occur before
model launch may receive a replacement attempt.

Complete when a failed workflow can be classified from receipts without
guessing whether candidate work occurred.

## 3. Prove one route before fan-out

Treat evaluator development as its own test pyramid. Use the cheapest check
that exercises the changed boundary:

1. unit-test pure planning, receipt, parsing, and validation logic;
2. run a tiny packaged fixture for archive, handoff, filesystem, and process
   behavior;
3. use a no-model canary or retained candidate artifact for runner, platform,
   dependency, product, grader, and judge integration; and
4. spend one real model attempt only after the cheaper layers pass.

Test cost includes package construction and compression, release upload and
artifact download bytes, runner startup, native compilation, model execution,
judge execution, and elapsed feedback time. Prefer a small source tree and
tiny artifacts when they exercise the same boundary. Do not use a long native
build or multi-gigabyte artifact as the first smoke test for receipt parsing,
stage routing, permissions, or recovery.

For a new or changed route, run a representative campaign pilot through each
route the experiment actually uses:

- macOS native;
- Linux native or container;
- browser or desktop product proof;
- cloud-agent or external execution engine; and
- any special multi-workspace transport.

Use the exact campaign payloads, secrets, security flags, pinned binaries, and
artifact paths the full matrix will use. A token or dependency smoke test is
useful only when it reproduces that exact child-process boundary.

When a real pilot has already produced an immutable model result, reuse its
retained candidate or product artifact for every downstream repair. Replay only
the first invalid stage and its dependents. Do not consume another model
attempt to test grader permissions, receipt decoding, judge parsing, retention,
or final reconciliation.

Keep execution-engine cohorts separate from workflow-treatment rankings unless
the experiment was designed to compare them as the same independent variable.
When candidate-safe and hidden payloads are split, use only routes with a
separate candidate job and complete hidden-stage dependency provisioning. The
included reusable workflow rejects split Linux-native attempts and split
attempts that require external dependency archives.

Complete when every route produces a checksum-verified retained receipt and its
result semantics are understood.

## 4. Dispatch the planned unfinished attempts

Create a completion manifest from already valid observations. The planner
subtracts those exact attempt IDs from the expected matrix and refuses:

- an unknown exclusion;
- duplicate attempt IDs;
- a treatment, case, repetition, or platform mismatch; or
- a plan whose included plus excluded attempts do not equal the frozen matrix.

Set `max-parallel` to the admitted runner capacity. High concurrency is correct
when attempts have isolated workspaces, unique branch or artifact names, and no
shared mutable product fixture. Route platform-specific cases explicitly rather
than serializing the entire matrix behind the rarest runner.

Private repositories and private release assets prevent external disclosure;
they do not establish candidate isolation. Candidate jobs receive only their
allowlisted payload and workdir. Hidden evidence and secrets enter only the
later stage that requires them.
Strip host-selection variables from model child processes when those variables
would redirect authentication to the wrong service.

Complete when every unfinished attempt is requested once and Actions shows the
expected fan-out.

## 5. Treat artifacts as the transport

Every job uploads a final retained archive even when a later stage fails.
Include:

- stage receipts;
- candidate transcript and identity;
- candidate patch and status;
- deterministic logs;
- product logs and evidence;
- judge outputs;
- workflow and evaluator identity; and
- a retention manifest with SHA-256 values.

Download artifacts by exact run and artifact identity. Verify the published
checksum before extraction. Use fail-closed extraction, absolute patch paths,
and a fresh destination. Preserve source run IDs and archive hashes through
every recovery.

Do not infer worker status from a dirty directory or partial artifact listing.
Use the workflow result and embedded receipts.

Complete when retained bytes can reconstruct the exact candidate and every
stage used in the result.

## 6. Recover stages without replaying candidates

Classify failures:

- **pre-model infrastructure**: setup, publication, credential, or runner
  failure before the model launched;
- **candidate outcome**: timeout, model failure, or completed candidate work;
- **product failure**: candidate retained, product build or exercise failed;
- **grader failure**: candidate and product retained, deterministic grading
  failed to run;
- **judge failure**: executable evidence retained, judge invocation or format
  failed;
- **retention failure**: earlier stages completed, final archive publication
  failed.

Recovery rules:

- replace only proven pre-model failures;
- resume product, grader, judge, or finalization stages from retained evidence;
- never convert a failed executable gate into a pass because judges liked the
  patch;
- preserve predecessor failure evidence and record `candidateRerun: false`;
- bind recovery to exact attempt ID, case revision, treatment, repetition,
  source run, source commit, artifact name, and checksum; and
- use bounded retries for transient pre-model publication, network, or runner
  failures while retaining full diagnostics.

An overall workflow may show failure while an authoritative recovery finalizer
succeeds. Use the retained effective receipt, not the workflow color alone.

Complete when each effective observation has one traceable first model outcome
and any recovery changes only invalid downstream infrastructure.

## 7. Reconcile exactly

After all dispatches settle:

1. download every candidate effective artifact;
2. verify its checksum;
3. classify failed jobs by model-launch state;
4. build the replacement lineage for proven pre-model failures;
5. select exactly one effective receipt per expected attempt ID; and
6. reject the map unless expected, effective, missing, extra, and duplicate
   counts reconcile.

Do not use broad recent-run queries as the source of truth. Persist exact
dispatch ledgers and source-run lineage.

The final map records:

- effective attempt ID;
- source kind;
- source and recovery run IDs;
- archive checksum;
- candidate rerun status;
- stage outcomes;
- judge outcomes; and
- composite result.

Complete when there are zero missing, extra, or duplicate effective
observations.

## 8. Analyze failures before changing the skill

Aggregate by case, treatment, repetition, stage, timeout, target, regression,
product proof, judge agreement, runtime, and source kind. Paired comparisons
against a baseline are more informative than raw totals when the same cases and
repetitions are shared.

For skill-change treatments, score two layers independently:

- **Instruction uptake:** whether each applicable changed rule is observed,
  partial, absent, or not applicable in candidate actions and artifacts.
- **Product movement:** whether the known defect disappeared, preservation
  held, and the earliest failure frontier moved later than the paired control.

Keep useful uptake evidence even when the case remains red. Do not call it
product improvement when the same defect recurs at the same frontier. Classify
product movement as `Conquered`, `Strict improvement`, `Mixed`, `No signal`,
or `Regression`, and retain the per-rule uptake rows beneath it.

Inspect repeated failures by case. Separate:

- skill defects;
- execution variance;
- packet ambiguity;
- harness setup defects;
- reference-implementation coupling; and
- genuine product difficulty.

If every treatment fails at the same setup boundary, repair the case rather
than teaching the skill to accommodate the broken evaluator. Publish a new case
revision; never rewrite the historical result.

Complete when proposed skill changes are grounded in valid executable signals.

## 9. Report with evidence integrity

The report states:

- matrix shape and exact completeness;
- campaign-release and result-map identity;
- first-outcome and recovery rules;
- execution-level outcomes;
- target, regression, product, and judge outcomes separately;
- instruction uptake for each applicable changed skill rule;
- product-movement classification and earliest failure frontier;
- paired treatment effects;
- repeatability;
- per-case concentration;
- runtime and available cost proxies;
- invalid or inconclusive case findings; and
- uncertainty from sample size, retries, unavailable telemetry, or repaired
  judge formats.

Judges never override executable failures. Plausible code with a failed target,
regression, or product gate remains a failure.

Have independent model families review the final report against the result map
and analysis data. Correct factual or interpretive drift without changing the
underlying observations.

Complete when the report can be regenerated from the checksum-bound effective
map and every conclusion states its evidence limits.
