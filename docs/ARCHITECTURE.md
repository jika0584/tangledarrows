# Tangled Arrows: architecture

Current as of 29 Nov 2026. When this file and the code disagree, the code wins;
fix this file in the same change.

## At a glance

| | |
|---|---|
| App | Expo SDK 57, React Native 0.86, TypeScript, Expo Router |
| Rendering | React Native Skia (arrows, grid, picture intro), Reanimated (camera, slides) |
| State | Zustand stores persisted to AsyncStorage |
| Levels | Supabase `levels` table, cached on the phone in SQLite (expo-sqlite) |
| Scores | Supabase `level_high_scores` |
| Authoring | PX: a Windows CLI and Electron studio in `tools/px` and `tools/px-ui` |
| Shipping | EAS Build (APK / AAB) and EAS Update (OTA), Expo account `jika0584` |

Package `com.amazeescape.app`, Expo slug `amaze-escape`, EAS project
`c9fbc851-f5aa-429d-8de9-f522033c2485`.

## Screens

| Route | File | What it does |
|---|---|---|
| `/` | `app/index.tsx` | Menu: Continue, Choose level, settings, catalog refresh (dev) |
| `/game` | `app/game.tsx` | Loads the current board, then plays it |
| `/stages` | `app/stages.tsx` | Stage picker: campaign grid, NEW ribbons, Endless, preview |

`app/game.tsx` holds two components. `GameScreen` decides which level to load
and shows `LevelLoadScreen` until the board has a layout. `Board` plays one
level: HUD, canvas, ruler, hint, rotate, win and loss overlays, scoring.

## Level model

`src/levels/types.ts` is the source of truth. A level is a grid matrix plus a
list of arrow polylines.

| Cell value | Meaning |
|---|---|
| `0` floor | Arrows rest here; the picture is drawn from these cells |
| `1` outside | Outside the silhouette; arrows pass through on their way out |
| `2` blocker | Stops a slide like another arrow |

An arrow's `cells` run tail to head; the last cell is the tappable head and its
`direction` is the way out.

### Level ids and catalog keys

`src/levels/catalogKeys.ts` maps ids to the integer `level_number` used in
Supabase and SQLite.

| Tier | Id | Key | Source |
|---|---|---|---|
| Campaign | `1` … `9999` | 1 … 9999 | Authored in PX, uploaded to Supabase |
| Endless | `S1`, `S2`, … | -1, -2, … | PX upload if one exists, else generated on the phone |
| Demo ending | `demo-ending` | none | Dev-only board for the win overlay |

## Movement and rules

- Tapping a head casts one ray from it (`src/game/engine/Collision.ts`). Clear
  to the edge: the arrow escapes. Otherwise it recoils and stays red.
- Arrows move like a snake: the body follows the head, so only the head ray
  matters.
- Hearts are off by default. With hearts on, a blocked tap costs one of three.
- Removing an arrow only frees space, so greedy solving is complete;
  `WinCondition.isSolvable` relies on that.
- `escapableArrowIds` lists arrows that can leave now. It drives the hint
  button and encouragement messages.

## Loading a level

```
GameScreen
  └─ LevelRepository.getNextLevel()        src/sync/LevelRepository.ts (wiring)
       └─ levelResolver.getNextLevel()     src/sync/levelResolver.ts (decisions, tested)
            ├─ campaign board
            │    cache → download batch → cache
            │    → local board for a hole inside the known catalog
            │    → offline: error with Retry and "Play Endless instead"
            │    → not in the cloud: the campaign is finished, go to Endless
            └─ endless board
                 cache → PX upload (ensureEndlessBatch) → generate on phone → cache
```

- Downloads time out after 10 s and count as offline.
- Storage and generator errors return an error, so the load screen offers Retry.
- Being offline never marks the campaign finished.
- Endless boards already on the phone are never replaced by a later PX upload,
  so a run in progress keeps its layout.
- After a board loads, the next one is prefetched: the next campaign batch, or
  the next endless board (download, else generate).
- `onLevelCompleted` purges finished campaign rows (keeping two behind) and
  finished endless rows (keeping two behind).
- `src/sync/__tests__/levelResolver.test.ts` covers these rules with fakes.

### Cache and sync

- Batches are 25 rows; a refill starts when fewer than 8 cached campaign boards
  remain ahead (`BatchDownloader`).
- `highestCachedLevel()` counts campaign rows only.
- On launch, `useSilentLevelSync` refreshes the player's window and one batch
  beyond it. The stage picker reads the whole catalog.
- A replaced cloud payload for a board already cleared marks it NEW in the picker.
- If the catalog grows while the player is in Endless, `campaignCatchUp` sends
  them back to the new campaign boards after the current endless board.

## Playing a board

### Camera (`src/components/GameCanvas.tsx`, `src/game/rendering/Camera.ts`)

- Zoom 1 fits the board with 24 px padding, but cells never drop below 8 px,
  so large boards overflow the screen at zoom 1.
- Pinch zooms in up to 9×, and out to the smaller of 0.22× and half the
  whole-picture zoom, so the full picture always fits. Pan keeps at least 10%
  of the board on screen.
- Pan and pinch-focal offsets are separate shared values summed at render time,
  so both gestures can run together.
- There is no double-tap zoom: it delayed every tap.

### Level intro

At the start of a level (and after Restart, but not when resuming a run) the
board's picture shows first: black floor cells on a white card. Over 3 seconds
it fades out, the arrows and grid fade in, and the camera eases from the
whole-picture zoom to zoom 1. Any touch skips it.

The picture is drawn from the grid matrix, so it works for every board,
including endless boards generated on the phone. The original image files stay
in PX and are not uploaded.

### Taps (`src/game/engine/HitTest.ts`)

A tap picks the nearest escapable head within a padded zone, then a blocked
head, then a body. Head padding, tail padding and tap-zone size have dev-only
tuners in settings.

### Helpers on the board

- **Ruler**: guide lines along every arrow; a blocked arrow's lane turns red.
- **Hint**: lights one arrow that can leave now in amber and brings it into
  view, zooming in until cells are about 26 px. It stays lit until that arrow
  leaves. Each hint costs 100 points.
- **Rotate**: turns the board a quarter turn in JS (`RotatedStage`).

### Sound (`src/game/sound.ts`)

Short synthesised effects in `assets/sounds`, rebuilt with `npm run gen:sounds`:
a plucked note per escape that climbs a pentatonic scale as a combo grows, a
low knock for a blocked tap, a two-note ping for a hint and an arpeggio for a
win. They respect the silent switch, mix with the player's music, and can be
turned off in settings. Added in 1.1.0, so older builds cannot get them by OTA.

### Score (`src/game/scoring/levelScore.ts`)

| Line | Points |
|---|---|
| Time bonus | 30,000 under 3 min, falling to 5,000 |
| Combos | 100 for a double, rising, then +80 per extra arrow |
| Hearts (hearts on) | 500 per heart left, +220 for a perfect clear |
| Misclicks (hearts off) | -50 each |
| Hints | -100 each |

Scores are posted to `level_high_scores` with the device id as the name.
`tools/px/high_scores_hardening.sql` limits what can be posted; anyone with the
public anon key can still post a plausible fake score.

### Progress and resume

- `progressStore`: campaign cursor, cleared count, endless index, NEW boards.
- `runCache`: the board in progress (arrows left, lives, time, moves), so
  quitting resumes the same board.
- `settingsStore`: hearts, dark mode, progress tints, landscape, dev tuners.

## Generators

- `src/procedural/SLevelGenerator.ts` builds endless boards by reverse
  construction, so every board is solvable. Its rules are in
  `.cursor/rules/slevel-generator-baseline.mdc`: no arrow under 5 cells, at
  most 2 arrows free on the first tap, about 93–96% fill. A full board is
  impossible because the first arrow needs a lane out.
- One endless board takes 2–6 s on a PC and runs on the JS thread; the load
  screen shows "Building puzzle…" meanwhile.
- `src/procedural/CuratedGenerator.ts` builds campaign boards in PX (sizes 39,
  52, 64, 76, 91; 150 for single levels) and fills catalog holes on the phone.
- `src/procedural/shapeFromImage.ts` turns a monochrome image (dark mark on
  white) into a board silhouette.

## PX (authoring)

- `npm run px` / `px.cmd`: CLI. `npm run px:ui` / `px-ui.cmd`: Electron studio
  to generate, play, edit arrows and upload.
- Local catalog: `tools/px/data/` (SQLite and shape images), gitignored.
- Shape folder: `Backgrounds/` in the project root, gitignored.
- Uploads go to the same `levels` table: campaign as positive keys, endless as
  negative keys. Upload needs `SUPABASE_SERVICE_ROLE_KEY` in `.env`.

## Shipping

| Profile | Output | Channel | Used for |
|---|---|---|---|
| `development` | APK with dev client | `development` | `npm run android` |
| `preview` | APK | `preview` | Testers; `npm run build:apk` |
| `production` | AAB | `production` | Play Store, internal track |

- `runtimeVersion` follows the app `version` in `app.json`. A JS-only change
  can go out as an OTA (`npm run update:preview` / `update:prod`) to builds
  with the same version. Any native change (a new native package, a config
  plugin, permissions) needs a version bump and a new build.
- The app asks before applying an OTA (`useLaunchUpdate`); it never updates
  silently.
- Publish OTAs from a committed, clean tree.
- The Android keystore lives in the Expo account, not in the repo.

## Setting up another machine

1. `npm install`
2. Copy `.env` from `.env.example`. The app runs without it (the Supabase URL
   and anon key are also in `app.json`). PX upload needs
   `SUPABASE_SERVICE_ROLE_KEY`; copy it by hand and never commit it.
3. Copy `tools/px/data/` and `Backgrounds/` if the PX catalog and shapes should
   come along.
4. `npx eas login` as `jika0584`.
5. Check with `npm run typecheck` and `npm run test:levels` (about 10 minutes,
   mostly the SLevelGenerator suite).

## Supabase

Schema: `tools/px/schema.sql`, then `tools/px/high_scores_hardening.sql`. The
app only reads `levels` and inserts into `level_high_scores`; row-level security
allows nothing else with the anon key.

## Not built yet

- A Play Store release beyond the internal track (listing, privacy policy, data
  safety form).
- Server-side checks on posted scores.
