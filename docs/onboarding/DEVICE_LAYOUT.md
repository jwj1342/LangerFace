# Device UI and phone portrait mode

Requested on 2026-11-29: select UI by the device family exposed by the browser,
then use available layout dimensions only when that identity is unknown.

The shared workflow uses `navigator.userAgent`, `navigator.platform`, touch
points and optional low-entropy `userAgentData.platform/mobile`. It does not
request a hardware model or high-entropy identifiers.

| Browser identity | Workflow UI |
| --- | --- |
| iPhone, iPod, Android phone, other explicit mobile identity | Phone |
| iPad, touch-enabled iPad desktop UA, Android tablet | Tablet |
| Windows, macOS, Chrome OS, desktop Linux | Desktop, including touchscreens |
| Unknown identity, touch, width at most 560 CSS px | Phone fallback |
| Unknown identity, touch, width 561–1400 CSS px | Tablet fallback |
| Other unknown identity | Desktop fallback |

Resizing a recognized desktop does not turn it into a phone. A recognized
tablet stays a tablet in split view. A recognized phone stays a phone when
rotated; landscape displays a translated portrait-only notice and makes the
workbench inert and hidden. The existing workbench, canvas, controller and
portal nodes stay mounted so returning to portrait preserves the photo,
markings, candidate geometry and clinician review. This is a browser UI guard,
not a claim that the website can force the operating system to rotate.

Physical Screen Orientation is preferred, followed by Safari's orientation
angle and screen dimensions. A portrait soft keyboard shrinking the viewport
must not trigger the landscape guard. Subscriptions are cleaned up on unmount.

Device detection uses the identity actually exposed by the browser. A desktop
site mode that hides all mobile hints cannot be reliably distinguished from a
desktop browser. Browser emulation is not physical-device acceptance.

This local change has its own source identity. PR #250's `d291070` CI and HF's
`b6b243f` operator acceptance do not validate it. Local package versions and
test results are recorded separately in LangerFace-Local's UI update queue.
No model, recognition threshold, medical rule or paper figure changes here.
Decision-support visualization remains neither surgical instructions nor a
diagnostic tool; Stage 1/Stage 2 remain engineering candidates.

PR #250 review follow-up: while phone controlled-marker mode is active, the
incision sheet is hidden and its existing tool nodes move into the reserved
bottom dock. The canvas retains its size and the lower photo remains directly
touchable without collapsing a panel. Confirm, exit, scan size and cancellation
stay available; exiting restores the incision sheet. Regression checks cover
320, 393 and 560 CSS px at 640 px height, recognition and cancellation/retry.
