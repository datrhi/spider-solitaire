# Offline startup and safe updates

## Production architecture and previous failure modes

`npm run build` runs `scripts/build-modern.mjs`; the deployed application is
`modern/boot.js` → `modern/app.js` → Spider UI/WASM. The older Stillplay router,
`src/site/pwa.js`, `src/site/service-worker.js` and `scripts/build.mjs` are not
part of this application's deployment. Changing those files alone has no effect.

Previously the generated worker used network-first navigation, unversioned URLs,
unconditional `skipWaiting()`/`clients.claim()`, and deleted all older caches on
activation. Its client reloaded on every controller change. This delayed cold
starts behind slow networks, interrupted active animations, allowed HTML and
modules from different deployments, and broke older tabs. Save failures were
ignored and failed replay restoration deleted the original save.

## Immutable shell and installation

Every build gets a content-derived ID (including the worker implementation and
CI application version). HTML references `/builds/<id>/…`; relative module imports,
CSS URLs and the WASM `new URL(..., import.meta.url)` remain in that namespace.
The installed manifest URL stays stable; the worker serves its cached versioned
contents so OS metadata can evolve without blocking offline play. The canonical cached shell is `/builds/<id>/`, avoiding Cloudflare's automatic
redirect of `index.html` URLs. Navigation immediately returns the controlling
worker's cached shell without a network race or background HTML replacement.
Query parameters remain available to the game, including shared deals.

The worker downloads the essential graph sequentially on its own thread and
checks each resource's SHA-256 against the generated manifest. The ready marker
is written last. Any failed response, redirect, mismatched content or storage
failure rejects installation and removes that partial generation, preserving the
active build. Activation also checks that all essential cache entries exist.
Missing versioned resources fail closed with 503; they are never substituted
with newer assets or deployment HTML.

Precache contains the game shell, modules (including ranked deal data), WASM,
styles, SVG/PNG icons and versioned web manifest. Cards are inline SVG generated
by the cached modules. The production UI uses system fonts; there are no remote
font/CDN/runtime dependencies. iOS OS launch images are intentionally excluded:
they are OS-managed presentation assets, not required for offline gameplay.
Runtime resources are about 320 KiB per generation. Unversioned copies remain
in deployment output for compatibility with previously served pages, but the
new application only uses the immutable graph.

## Update and activation policy

`modern/pwa.js` registers after the opening animation, a 1.5 s delay, and an idle
callback (2 s timeout). It uses `updateViaCache: 'none'`. Explicit update checks
run at startup, focus, visible `visibilitychange`, `pageshow`, reconnect, and every
5 minutes while visible. Requests share one in-flight promise and automatic
checks have a 30 s throttle. Hidden/pagehide clients stop their interval. Failed
initial registration can retry from lifecycle events or the manual action.
`DEFAULT_UPDATE_POLICY` and the `createPWA({policy})` option configure this policy;
`automatic: false` sets the default for safe-boundary activation. About exposes
separate "Automatically download updates" and "Automatic updates" switches.
Both default on for existing users; the earlier `spider-club-automatic-updates`
preference migrates without changing its meaning. New choices are stored together
in the atomic `spider-club-update-preferences` localStorage record.

| Download automatically | Apply automatically | Behavior |
| --- | --- | --- |
| On | On | Download in the background, apply at safe boundaries |
| On | Off | Download in the background, then offer Update now |
| Off | Off (locked) | Detect metadata, offer Download update, then Update now |

Turning off downloads also turns off and disables automatic application. Turning
downloads back on leaves automatic application off until explicitly enabled.
Preference changes never reload the current board. Open tabs sync through storage
events; failed persistence restores the controls and reports the error.

With downloads off, checks fetch only uncached `/version.json` metadata to show
availability and the badge. They reuse the existing registration without calling
`register()` or `update()`. The Download update action grants an expiring one-use
permit for the exact advertised build before requesting a worker update. The
Update now action is unavailable until a complete, integrity-verified worker is
waiting; downloading alone never reloads the board.

A durable record in the existing worker metadata cache gates **installation**,
including browser-initiated update checks, before any build-resource request.
An automatic install rechecks the gate before each resource and before publishing
the ready marker. Switching downloads off stops subsequent requests and removes
the partial generation; an already in-flight request may finish. Explicit manual
downloads continue under their permit. Expired or wrong-build permits authorize
nothing, and a failed attempt needs another click. The initial offline installation
is still permitted, and complete versions already downloaded are retained.
Policy records and unexpired permits survive lease cleanup. Settings are mirrored
to Cache Storage before the atomic localStorage write, with rollback on failure.

As with the existing worker lifecycle, the browser may activate a downloaded
worker naturally after **all** clients close; this setting does not pin an old
version indefinitely or disable the browser's service-worker lifecycle.
iOS does not need Background Sync or any execution while suspended.

An installed update stays waiting. Its build/version comes from the worker, not
a server metadata race. Before download, availability uses validated version metadata. Updates are announced only inside the About dialog,
which shows the running version, creator, available version, preservation message,
update status and an explicit Update now button. A static red badge on the app
information icon stays visible while an update is pending, including after closing
the dialog or a failed apply. Its accessible label announces update availability.
There is no floating update notice or dismissal state. Manual checks bypass the throttle.
While a worker installs, About shows "Downloading and verifying", the number
of resources verified and cached, and the corresponding completion percentage.
The worker reports monotonic progress after SHA-256 verification and cache writes,
with an INFO snapshot for clients that attach mid-download. Progress is based on
resource count, not bytes; before a snapshot arrives the bar is indeterminate.
Only the tracked installing worker can update it. Failed downloads keep the old
build, retain availability, and offer retry; 100% never enables apply before the
ready marker and waiting-worker handshake.

An actual apply transaction, automatic or manual, shows a noninteractive in-app
status notice with three stages: wait/save, activate, and reopen. The notice uses
the popover top layer when supported so it remains visible over About/win dialogs;
it does not request OS notification permissions or steal focus. The complete
transaction remains visible for at least 1.2 seconds before reload. Failures
restore controls, keep the pending badge and show a brief failure notice.
After successful startup, a six-second notice confirms the running version.
The consumed per-tab transaction drives this acknowledgment, with a last-seen
build marker also covering browser-managed activation after all clients close.
First installation does not announce an update.

Only a requesting document reloads: it waits for `table.busy` (including gestures,
flips and movement) to end, blocks input, forces a successful save, records its
per-tab update/new-game intent, activates the waiting worker, waits for activation
and verifies the active build's cache before reloading once. External controller
changes do not reload another tab. Immutable resource URLs keep those tabs
compatible with the newly active controller. The next load consumes the intent
once and restores the saved board even when opened from a shared-deal URL. If the target build did not load, automatic opening retries are suppressed.
If another tab activated a newer build during the transaction, the actual active
build becomes the transaction target.

Automatic activation is limited to a previously downloaded update on reopening
with no interaction yet, winning, or an intentional new game (toolbar, difficulty
change or F2). New-game intent carries suit/difficulty choices through the reload.
A download completing during active play only shows the About badge. The existing
splash, restore/new-deal animations and card motion drivers are unchanged. An
accepted update uses one normal document reload with the existing startup flow;
there is no additional updater screen.

## Persistence and multiple clients

The existing localStorage key remains `spider-club-game-v1` for compatibility.
The envelope now has `schema: 2`. Legacy envelopes migrate without changing the
replay format. A v1 Spider replay reconstructs the seed, suits, face-up/down cards,
stock, completed sequences, moves, score and supported undo history using the
same core. Elapsed time and difficulty are preserved alongside it; preferences
stay in their existing keys. There is no redo feature. Won boards are also saved.

Each document also keeps its save in sessionStorage and prefers that copy on
reload, so another tab's periodic localStorage save cannot replace its board
during an update. A new window/standalone launch uses the persistent local copy.
A failed decode, migration or replay restoration preserves raw data under
`spider-club-game-v1-recovery` and shows a recovery message. If backup/storage
fails, saving and update activation are blocked. Asset cleanup never touches
localStorage/sessionStorage or preferences.

Workers persist client ID → running build leases in a separate metadata cache.
Activation/cleanup enumerates live window clients, retaining all pinned builds
and the two most recently installed unused generations. Unknown clients block
cleanup. Expired leases are removed. Interrupted staging generations without a
ready marker are removed after 24 hours during cleanup; a concurrently installing
generation is protected. Old clients can temporarily increase storage usage,
which is required to avoid deleting their resources. Cleanup runs at activation
and after application registration, not during card movement on the main thread.

## Migration from deployed installations

The `/sw.js` URL and registration scope are unchanged. The existing worker can
continue using its complete cache until a safe update. New code does not
unregister it or clear saves. It announces its build to the new waiting worker.
Legacy tabs do not understand this handshake and have an unconditional reload
listener: explicit activation is refused while any such unidentified client is
open. The UI asks the user to close older tabs. Once only upgraded clients remain,
activation proceeds normally; the browser can also activate naturally once all
clients close. On the first migration only, navigation remains subject to the old
worker's network-first behavior until the new worker activates. This cannot be
retroactively changed inside already installed code.

## Cloudflare deployment

`_headers` prevents browser/CDN caching of `/sw.js`, revalidates version metadata,
manifest and root HTML, and gives immutable assets a one-year lifetime. No Worker
fetch handler, database, paid service, or new runtime dependency is introduced.
CI keeps the existing `versions upload` → `versions deploy <id>@100%` rollout.
A single deployment contains the worker, immutable assets and root HTML together;
installation integrity checks fail safely if a deployment changes during download.
Old server asset folders need not be retained because complete client caches hold
their graphs. This trades about 320 KiB per retained build for version isolation.

## Automated verification

Run:

```sh
npm test
npm run check
npm run build
npm run test:pwa:worker
npm install --ignore-scripts --package-lock=false
npx playwright install --with-deps chromium
npm run test:pwa
```

`PWA_CHROMIUM=/path/to/chromium npm run test:pwa` supports an existing browser.
No runtime package was added. CI has a dedicated Chromium production-lifecycle
job, and deployment depends on both that job and the standard checks. It does
not invoke the removed iOS animation pipeline.

| Acceptance scenarios | Automated coverage |
| --- | --- |
| 1–4: first install, cached cold start, offline and slow network | Production browser suite; cached navigation performs zero fetches in worker tests |
| 5–7: new/unfinished games, WASM, ranked data offline | Production browser suite, replay/core tests |
| 8: new deployment | Four distinct production builds, old server assets removed between deployments |
| 9–11: foreground, online, periodic checks | Scheduler tests with a controlled clock and lifecycle events |
| 12–14: background download, About badge, manual apply | Production browser and activation tests; no reload from external controller changes |
| 15: automatic safe boundaries | Production reopen and intentional-new-game tests; shared activation/animation gate tests (win hook uses the same gate) |
| 16: save preservation | Browser replay equality, elapsed envelope migration and full hidden-state/undo round trip |
| 17–18: interrupted downloads, bad bytes, failed installation | Worker failure injection and production HTTP failure tests |
| 19–20: multiple clients and cleanup | Real two-tab browser tests plus bounded/pinned cache tests |
| 21–22: mixed resources and reload loops | Immutable URL/integrity tests, missing-old-resource refusal, exact reload count, one-shot action and failed-target tests |
| 23: legacy migration | Browser fixture reproducing the deployed unconditional activation/cache deletion/reload policies |
| 24: accurate version | Distinct CI-style build versions checked before/after update and in About |

Browser tests use built output and real service workers/Cache Storage over a local
HTTP origin, with reduced motion. The local server emulates Cloudflare's canonical
HTML redirect; it does not emulate a real Cloudflare edge or physical iOS.

## Physical-device and edge verification still required

1. Install on iOS Safari and Android Chrome. Open once online and allow precaching.
   Force-close, enable airplane mode, reopen, deal, undo, and resume a saved game.
2. Leave a played board open, deploy a newer build, foreground/reconnect and use
   About → Check for updates. Confirm the board and motion stay responsive while
   the information icon badge appears in portrait/landscape.
3. Open About, close it, keep playing, then use About → Update now during/after a card movement. Check
   board, moves, score, time and undo after reload. Repeat using New Game/difficulty.
4. Open two tabs and a standalone instance; update one. Others must keep playing.
   During first migration, leave a legacy tab open and verify activation is deferred
   until it closes. Test cold launch with a previously downloaded waiting update.
5. Background/lock the phone during download, interrupt connectivity, then return.
   The working build must remain usable, with update checks resuming on foreground.
6. After merge/deployment, inspect edge headers (`curl -I` on `/sw.js`, `/version.json`,
   `/` and a current `/builds/<id>/app.js`) and verify manual update detection from
   an older installation. No deployment is performed by this PR.

Mobile operating systems can suspend workers and evict site storage. Offline
support starts after installation succeeds; it cannot guarantee availability after
OS/user storage deletion, or continuous background work on iOS. Real device frame
pacing, OS launch images, BFCache behavior and edge cache settings require the
manual checks above. There is no claim that desktop reduced-motion tests certify
iOS animation smoothness. Recovery keeps one raw failed-save backup per storage
area; export it before experimenting with unsupported future schemas.

## Download preference device checks

Disable automatic downloads and verify automatic application is off and locked.
Deploy a new build: About must show Download update and the badge, while build
asset requests stay absent even after reopening. Click Download update, observe
resource count/percentage progress, interrupt connectivity, then retry. Update now
must appear only after a verified complete download. Apply it and verify the board,
undo and elapsed time. Turning downloads back on must leave automatic application
off. An already-downloaded version and the initial offline installation are not
cancelled by this preference.

## Optional iOS Web Clip installation

App information shows iOS/iPadOS users the recommended Safari Add to Home
Screen steps and an optional profile download. The build generates
`/spider-club.mobileconfig` for the production URL
`https://spider.hieuintech.com/`, with a separate “Spider Club Clip” label.
The unsigned profile contains only one removable Web Clip. Its two UUIDs and
identifiers stay stable for replacement. Signing is optional and must be
performed separately with an appropriate signing identity; no private keys are
stored in this repository.

The root download has Apple's profile MIME type and attachment headers. It is
excluded from the immutable runtime/precache, and the service worker lets the
browser fetch it directly instead of substituting the offline HTML shell.
Offline gameplay still needs an initial online launch and completed PWA cache.

Before release, verify on real iPhone/iPad:
- Safari and installed-app instructions, plus the desktop user agent on iPad.
- Download after the service worker controls the page; approve and install in Settings.
- Both icons coexist, standalone launch, save/restore, first online launch then airplane mode.
- Updates in each installation; do not assume storage/settings transfer between them.
- Remove the clip/profile and verify the original PWA's saved game remains intact.
- Android/desktop show no profile installation section.

Profile installation and lifecycle cannot be validated by desktop Chromium.
