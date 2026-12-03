# Merge workspace_11_4 into main

This merge combines main at `00016f5` with workspace_11_4 at `b95f6ce`, preserving both branches in Git history.

## Result

- Exam and Final Exam use question queue → student responses → one-question grading.
- Homework, Lab, Quiz, and Other open student responses directly and show the full assignment rubric.
- Submission waits for saves, confirms the grading scope, and returns to the appropriate student list. Failed or partially failed saves stay in the workspace for retry.
- The existing compact rubric, notes, criterion editing, import/export, regrade review, optimistic version checks, and answer locks remain available.
- Main's newer backend, migrations, audit log, scan splitting/review, analytics, report downloads, score display, assignment edit return paths, and deployment/install changes are retained. Backend and sample data are unchanged from `00016f5`.
- Main's section filtering is connected to the new grading queue and student-response lists. The selected section survives grading and submission.

## Keyboard shortcuts

Removed N/P and left/right-arrow student navigation because it bypassed the new explicit Submission-and-return workflow. Kept number keys for criteria, J/K and up/down arrows for moving between questions in whole-assignment grading, and the shortcut help button. Shortcuts operate only on displayed questions, respect locks and submission state, and ignore text input. In exam grading, help lists only the relevant criterion shortcuts.

## Conflict resolution

Both branches contain large amounts of overlapping code under different histories. The shared workspace code checkpoint `ca54d14` was used to distinguish the later grading-flow changes from main's newer work. Main's subsequent backend and unrelated UI changes were retained, and the later workspace grading changes were integrated with them. No history was rewritten.

## Validation

- Frontend production build passed.
- All 82 frontend unit tests passed.
- All 17 Chromium end-to-end tests passed using mocked APIs and generated sample PDFs. These cover exam and whole-assignment flows, edits/import/regrade, save failures, locks, mobile layout, section filtering, and keyboard scope/navigation.
- ESLint passed for changed JavaScript/JSX source files.
- Backend suite: 173 passed, 44 skipped, 1 failed. PostgreSQL integration tests require `GRADEFLOW_TEST_DSN` and were skipped. The failure, `test_quiz_1_baseline_is_unchanged`, is an existing fixture/template mismatch (`KeyError: uid_region`); it was independently reproduced on unmodified main at `00016f5`. This merge does not change those backend or data files.
- `git diff --check` passed.
