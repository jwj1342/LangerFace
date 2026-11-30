# PR #250 device UI and marker review follow-up

The operator requested device-family detection before size fallback, portrait-only
phone UI, and fixing the [PR review comment](https://github.com/jwj1342/LangerFace/pull/250#issuecomment-7253108903)
together with these improvements in the existing PR. Source commit:
`53ea886d9dfe20afc188ff89efca8b65f19feee5`.

## Result

Browser-exposed device identity selects phone, tablet or desktop UI; dimensions
are used only for unknown identities. Phones display a bilingual portrait-only
notice in landscape. The workbench stays mounted, hidden and inert, retaining
the photo, markings, incision candidate and review when portrait resumes.

The review correctly identified that the expanded incision sheet covered the
lower photo. Active phone marker tools now occupy the existing bottom dock;
the sheet is hidden and the same tool nodes move back on exit. The canvas does
not shrink. Confirm, exit, scan size and cancellation remain accessible.
The regression taps the lower photo directly at widths 320, 393 and 560 with
height 640, without manually collapsing or reopening the sheet.

## Identity and validation

- Runtime source: `7f6122b2d95ab6a17eaf43dacb01a0027410901dc5f698153c9f06fe0e6643db`.
- Algorithm remains `0.104.2-candidate.4`, digest `a0c304232c9a9bf9c679f89cdce6e1fa8e829a6cd94ce066e4690d78c7d4b1dc`.
- Typecheck, production build, workflow page and viewport contracts passed.
- Targeted direct-tap, cancellation/retry and freehand interaction: 3 passed.
- Extended workflow/layout/freehand browser suites: 22 passed, 1 existing skip
  for unavailable private assets. This overlaps the targeted run and is not
  a claim of 25 distinct cases.
- Photo-camera test on the packaged build: passed, including review retention
  through rotation, camera flips, mirroring, failed switching and return to
  the same photo.
- Windows ASAR and Android APK resources matched the packaged web output;
  iOS Xcode ZIP resources also matched. Local package version: `0.1.3-local.24`.
  iOS is source only, with no signed IPA; Mac resources are prepared with no
  native Mac build or physical-device acceptance claimed.
- Independent source recovery: `local_outputs/recovery-packages/pr250-device-marker-review-20261129/manifest.json`.
  Every copied file was checked against its size and SHA-256. Model weights,
  media, logs, build outputs and local installation files are not PR payload.

Exact-head GitHub CI remains a separate result to be checked after pushing.
PR #250's earlier `d291070` CI does not validate this source.

CI follow-up identified two obsolete test assumptions: the status fixture used
the host desktop identity for synthetic unknown touch devices, and a workflow
helper still waited to collapse the now-hidden marker sheet. The fixture now
supplies consistent UA, platform and client hints, preserves the unknown-device
fallback matrix, and checks identified phones and touch desktops across resize.
All 54 development/production/query/input combinations passed locally; both
intentional status-defect injections were rejected. The workflow helper now
asserts the sheet is hidden before tapping directly. This changes tests only;
the complete workflow regression file passed 10 tests with its 1 original skip;
the accepted runtime digest and local.24 package remain identical. The frozen
recovery package stays unchanged, with test follow-ups recoverable from Git.

## Operator facts and boundaries

The operator was shown the local preview bound to `53ea886` and the full new
digest, and explicitly answered: “已查看并接受，文件均已保存”. This supplies
the current UI evaluation and editor-save confirmation. Previous HF acceptance
is retained under `pr250BeforeDeviceMarkerReview20261129` in the release registry
and is not transferred to this code.

HF remains on product source `b6b243f`; this task authorizes updating PR #250,
not deploying HF or merging the PR. The main checkout retains its unrelated
accumulated changes; only reviewed paths are synchronized. Medical disclaimers,
Stage 1/Stage 2 candidate boundaries and clinician confirmation remain. No
paper figures, detector thresholds, models or private patient data are changed.

## Follow-up: phone repair controls (2026-11-30)

The [new review comment](https://github.com/jwj1342/LangerFace/pull/250#issuecomment-7258420546)
identified that the phone marker dock hid the existing repair and clear-repair
buttons. Source `78f2dc59e9487b806a1da32387debc5961a4a7c3` restores both in
the existing 90px dock, using four columns and two rows. Confirm, scan size,
conditional cancellation and exit remain accessible. The same controls and
controller state are reused; the photo size and unobstructed lower-photo area
are preserved. Product changes are confined to CSS.

- Runtime source: `1d478ca31fde098c000b64883379e2756acdd236ce5861a1eb69613aa2b31ead`.
- Algorithm digest remains `a0c304232c9a9bf9c679f89cdce6e1fa8e829a6cd94ce066e4690d78c7d4b1dc`.
- The existing lower-photo regression retains real successful recognition at
  320, 393 and 560px widths. It then supplies a deterministic repairable Worker
  response, enters repair with a touch, draws a native touch stroke and clears
  it with a touch. Assertions cover controller count, rendered stroke removal,
  button states and detector-input pixels returning to their pre-stroke hash.
  The fixture tests the repair UI contract, not recognition accuracy.
- The stroke uses CDP's native touch gesture with `preventFling: true`. Raw
  touchMove/end input swallowed the following tap even on a minimal standalone
  page; the completed finger stroke avoids that synthetic inertial gesture.
  There is no extra clearing tap, mouse substitution or controller mutation.
- Chinese/English controls fit at each width; pending recognition disables
  repair/clear while cancellation and retry remain available. Both targeted
  regressions passed. Typecheck, production build, architecture/docs and recovery
  gate tests passed. Extended browsers: 31 passed, 2 existing skips. Packaged
  photo-camera review: 1 passed. Pushed-head CI is recorded separately.
- Independent recovery: `local_outputs/recovery-packages/pr250-phone-repair-controls-20261130/manifest.json`,
  300 source copies verified by size/hash; manifest SHA-256
  `d280ae210627296c03cfa3086aea0728246c356efe4f7f62f7489e9fa08d9a87`.
- The operator viewed the new `78f2dc5` preview at port 4193 and explicitly
  replied “已查看并接受，文件均已保存”. This is a new evaluation bound to
  `1d478ca3…2b31ead`; the preceding acceptance is preserved under
  `pr250BeforePhoneRepairControls20261130` and is not transferred.

Local evidence and packaging scripts are under
`LangerFace-Local/out/pr250-repair-controls-20261130`. Package version is `0.1.3-local.25`. Windows Setup/ZIP, Android APK and iOS
Xcode source ZIP were built; their web resources match byte-for-byte. The Windows
installation was updated and its runtime identity, full model, single-instance
launch and phone/desktop UI verified; local.24 was backed up. Android versionCode
25 and the existing signing certificate were verified. iOS has no signed IPA;
Mac has shared resources only, with no native Mac build or physical-device claim. HF remains on `b6b243f`; no HF deployment or PR merge
is included. Existing medical and physical-device validation limits still apply.
