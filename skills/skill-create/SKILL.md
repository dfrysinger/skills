---
name: skill-create
description: Create or change agent skills through a predictable authoring, validation, and review gate. Use when creating a skill, editing any existing skill's SKILL.md or bundled files (including fixes requested by another agent), or publishing a skill without a lifecycle or curation system.
---

# skill-create

Create or change a skill so its invocation and execution stay predictable.
This procedure owns authoring and review; lifecycle systems may wrap it with
provenance, promotion, scheduling, or curation policy.

## When to use

- A user or agent asks to create, change, fix, or publish a skill. This
  includes every edit to an existing skill's `SKILL.md`, scripts, references,
  templates, or assets.
- A recurring procedure has a clear trigger, interface, and observable finish.
- An existing skill cannot absorb the behavior without losing its class-level
  purpose.

Route fact-only notes, one-off automation, and reference material for an
existing skill to their proper homes instead.

## Prerequisites

- `writing-great-skills` and `multi-review` are available.
- `prompt-engineering` is available for model-facing instruction design.
- The target skill directory or repository is writable.
- Python 3 is available for the bundled validator.

## Quick start

Provide the reusable procedure, intended users, target location, and whether
the skill should be model-invoked or user-invoked. If any are unknown, resolve
them during step 1.

## Procedure

1. **Route and bound the artifact.**
   Search the available skill roots for the same trigger and procedure. Extend
   the closest class-level skill when one already owns the behavior. Otherwise
   choose the target root, audience, publishability boundary, objective, and
   non-goals for a new skill.

   An edit to an existing skill runs every step; here, confirm that skill
   still owns the behavior.

   **Complete when:** one destination is selected, no existing skill has a
   stronger claim, and private context is excluded from anything public.

2. **Shape the skill with the rubrics.**
   Invoke `writing-great-skills` and read its glossary before drafting. Invoke
   `prompt-engineering` to define the behavior contract and plain-baseline
   design; the runnable artifact does not exist yet, so defer its diagnosis and
   measurement steps. Decide the invocation mode, name, leading word, trigger
   branches, information hierarchy, completion criteria, and any deterministic
   helper or disclosed reference the skill needs.

   **Complete when:** the authoring brief states each decision and every branch
   has an observable completion criterion.

3. **Draft one source of truth.**
   Create `SKILL.md`, putting ordered actions in the main file and conditional
   reference behind explicit context pointers. Co-locate each rule with its
   caveats. Put deterministic operations in `scripts/`, long reference in
   `references/`, reusable starting material in `templates/`, and static files
   in `assets/`. Keep optional package-level `README`, `LICENSE`, and `NOTICE`
   files at the skill root. Follow the target host's frontmatter and
   installation conventions.

   If an observed model failure or an explicit behavioral claim warrants
   execution, now apply `prompt-engineering` from diagnosis through measurement
   against the drafted artifact. Otherwise retain its evaluation plan as
   `UNTESTED`; `skill-evaluation` remains proportional rather than mandatory.

   **Complete when:** every line changes invocation or execution, every
   required file exists, no meaning is duplicated, and any claimed prompting
   improvement has the evidence required by `prompt-engineering`.

4. **Run mechanical validation.**
   Run:

   ```sh
   python3 <skill-create-dir>/scripts/validate_skill.py <path-to-SKILL.md>
   ```

   Resolve `<skill-create-dir>` from this active skill's own base directory,
   independent of the current working directory.

   Also run any checks owned by the target repository and exercise every
   bundled script with representative input.

   **Complete when:** every deterministic check exits successfully.

5. **Run the independent review gate.**
   Invoke `multi-review` with the full skill diff, objective, acceptance
   criteria, non-goals, target host conventions, and the
   `writing-great-skills` rubric. Apply verified `must-fix` findings and use the
   bounded follow-up rounds from `multi-review`; optional findings do not block.

   A typo- or formatting-only edit falls under `multi-review`'s exclusion for
   trivial changes and skips this step.

   **Complete when:** every active reviewer family completes and no verified,
   in-scope `must-fix` finding remains, or the edit is typo- or
   formatting-only.

6. **Register, activate, and persist.**
   Add the skill to every manifest or registry required by its target hosts,
   update package versions when the repository requires them, and use each
   host's supported reload or restart path. Commit or publish only the
   inventory that passed steps 4 and 5, and preserve the repository's history
   policy.

   **Complete when:** the skill is discoverable on every intended host, its
   files are persistent, and the committed diff matches the diff that passed
   steps 4 and 5.

## Pitfalls

- A new skill that duplicates an existing trigger creates competing sources of
  truth. Prefer the existing umbrella.
- A validator proves file shape, not prompt quality. The rubric and independent
  review remain required.
- Installation, provenance, and autonomous mutation are lifecycle policy.
  Keep them outside the reusable authoring core unless the target repository
  explicitly owns them.

## Verification

The creation gate passes only when:

1. routing, audience, invocation mode, and non-goals are explicit;
2. the draft applies `writing-great-skills` before review;
3. deterministic validation passes;
4. `multi-review` has no remaining `must-fix` finding, or the edit is typo- or
   formatting-only;
5. all intended hosts discover the activated skill; and
6. the persisted inventory is exactly the inventory that passed steps 4 and 5.
