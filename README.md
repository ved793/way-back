# WAY BACK

A free, accountless daily history timeline game. Each day gives you five cited
real events. Drag one onto the timeline; the board fills in around it and shows
how many years you were off. Five rounds a day, one score: total years off,
lower is better. Come back tomorrow for a new board.

There is no backend, no database, no account, no cookie, no analytics and no
third-party script. Your display name and your scores live in this browser's
`localStorage` and nothing is ever sent anywhere. Every event links to the
Wikipedia page that supports it.

## Requirements

- Node.js 22 or newer (the Pages workflow and Capacitor CLI use Node 22)
- npm 10 or newer

## Setup from a fresh clone

```sh
git clone https://github.com/ved793/way-back.git
cd way-back
npm ci
npm run dev
```

`npm run dev` prints a local URL (usually <http://localhost:5173/>). The dev
server is bound to your machine's network so you can open the same URL on your
phone when it is on the same Wi-Fi.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with hot reload. |
| `npm test` | The full test suite (data schema, dates, RNG, boards, scoring, storage, game flow, UI, privacy). |
| `npm run test:watch` | The same suite in watch mode. |
| `npm run typecheck` | TypeScript in strict mode, no emit. |
| `npm run build` | Dataset gate → `tsc --noEmit` → Vite build into `dist/`. Fails on any event without a real citation. |
| `npm run preview` | Serve the built `dist/` locally. |
| `npm run check:browser` | Optional: drive the built game in headless Chrome for a full five-round play-through and the privacy checks. Needs `dist/` (`npm run build` first) and Chrome at `/usr/bin/google-chrome` or `$CHROME_PATH`. |
| `npm run check:citations` | Optional: ask the Wikipedia API whether every shipped citation page exists. Needs network. |
| `npm run ios:sync` | `npm run build`, then copy `dist/` into the Xcode project (`npx cap sync ios`). Run after any web change. |
| `npm run ios:open` | Open `ios/App/App.xcworkspace` in Xcode. Needs macOS and Xcode. |

## How the game works

- **The board is seeded by the UTC date.** Everyone playing on the same day
  sees the same five events. `?date=YYYY-MM-DD` replays any day this build can
  produce; a bad, future or too-early date falls back to today with a notice.
- **Two anchors start the timeline.** Round 1 is scored from the earlier anchor,
  so anchors are always drawn from the last thousand years — an event anyone can
  place — and the pair is never more than a readable span apart.
- **Scoring is years off.** Your guess is placed relative to the anchor; the
  miss is the distance in years between your guess and the real year. The five
  misses add up to the day's score. Lower is better. Perfect days grade as a
  Seer; 5,000+ years off is Lost in Time.
- **Streaks and best scores are local.** Finish a board to record the day. The
  streak continues if you played yesterday, and resets after a missed day.
- **Controls.** Drag the card onto the timeline, tap a spot on the timeline, or
  use the timeline with the arrow keys (left/right coarse, up/down fine) and
  Enter to place, Escape to cancel.

## Adding an event

Add an object to `src/data/events.json`:

```json
{
  "id": "michelangelo",
  "year": 1564,
  "label": "Michelangelo dies in Rome",
  "note": "The sculptor of David and the Sistine ceiling dies in his eighty-eighth year.",
  "source": "https://en.wikipedia.org/wiki/Michelangelo"
}
```

- `year` is an integer: `1969` is CE, `-2560` is 2560 BCE, `-66000000` is
  66 million years ago.
- `id` is lowercase kebab-case and unique; `label` is one line (140 characters
  max); `note` is optional.
- `source` is required and must be an `https://en.wikipedia.org/wiki/...` URL.

The build and the test suite reject: an event with no citation or a
non-Wikipedia citation, a duplicate id, **two events in the same year** (a tie
cannot be placed exactly), two identical labels, a trap that points at a missing
event, and any date in the next three years with no readable board. When you
change the dataset, run:

```sh
npm test
npm run build
npm run check:citations   # optional, needs network
```

## Deploying the web version (GitHub Pages)

`.github/workflows/pages.yml` builds the site and publishes `dist/` on every
push to `main`. It uses `actions/upload-pages-artifact` and
`actions/deploy-pages`, and `vite.config.ts` sets `base: './'`, so the same
build works under `https://<owner>.github.io/<repo>/` with no repository name
baked in.

One-time setup, by the repository owner:

1. GitHub → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main` (or run **Actions → Deploy to GitHub Pages → Run workflow**).

The site is then at `https://<owner>.github.io/<repo>/`.

## The App Store app (Capacitor iOS)

`ios/` holds a real Xcode project that wraps this same build with Capacitor.
The built site is copied into the app (`ios/App/App/public`), so the game plays
fully offline and makes no network requests; the only thing that can leave the
app is a citation link the player taps. There are no third-party SDKs, no
analytics and no account. The display name and scores stay in the web view's
`localStorage` on the device.

- App name **WAY BACK**, bundle id `ca.fatelabs.wayback`.
- `ios/App/App/PrivacyInfo.xcprivacy` declares no collected data, no tracking
  and no accessed-API reasons, and must be in the copy bundle resources (it is).
- Icon and launch screen are generated from the paper theme in
  `Assets.xcassets`; `index.html` uses `viewport-fit=cover` and the layout pads
  itself with `env(safe-area-inset-*)` for the notch and Dynamic Island.

To build and run it on a phone:

```sh
npm ci
npm run ios:sync          # build the web app and copy it into ios/
npm run ios:open          # opens ios/App/App.xcworkspace in Xcode
```

In Xcode pick the **App** scheme, your team as the signing team (a free Apple
ID works for your own phone), choose your iPhone as the destination and Run.
The first launch on a device needs the phone to trust the developer certificate
(Settings → General → VPN & Device Management).

To ship to the App Store: in Xcode choose **Product → Archive**, then
**Distribute App → App Store Connect**. That needs the paid Apple Developer
Program and an App Store Connect record for `ca.fatelabs.wayback`. The project
uses Swift Package Manager, so the Capacitor package resolves on first open
(needs network once); after that the app itself never goes online.

## Privacy

The whole promise is enforced in code and tested in `tests/privacy.test.ts`:
the app loads only its own assets, writes a single `localStorage` key
(`way-back/state/v1`), sets no cookies, touches no `sessionStorage` or
`IndexedDB`, imports no third-party code, and makes no network request after the
page loads. The one thing that can leave the page is a citation link, and only
when you click it. There is no backend and there is no database.

## License

Released under the MIT License. Historical facts are cited to Wikipedia, which
is published under CC BY-SA 4.0.
