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

- Node.js 20.19 or newer (Node 22 is what CI uses)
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
