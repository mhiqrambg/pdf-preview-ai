# SDD ledger: docs/rebuild-plan.md

## Execution

- Workspace: existing isolated linked worktree, branch `pdf-preview-ai-main`.
- Baseline: `a419ab3`; existing uncommitted cleanup/review edits are preserved.
- Scope: only `standalone/` plus rebuild/provenance documentation.
- User approved execution; no commits, pushes, remote changes or publications.
- Baseline viewer verification: TypeScript typecheck passed; 95 tests in 13
  files passed before standalone host integration.
- Ruling: keep progress in this document and transient review artifacts in the
  approved OpenCode temporary directory, not `.superpowers/`. The maintainer
  previously requested removal of project-local agent-tool directories.
- Ruling: reviews use working-tree/new-file diffs, not commit ranges, because
  the approved plan explicitly forbids committing.
- Ruling: Task 2 retains current viewer interfaces but introduces a separate
  lifecycle test target if AppKit integration cannot run in the policy target.
- Ruling: retain dependency notices and flag any missing external asset
  permission; implementing a replacement host is not legal clearance.

## Preflight

| Scope | Producer/consumer or consistency check | Resolution |
| --- | --- | --- |
| Task 1 | Tests use four Foundation policy methods; files exist only in new tree | Consistent |
| Task 2 | AppKit host consumes policy + documented JS contract | Preserve exact method/message names |
| Task 3 | Packaging consumes new project/resources and version | No references to old host build products |
| Tasks 1/2 | SwiftPM manifest and policy tests vs lifecycle tests | Extend new manifest without compiling app entry point in tests |
| Tasks 2/3 | Xcode product and resource manifest vs archive validation | Product remains `PDF Preview.app`, archive root is that app |
| Tasks 1/3 | HTTP/resource policies vs packaging fixtures | Separate tests and responsibilities |
| All | New tree, old dirty files, no commits/push | No overwrite/staging of existing work |

## Tasks

- Task 1 implementation: 12 XCTest cases passed. Report in the approved
  temporary `native-rebuild/task-1-report.md`.
- Ruling: header/message-body validation belongs to Task 2's bridge because
  Task 1's specified API does not receive headers or raw messages. Task 2 must
  test malformed headers, numeric state, document IDs and cancellation explicitly.
- Task 1 review: dispatched against new-file diff; no changes to existing host.
- Task 1 review result: policies accepted, one Important contract contradiction:
  terminal-event guarantee did not exempt cancellation/teardown. Fix round 1
  assigned to the implementer; scoped re-review required before Task 2.

- Task 1: complete (working-tree implementation, 12 tests passed, review clean).
  Fix round 1/5: 1 addressed, 0 open; cancellation/teardown exemption accepted.
- [x] Task 1: policies and bridge contract; implementation and independent review.
- Task 2: implementation dispatched; old-tree hash snapshot saved outside repo
  for non-overwrite verification.
- Task 2 implementation: 26 tests passed, universal Release build succeeded.
  Hidden WebKit tests covered PDF navigation, password workflow, document text
  sharing, language, cancellation and stream ordering. System dialogs/visible UI,
  migration, and macOS 15 runtime remain unverified. Icons8 rights unresolved.
- Task 2 non-overwrite check: all 91 tracked old-tree paths match baseline.
- Ruling: Task 3 will use `0.0.1` / build `1`, matching the existing intended
  unreleased app version; the implementer's temporary `1.0.0` is not a release.
  No version tag or release is authorized.
- Task 2 header-validation concern from Task 1 is now implemented and tested.
- Task 2 resource notice sources and copied-file manifest are under
  `standalone/Notices/`, not `standalone/Resources/`.
- Task 2 review: two Important findings, no critical security issue.
  Fix round 1 assigned: OS-language fallback after explicit preference and
  mandatory missing-PDF.js-notice reporting, both with regression checks.
- Task 2 fix round 1 implementation: both regressions reproduced before fixes;
  27 Swift tests, disposable missing-notice fixture and Release build passed.
  Scoped re-review dispatched; no old-tree files changed.
- Task 2: complete (working-tree implementation, 27 tests and Release build passed,
  review clean). Fix round 1/5: 2 addressed, 0 open.
- [x] Task 2: native host, resources and Xcode; implementation and independent review.
- Task 3: independent archive/release/rollback and publication templates dispatched.
- Task 3 implementation: 52 mock packaging fixtures passed; syntax/YAML/Ruby/
  plist checks passed. Real unsigned universal archive produced at version
  `0.0.1` / build `1`. Inactive cask/workflow templates remain unpublished.
- Controller archive check: CRC, single app root, version/identifier and all
  prepared Viewer/Notices bytes verified. Local artifact SHA-256:
  `066ba740e750a4c2bc4ad72f50b3d1df778affb17211354b733238cf3f759757`.
- Controller non-overwrite check: all 91 original tracked paths still unchanged.
- Task 3 independent review dispatched.
- Task 3 review: one Important destination-safety finding. Git `insteadOf` /
  `pushInsteadOf` rules can rewrite the literal destination after origin checks.
  Fix round 1 assigned with release/rollback no-mutation regressions.
- Task 3 fix round 1: effective URL rewrite rules now fail closed; 66 fixtures
  and shell syntax passed. Scoped re-review dispatched. Native archive unchanged.
- Task 3: complete (66 packaging fixtures, archive verified, review clean).
  Fix round 1/5: 1 addressed, 0 open; effective Git URL rewrite guard approved.
- [x] Task 3: packaging; implementation and independent review.
- Final review: complete standalone working-tree diff prepared; independent
  cross-component review dispatched. No commits or old-tree mutations.
- Fresh controller verification: viewer typecheck + 95 tests, 27 standalone
  Swift tests, and 66 packaging fixtures passed. Packaging used mocked remote
  operations only; no actual git/gh mutations.
- Final independent review: READY; no new Critical/Important findings.
  Report: approved temporary `native-rebuild/final-review.md`.
- [x] Final review and verification.
- Implementation complete locally. No commit, push, tag, publication or old-tree
  replacement. Remaining acceptance: visible/system UI, installed migration,
  macOS 15 runtime and Icons8 redistribution permission.
