---
name: prism-video
description: Use when making or changing an ng-prism product film - a release clip or the tour on the docs start page - with HyperFrames (HTML + GSAP rendered to MP4 on this machine), or when such a film needs ng-prism's title, end card, captions, code or terminal cards, interstitials, hero scenes in 3D (three.js) and their sketches, camera pans, music, sound, narration, voice-over, sonic logo, or its YouTube version, thumbnail and subtitles.
---

# Product films with HyperFrames

A film is a [HyperFrames](https://github.com/heygen-com/hyperframes) project that this skill generates and renders on
this machine: one composition per scene, HTML and GSAP, and three.js for the hero scenes. The picture is the **real
styleguide**: its DOM and used CSS, lifted from a build, animated with a camera and a cursor, sharp at any zoom and
pixel for pixel the product. Each film is described in one file, `.videos/reference/<film>/film.mjs`; the scripts measure,
voice, build, render and deliver it. The films are public and meant to catch people: fancy is welcome, kitsch is not.

There are two kinds of film, a **release clip** for every minor and the **tour** on the docs start page. They look and
sound the same, open on the same title and close on the same end card. Only this differs:

|                       | Release clip                                                           | Tour                                                                  |
| --------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `<film>`              | the minor, e.g. `22.8`                                                 | `tour`                                                                |
| `line` (title)        | the minor, `'22.8'` (set in mono)                                      | the slogan `'Your components, in **full spectrum.**'` (Inter)         |
| Beats                 | the release's features, in the order of its release notes              | what ng-prism does, from annotating a component to its API page       |
| `command` (end)       | `ng update @ng-prism/core`                                             | `ng add @ng-prism/core`                                               |
| End card's voice line | "Update now."                                                          | "One command, and you're set."                                        |
| Title's voice line    | "What's new in twenty-two point eight." (`sub: "What's new in 22.8."`) | the slogan                                                            |
| Delivered             | web version attached to the GitHub release (< 10 MB), YouTube version  | YouTube version; the docs copy `docs/assets/video/tour.mp4` (< 12 MB) |
| Sources in            | `.videos/reference/<version>/`                                         | `.videos/reference/tour/`                                             |

`.videos/` at the repo root is gitignored and belongs to the maintainer:

- `.videos/reference/<film>/`: what rebuilds a film. `film.mjs`, the lift configs, `music/`, `credits.json`, a still
  per scene.
- `.videos/work/<film>/`: throwaway. Lift output (the shots too), `coords.json`, the voice as WAV, the generated
  `project/`, the hero sketches (`sketch/`), the 60 fps master, the contact sheet.
- `.videos/ng-prism-<film>.mp4`: the finished film, next to `-youtube.mp4`, `-youtube-thumbnail.png` and `.en.srt`.
- `.videos/narration-cache/`: every voice line ever generated. `.videos/originals-no-voice/` holds the old Motion
  masters and is no longer written.

## Every film has this shape

| Scene                | Kind                                                                            | Length                | Per film                                        |
| -------------------- | ------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------- |
| title                | `title`                                                                         | 5.6 s                 | `line` (table above) and the title's voice line |
| one beat per feature | `app`, `code`, `tourCode`, or a hero scene: `scan`, `library`, `lens`, `states` | 6–11 s, a hero 8–13 s | everything                                      |
| 1–2 interstitials    | `slash`, `split`, `kinetic`                                                     | 1.5–3 s + pans        | text and objects; no voice line                 |
| end                  | `end`                                                                           | 5.5 s                 | `command` and its voice line (table above)      |
| music, sound effects | `film.music`, automatic                                                         | the film              | the track and where it comes in                 |

`dur` counts the camera pans a scene has at its ends (1.05 s each, see _Transitions_); what it holds of its own is `dur` less
its pans. Never change the title, the end card or the sonic logo unasked; a film only sets their text.

## House style (the maintainer's decisions)

- **Palette and type:** ground `#080d19`, the brand gradient cyan `#00cfea` → `#078bfa` → `#244bff` → violet `#a20cf0`,
  text `#f1f5f9`; Inter for words, JetBrains Mono for code (both local: `assets/fonts/`, OFL). 1920×1080; the master
  has 60 fps, the web version 30.
- **Title and end card:** the logo's three shards (the mark's own pieces) fly in flat out of the depth, one after
  another, and land exactly on the mark while it turns to face the camera; its form and colours are the logo's all the
  time, nothing is lit, extruded or reshaped on landing (the end card's shards are quicker, and it does not turn). Then
  the name, the letters one after another out of a soft blur; one shine runs in a single sweep from the mark's left edge
  to the end of the name; then the title's line under a hairline of the spectrum, or the end card's command. Nothing
  moves on once it has landed, but the title's closing flight into the mark, from which the first scene is cut in.
  Stills: `reference/`.
- **Ground:** one layer under the whole film (`compositions/ground.html`): five clouds of light in the brand's colours at
  different depths, drifting slowly and moving against each other with every camera: the pans between scenes, an app
  beat's and a code card's `cam` keys, a hero scene's own camera. No scene paints a ground of its own (`ground` is a
  reserved scene id).
- **The window:** the lifted styleguide at 1440×900, placed at (240, 90), radius 12 px, soft shadow and hairline.
- **Captions:** one line, at most ~45 characters not counting the `**` markers, a full stop, one `**…**` part in the
  brand gradient that closes the line, full stop included. Lower third on a scrim, word by word with a blur, in at
  0.3 s. One developer showing another: no superlatives, no emojis.
- **Pace:** window, card and caption come in during the first 0.5 s after the scene stands; the cursor shows from ~1.0
  s; typing and clicks start at ~1.4 s or later, so the caption is read first. Every effect holds 1.2 s or longer. One
  camera push in per beat, zoom 1.25–2.3; easing back out to show a result is fine. At most one highlight per beat. When
  the camera frames the bottom panel, put the window's bottom edge at stage y ≈ 756.
- **Framing:** a camera key `{ cx, cy, z }` shows the stage from `cx ± 960/z` and `cy ± 540/z`. Keep that inside the
  window (x 240–1680, y 90–990), or the ground shows at the edge; and keep the window's controls out of the caption's
  band, the bottom 200 px of the frame.
- **Transitions:** the scenes hang side by side in one room, and the camera pans from one to the next: 1.05 s
  (`power3.inOut`), the leaving scene slides off to the left and the next one in from the right, both pulled back and
  turned a little on the way, deepest halfway; one whoosh. The two overlap for that long. A scene's own time starts when
  it stands, after its pan in: **every time in `film.mjs` (caption, `cam` keys, cursor, clicks, typing, sounds, a voice
  line's `at`) is seconds after arrival**, and the scene has `dur` less its pans for them. Caption and scrim fade 0.2 s
  before a pan out, or before the end of the scene without one. `from` says how a scene is entered: `'pan'`; `'cut'`;
  `'handover'` (a hero scene has landed in the window and an app beat on the same state takes over in the same picture,
  no pan). Without `from`, the first scene has no way in, the scene after the title is cut in (the title flies into the
  mark), a `scan: true` beat is cut in, every other scene is panned to. An `app` beat's `scan: true` builds the
  styleguide from the top under a line of the spectrum; behind a code card the window is simply there.
- **Clicks:** the cursor presses in (0.78), a ring in cyan and violet widens at the point, and the lifted before state
  cross-fades into the after state 0.04 s later. The cursor lives in camera space, counter-scaled so it keeps its size.
- **Code cards** (new `@Showcase` API): the card on the left over a veil, the window behind it fading into the state the
  typed line makes, so cause and effect are both in the picture (22.7's compose and a11y beats). No veil where the window
  behind is light. A code beat may open already pushed in on the window (22.7's opens at zoom 1.5) and push once more. The file name on top, a contiguous slice of the file's lines **verbatim**, one line typed at 34 cps
  with a glowing caret, the rest already there. Dropping the indentation all lines share is fine and is said to the
  maintainer; a line too long for the card runs out under a fade on the right, never wrapped or shortened. video-lib's showcases are
  written to fit a card; a `code` or `tourCode` card holds ~71 columns, the `scan` card 106 columns and 27 lines (Button's
  Showcase and class, 27 lines of up to 98 columns, fit only that one). The tour's opening card (`tourCode`, a 3D card in the middle typing a whole block) is the
  tour's alone.
- **Terminal cards** (a feature without UI: rescans, builder output, warnings, migrations): the code card's card and
  veil with a terminal in it; the command typed at 34 cps, the builder's real output **verbatim** at the pace it really
  comes, the window behind cross-fading when the output says the work is done. No pattern yet: the first film that
  needs one adds it to `scripts/lib/beats.mjs`, built from `code`. A feature with nothing to show gets no beat.
- **Interstitials:** 1–2 per film, 1.5–3 s of their own (plus their pans), between two beats whose content they bridge,
  without a voice line. The line slams in once the card stands (words with scale and blur, the short jolt, the line);
  in and out go with the camera. Claude proposes them and their place with the beats; the maintainer approves them with
  the voice lines. A `kinetic` line holds about 20 characters on one line. New patterns in the same
  brand look are welcome (`scripts/lib/interstitials.mjs`).
- **Hero scenes** (three.js: `scan`, `library`, `lens`, `states`): a picture of its own for a feature that earns one.
  At most two per release clip (the tour, the overview of the product, has more); each shows something the viewer
  would otherwise have to be told; the material is real, shots of the styleguide from the build at twice the size;
  restraint before the number of effects; smooth in the Studio preview. It draws on the film's ground and may tilt the
  styleguide, which HyperFrames' own 3D rule forbids for product UI (`references/types/3d.md`: "Product UI is never
  tilted into 3D"): the maintainer approved that for the heroes, app beats stay flat. `scan` and `library` end in
  the styleguide's window, a `lens` starts and ends in it, each exactly on it, so an app beat on that state beside them
  takes `from: 'handover'`. Check the patterns that exist before inventing one (step 7).
- **A phone** (`device: 'phone'` on an `app` beat): the windows sit in a phone frame in the middle of the stage (body
  418×920, the page 390×844 under a 48 px status bar with time, island and battery as in 22.7), a touch disc takes the
  cursor's place; camera keys, clicks, highlights and pans stay in stage px. Lift the phone as a build of its own (see
  _When something goes wrong_, the phone-sized lift). The caption and its scrim cover the page's lowest ~56 px: lift the phone with
  `cam` keys if that reads badly. A phone has no `scan`, and a hero lands on the desktop window, so it cannot hand over
  to a phone beat.
- **Sound:** CC0 music under the voice (step 10), ducked while it speaks; sound effects from HyperFrames' library
  (clicks, keys, whooshes, bass impacts) come with the beats.
- **Narration:** it opens with the sonic logo, `templates/sonic-logo.flac` (the ElevenLabs voice Lily whispering "N G
  prism" in a hall), 1.2 s into the title (0.15 s after the name's first letter starts), added automatically. Everything
  after it is the ElevenLabs voice Chris, an
  advertising read: the title's line, one line per beat, and on the end card the line that goes with its command
  ("Update now." for a release, "One command, and you're set." for the tour); the end card never speaks the logo. No
  thanks for watching: the last word is the one thing to do.
- **Never:** twinkling stars, ray bursts, glass spectacles (a glass prism with transmission and bloom in three.js
  stuttered and was too much in 2026-11), camera shake apart from the interstitials' jolt, the macOS system voices. Effects without a link to the
  brand or the product, and effects that push the feature out of the picture, are kitsch too.

## HyperFrames, privately

- Run HyperFrames **only** through `node .agents/skills/prism-video/scripts/hf.mjs <command>`: it switches telemetry,
  update checks and auto and optional installs off, keeps the keys of outside services (HeyGen, Gemini, ElevenLabs, …)
  out of its environment and refuses everything that uploads, signs in or reads credentials. Never run
  `hyperframes usage` (it reads Claude Code's credentials), `publish`, `cloud`, `lambda`, `auth`, `audio` (its best
  quality uploads the sound to HeyGen), nor `snapshot --describe` (it sends frames to Gemini). No HeyGen account is
  needed.
- HyperFrames is a root devDependency, pinned exactly like Playwright, and so is three.js (0.187.0; only a film with a
  hero scene brings it into its project). Chrome for HyperFrames comes once:
  `node .agents/skills/prism-video/scripts/hf.mjs browser ensure`. `hf.mjs doctor` reports `ok: false` without Docker,
  whisper, Kokoro and MusicGen, which no film needs; Node, FFmpeg, FFprobe and Chrome must be ok.
- What HyperFrames itself knows (timeline rules, `data-*` attributes, lint and check codes, audio, captions) is in the
  package: `node_modules/hyperframes/dist/skills/hyperframes/SKILL.md` and its `references/`, `hyperframes-cli/` and
  `media-use/`. Read them before writing a new pattern; don't install HyperFrames' own skills or plugin.

## Making a film

`scripts/` and `templates/` are in this skill's folder; `.videos/` and `test-workspace/` are at the repo root. Run
everything from the repo root (`S=.agents/skills/prism-video/scripts`). For a change to the tour, read _Changing the
tour_ first.

1. **The source must exist.** A beat for new `@Showcase` API quotes a real showcase. If no showcase uses the option yet,
   add one to video-lib (that is a repo change: ask before committing it).
2. **Build:** `npm run build:all`, then in `test-workspace` `CI=1 npx ng run test-lib:prism-build` (most beats) and
   `CI=1 npx ng run video-lib:prism-build` (code cards whose lines need video-lib's short showcases). Not
   `npm run test:workspace:update`: it kills whatever holds `:4400`. `:4400` and `:4401` are the maintainer's: check
   with `lsof` and leave them alone.
3. **Serve** each build statically: `python3 -m http.server 4430 --bind 127.0.0.1` in
   `test-workspace/dist/test-lib-prism`, port 4431 in `test-workspace/dist/video-lib-prism`.
4. **Lift** each state the film shows: a config like `templates/lift-config.example.json` per build in
   `.videos/reference/<film>/`, named `lift-test-lib.json` and `lift-video-lib.json` (`cssName` `ui-test.css` and
   `ui-video.css`), then
   `node $S/lift.mjs <config> .videos/work/<film>/lift/<build>`, where `<build>` is the key the film gives it in
   `builds` (`test`, `video`). A click needs a before and an after state; marks put `data-v` hooks on what the camera
   and cursor aim at. For a code card, lift the state with what the typed line makes and mark the new part (`as`):
   the styleguide always shows the component, so the card's before state is that same state with the part hidden
   (`hide`, step 6).
   After a click, blur the focus (`eval` step); a menu needs both clicks; a transition a longer `wait`.
   **The material of a hero scene** is lifted by a config of its own, like `templates/lift-hero.example.json`, into the
   same out dir: `"scale": 2` shoots at twice the size (a DOM lift at that scale gives `real-*.png` that `verify-lift.mjs`
   cannot set beside its render), each `{ "shot": "<name>", "clip"?: "<selector>" }` step writes `shot-<name>.png`
   (the element, else the viewport) without lifting DOM, and a `cssName` of its own keeps the config's empty CSS from overwriting the build's. The film
   calls a shot `'<build>/<name>'`. A hero's header (`scripts/lib/hero/<kind>.mjs`) says which shots it needs: a `scan`
   or `library` window is the viewport at 1440×900; a `lens` takes its base and each simulation as one page with and
   without the simulation; `states` one shot per cell, `<prefix>-<r><c>`; a `library`'s dive tile a `clip` of the region its
   `crop` names, the other tiles one of their showcase's picture.
5. **Check the lift:** `node $S/verify-lift.mjs .videos/work/<film>/lift/<build> <css> <state…>` and read every
   `cmp-*.png` (real left, lift right). Fix the lift until they match.
6. **Describe the film** in `.videos/reference/<film>/film.mjs`, starting from `templates/film.example.mjs` (the tour,
   worked through). It exports `{ kind: 'release' | 'tour', line, command, builds, marks, music, scenes(ctx) }`:
    - `builds`: `{ video: { scope: 'ngv', css: 'ui-video.css' }, test: { scope: 'ngp', css: 'ui-test.css' } }`, only
      the ones the film uses; the scope keeps the two builds' styles apart.
    - `music`: `{ file, from }` (step 10), or `null` for none.
    - `marks`: `{ 'build/state': { name: selector } }`, everything camera, cursor and highlights aim at.
    - `scenes({ box, mid })` returns the scenes in order. `box('state.name')` is a measured mark in stage space,
      `mid(box, dx, dy)` its centre; times inside a scene are seconds after it stands. Every scene has `id`, `kind`,
      `dur` and optionally `from` (`'pan' | 'handover' | 'cut'`, see _Transitions_) and `vo: { at, text, seed?, sub? }`
      (any scene may go without; a finished film voices title, beats and end):

    | `kind`     | Fields                                                                                                                                                                                                                                                                                                                                                                                                     |
    | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `title`    | `dur: 5.6`, the title's voice line at 2.9 s                                                                                                                                                                                                                                                                                                                                                                |
    | `end`      | `dur: 5.5`, `vo: { at: 1.55, text: 'Update now.' }` (the tour: "One command, and you're set.")                                                                                                                                                                                                                                                                                                             |
    | `app`      | `wins: [['build/state', alt?]…]` (a window per state; `alt` is HTML or a function that changes the lifted HTML), `cap`, `cam: [{ t, cx, cy, z, hold?, drift? }]`, `cur: [{ t, x, y }]`, `vis: [in0, in1, out0?, out1?]`, `clicks`, `fades: [{ win, at }]`, `his: [{ name, box, at }]`, `scan`, `light: [t0, t1]` (the header's sheen), `device: 'phone'`, `extra(tl, sfx)`                                 |
    | `code`     | `file`, `src` (lines, verbatim), `typedLine`, `t0`, `cap`, `win: { states: [before, after], hide?, after?, cam? }` (each state a ref or `[ref, alt]`; `hide`: selectors hidden in the before window; the window fades at `after`, by default 0.1 s after the line is typed), `veil`, `width` (832; 700 for a narrow card)                                                                                  |
    | `tourCode` | `file`, `src`, `typed` (lines), `t0`, `seconds`, `cap`                                                                                                                                                                                                                                                                                                                                                     |
    | `scan`     | hero: the file types itself, a sheet of light turns it into the styleguide it makes, the card lands as the app window. `file`, `src` (≤ 27 lines of ≤ 106 columns, verbatim), `typed` (how many of the first lines type themselves, 0 for none), `t0`, `seconds` (the typing), `window: 'build/shot'` (the styleguide it lands on), `cap`. Needs 4.9 s after it stands, plus its typing                    |
    | `library`  | hero: every showcase as a tile, one dives into the window. `tiles: [{ name, shot, badge?, tone? }]` (≤ 36; `tone`: good, warn, bad, none), `dive` (the tile's index), `window`, `crop: { x, y, w, h }` (where the dive tile's picture lies, in px of the 1440×900 window: a measured `box` less the window's origin (240, 90); 456:285; the dive tile's `shot` clips that same region), `cap`. Needs 7.4 s |
    | `lens`     | hero: a slab glides over the window and shows it simulated, as others see it. `base` (the window's shot), `sims: [{ shot, label }]` (1–4: the same page with the simulation on, same pixel size as `base`; label ≤ 24 characters), `cam` (keys like an app beat's), `cap`. Needs 8.6 s for two sims, 2 s more for each further one                                                                         |
    | `states`   | hero: a variant fans out into every variant and lays itself into the Overview matrix. `variants` (1–5), `states` (1–6, the first the default one), `cells: 'build/prefix'` (the shot `<prefix>-<r><c>` of each cell, all one size), `headers: [{ name, sub? }]` (one per state), `cap`. Needs 6.1 s for 5 variants of 4 states                                                                             |
    | `slash`    | `chip` (a file name), `head` (`'No **story files.**'`)                                                                                                                                                                                                                                                                                                                                                     |
    | `split`    | `outs: [[label, css]…]` (real values from the lifted CSS), `cap`, `label`                                                                                                                                                                                                                                                                                                                                  |
    | `kinetic`  | `text` (`'Fast. **Really fast.**'`)                                                                                                                                                                                                                                                                                                                                                                        |

    A hero's own header (`scripts/lib/hero/<kind>.mjs`) has its spec in full; the build says "lengthen dur" when its
    animation does not fit what `dur` leaves after the pans.

    A code beat in the 22.7 composition, with the field marked `field` in the lift of state `field` (22.7's camera
    numbers; check them against _Framing_ for each film):

    ```js
    const f = box('field.field');
    const at = (z) => ({ cx: f.x + f.w / 2 - 430 / z, cy: f.y + f.h / 2 + 70 / z, z });
    ({
        id: 'compose',
        kind: 'code',
        dur: 10,
        vo: { at: 0.4, text: '…' },
        file: 'field.component.ts',
        src: FIELD,
        typedLine: 7,
        t0: 1.4,
        cap: 'Compose real templates. **Compiled, not mocked.**',
        win: {
            states: ['video/field', 'video/field'],
            hide: ['[data-v=field]'],
            cam: [
                { t: 0, ...at(1.5), hold: 3.6 },
                { t: 4.8, ...at(2.3), drift: [0, 0, 0.01] }
            ]
        }
    });
    ```

    A new beat is a description plus a few lines of arithmetic on `box`, not a new generator. A new pattern goes into
    `scripts/lib/` with a test; for a hero pattern see _Writing a hero pattern_.

7. **The creative step: hero scenes.** With the beats standing, look for one or two features (a release clip: at most
   two) that a viewer would otherwise have to be told about, and give each a hero scene. First check the patterns that
   exist (`scripts/lib/hero/index.mjs`: `scan`, `library`, `lens`, `states`; each file's header says what it shows and
   needs) for one that fits the film's material. If none does, write three or four ideas in text (what is seen, what it
   adds, where in the film) and let the maintainer choose; the choice becomes a new pattern. Lift the material (step 4),
   put the scene into `film.mjs` and run `node $S/sketch.mjs <film> [scene…] [--no-open]`: one 16:9 card per hero scene
   over the film's ground, served on `127.0.0.1:4433` (it refuses a busy port), with "Neu starten", "Zeitlupe" (0.35×)
   and `?bench` on the URL (ms per `draw` over 120 frames with a GPU sync: the limit is 5, the floor about 2). The cards
   run the code the film runs, so what the maintainer approves is, frame for frame, what is rendered: **the maintainer
   approves every sketch** before the film goes on. A scene that aims by `box` needs `measure.mjs` first (step 8). A
   hero that hands over to an app beat: the app beat's first state is the shot's page, `from: 'handover'`.
8. **Measure:** `node $S/measure.mjs <film>` writes `.videos/work/<film>/coords.json` and a screenshot per state in
   `measure/`. A state that was not lifted or a mark that matches nothing stops it, naming both. A state that a phone
   beat shows is laid out in the phone: its marks come out in stage px, no offset to add.
9. **Voice:** write each line for a listener: the title's line, one per beat (starting 0.35–0.8 s after the scene
   stands), and the end card's line ("Update now." for a release, "One command, and you're set." for the tour).
   **The maintainer approves the lines and the interstitials before anything is generated.**
   Spell what Chris would read wrongly as it should sound (`N G prism`, `J S Doc`); a release's spelled-out version gets
   a `sub` for the subtitles. `node $S/narrate.mjs <film> --dry` calls no API: it measures the lines already cached,
   estimates the others (and names them) and says how many characters a real run would spend.
   `node $S/narrate.mjs <film>` generates what is missing (needs
   `ELEVENLABS_API_KEY`), writes the WAVs and `voice.json`, and stops if a line runs past its scene or into the next.
   Chris speaks about 2.6 words a second at the tempo of 1.05.
10. **Music:** `node $S/music.mjs search <words…>` lists CC0 tracks from Openverse (Freesound and others), nothing
    else. Pick by tags, length and energy, suggest one, and let the maintainer listen (its page link) and confirm track
    and licence. Then `node $S/music.mjs get <film> <id>` downloads it to `music/` and records it in `credits.json`.
    Set `music: { file, from }` in `film.mjs`: the track comes in at 0.08 s so that its `from` second lands as the
    title's first shard starts to fly (0.1 s). After a build, `node $S/hf.mjs beats .videos/work/<film>/project` writes
    `beats/<track>.json` in the project; choose `from` on a strong beat. CC0 needs no credit line anywhere.
11. **Build:** `node $S/build.mjs <film>` measures the name for title and end card and generates
    `.videos/work/<film>/project/`. It stops on a lift that would load anything from the network, and on a hero
    scene whose shot was not lifted (naming scene and shot). Only a film with a hero scene gets three.js in `assets/`.
12. **Check,** in `.videos/work/<film>/project/`: `node ../../../../$S/hf.mjs lint` (0 errors) and
    `… hf.mjs check --json` (`"ok": true`; expected are the warnings `negative_z_index` from the lifted CSS,
    `composition_file_too_large` for every hero scene (its pattern's code is inline), `escaped_container` on the
    ground's clouds (`#ground-g<n>`, a cloud that has wrapped round to the other side of the stage), `dead_stretch` in app and code beats, `line_unread`
    or `text_below_floor` in interstitials and the tour's card).
    Then `… hf.mjs snapshot --at <times> --no-end -o ../snap` at every scene's key moments and read every contact sheet
    and the frames that matter at full size. A moment's film time is the scene's start (`build.mjs` prints them) plus
    1.05 s if a pan brings it in, plus its time in the scene from `film.mjs`: after a click, a camera key's arrival, a code card's
    `t0 + typed / 34`, a hero's landing, the title's lockup (`TITLE_LOCKUP`, 3.9 s). Take the middle of every pan, and at a handover the
    last frame of the hero and the first of the app beat: no jump. Compare title and end card with `reference/`.
13. **Show it before rendering:** `… hf.mjs preview --port 4432` opens HyperFrames' Studio on localhost, where the
    maintainer can scrub the film with sound. Fix what they find from step 6 on.
14. **Render and deliver:** `node $S/deliver.mjs <film>` renders the 60 fps master (about 80 s for a minute on this
    machine's GPU), checks its length against the film, measures loudness (−16 LUFS ±1, true peak ≤ −1.5 dBFS for what is
    delivered). A master off level or above −2.0 dBFS true peak (`LOUD.TP − LOUD.HEADROOM`, the room the AAC encode
    needs: it adds 0.1 to 0.3 dB) gets a two-pass loudnorm in the encodes, aimed at −2.0 dBFS. It writes the web
    version (30 fps, x264, CRF 22 for a release, 20 for the tour, first frame swapped for the title's lockup at 3.9 s,
    so a player without a poster shows the name), the YouTube version (2560×1440, 60 fps, CRF 18), the thumbnail
    (1280×720 from the lockup), the subtitles and the contact sheet `.videos/work/<film>/sheet.jpg` (6×8 tiles over the
    whole film: 1.5 s apart, wider for a film over 72 s). It measures both encodes again and stops when one is off the
    loudness or true-peak target. It also measures every frame of the master and names any frame
    where the picture drops out or flashes up for a moment; look at those frames. Read the sheet: a missing scene or
    a black frame shows there. It overwrites nothing without `--force`; `--skip-render` encodes the existing master again. Every MP4 is
    titled `ng-prism <film> · voice: elevenlabs.io`. Play the film to the maintainer
    (`open -a "QuickTime Player" .videos/ng-prism-<film>.mp4`) before it goes anywhere.
15. **Publish:**
    - **A release clip:** the maintainer drags the web version into the release notes in GitHub's web editor (a
      `github.com/user-attachments/assets/…` URL becomes a player only alone in its paragraph: an empty line between it
      and the credit). It must stay under 10 MB; `deliver.mjs` stops when it does not.
    - **The tour,** after the maintainer's OK: `node $S/deliver.mjs tour --docs --force` writes it to
      `docs/assets/video/tour.mp4` with a new `tour-poster.jpg`: the web version copied if it is under 12 MB, else
      re-encoded to fit (two passes at a bitrate from its length, the voice copied; the budgets sit in `BUDGET_MB`).
      Those two files are the only film files in git.
    - **YouTube:** the `-youtube.mp4`, its thumbnail and the `.en.srt` (the voice lines as spoken, `N G prism` and
      `J S Doc` written properly, the sonic logo as "ng-prism").
    - **The voice credit:** ElevenLabs' free plan is non-commercial and wants "elevenlabs.io" wherever a film is
      published: the MP4 title, a `Voice: elevenlabs.io` line right below the clip in the release notes, below the
      tour's `<video>` in `docs/README.md`, and in the YouTube description.
    - **The sources:** a still of every scene at its main moment goes to `.videos/reference/<film>/<scene id>.jpg`
      (960×540, from the snapshots).

## Changing the tour

Everything is in `.videos/reference/tour/`. Change `film.mjs` (beats, lines, interstitials; title and end card stay),
lift what is new or changed with its configs, and run from step 7 on. Unchanged lines come from the cache; a beat that
gets longer moves the later scenes by itself. After the maintainer's OK the docs get the new film and poster (step 15).

## Writing a hero pattern

A new idea becomes `scripts/lib/hero/<name>.mjs`, registered in `hero/index.mjs` (its name is the scenes' `kind`), with
`scripts/test/hero-<name>.test.mjs` for its pure parts and for what its `data` refuses. The contract is the header of
`scripts/lib/hero/runtime.mjs`: `{ name, consts, pure, scene, shots, data, camera?, sfx? }`. The smallest pattern is
`scripts/test/fixtures/dummy-pattern.mjs`, `scan.mjs` a typical one, `hero/window.mjs` holds what they share (the app
window's look and its landing). Read HyperFrames' `references/runtimes.md` and `types/3d.md` first. What a pattern keeps
to:

- `pure` and `scene` are written into the page as source (`String(fn)`): named `function` declarations that use nothing
  but their arguments, `THREE`, `Math` and each other. `draw(t)` is a pure function of the scene's own time: no
  `Math.random` (hash an index), no `requestAnimationFrame`, no clock; HyperFrames seeks out of order.
- It draws on a transparent canvas and paints no ground. A moving camera is `camera(t) → { cx, cy, z }`, one of `pure`
  (the build refuses a `camera` that is not: the ground and the page would follow two), `z` ≥ 1, in the scene's own time:
  the scene places its view by it and the film's ground follows it.
- `data(spec, ctx)` asks `ctx.shot(ref)` only for the refs its `shots(spec)` named: only those are copied into the
  project, and any other is refused with the scene and the ref.
- Entered by a pan (`spec.edges.in === 'pan'`) its subject is fully visible at τ = 0, and so is one that starts in the
  window (the `lens`) when a handover enters it: the app beat before it shows the same window, so the cut must not be
  seen. The fade in from nothing is for a cut, for a handover into a pattern that does not start in the window, and for
  the first scene. A guard "must land before the scene ends" counts a pan out too: `room(edges, dur)` in `space.mjs` is
  what a scene has between standing and its pan out, which every pattern's guard uses.
- One that ends in the window lands exactly on (240, 90, 1440×900, radius 12) with the look from `window.mjs`, so the
  handover is not seen.
- Materials that ever fade are created `transparent: true`, and `draw` never flips a flag that changes the shader
  program: three.js keeps the opaque program, and the frame then depends on which frame came first. Compile shaders and
  upload textures when the scene is built.
- Sounds go in `sfx(spec, consts)`, in the scene's own time. The film's fonts and the mark (`SYMBOL`) are in the page.
- `?bench` of the sketch stays under 5 ms per `draw`.

## Reference

`reference/` holds stills of the title and the end card, 960×540. They are the same in every film, except that a
release's title shows its minor and the tour's its slogan:

| Stills                                    | What they show                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `title-1-arrive.jpg`, `title-2-shine.jpg` | the shards landing on the mark and the name coming in; the shine over the name |
| `title-3-lockup.jpg`                      | the lockup with the line, at `TITLE_LOCKUP` (3.9 s): poster and thumbnail      |
| `end-1-shine.jpg`, `end-2-card.jpg`       | the shine over the name; the card as it ends                                   |

`templates/film.example.mjs` is the tour as a worked example: the four hero scenes (`library`, `scan`, `states`, `lens`),
a `scan` that hands over to an app beat, a `kinetic` interstitial, a phone beat, marks, music. Its lift configs are
shaped like `templates/lift-config.example.json` (the DOM states) and `templates/lift-hero.example.json` (the shots).
Every film's sources are in `.videos/reference/<film>/`; the flat tour that the 3D one replaced is kept in
`tour-2026-11/`, and the 22.7 clip and the tour before 2026-11 were made with Claude Motion (`.videos/reference/22.7/`,
`tour-motion/`): their scenes still show the house style at work, including the phone in a device frame (22.7's
`scene-mobile.js`, `lift-phone.json`) that `device: 'phone'` is built from.

## When something goes wrong

| Symptom                                                  | Cause and fix                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A lifted element has lost its background or gradient     | Chrome serialises `background: var(…)` followed by a longhand as empty longhands; `lift.mjs` re-reads such rules from the raw stylesheet.                                                                                                                                                                                                                                     |
| A popover is missing or cut off in the lift              | It lived in the top layer. `lift.mjs` pins it `position: fixed` with a high `z-index` and `position-area: none`.                                                                                                                                                                                                                                                              |
| A popover sits in the wrong place in the film            | Top-layer popovers are `position: fixed`; `.ngp { contain: layout paint }` makes the window their reference.                                                                                                                                                                                                                                                                  |
| `lift.mjs` prints ~400 KB per state                      | That is the page before pruning; the header logo alone is a 180 KB data URI, which the lift swaps for `var(--ngp-logo)`. `<state>.html` is what the film uses, `<state>.raw.html` the unpruned copy for debugging.                                                                                                                                                            |
| A later state still shows an earlier one's inputs        | The styleguide keeps control values per component across navigation: click `Reset` and `goto` again before lifting the next beat.                                                                                                                                                                                                                                             |
| A `click` with `:text-is()` times out                    | The text sits in a child (`<span class="prism-tab__label">`): address the element by `aria-label` or class instead.                                                                                                                                                                                                                                                           |
| `check` fails on fonts                                   | The CSS names a family that doesn't come along. The film's fonts are `Inter Prism` and `JBM Prism` (`--sans`, `--mono` on the window), loaded from `assets/fonts/`.                                                                                                                                                                                                           |
| `css_transition_used` in `lint`                          | Transitions and animations run on the browser's clock: the build strips them from the lifted CSS. Something that should move is driven from the timeline (the header's sheen: `light`).                                                                                                                                                                                       |
| Duplicate ids, broken SVG references                     | Several windows per page: the build prefixes ids per window, `url(#…)` and `href="#…"` with them. An id you add in `alt` is yours to keep unique.                                                                                                                                                                                                                             |
| An element shows too early                               | A `fromTo` renders its start value at once: later tweens on the same property need `immediateRender: false`.                                                                                                                                                                                                                                                                  |
| Camera or cursor aim beside the element                  | The mark was measured in another state: give it to the state the element is in, and measure again.                                                                                                                                                                                                                                                                            |
| Monospace widths or the name's letters are off           | A page under `about:blank` loads no `file://` fonts: measuring pages are files (`measure.mjs`, `build.mjs` do this).                                                                                                                                                                                                                                                          |
| `dead_stretch` in app beats                              | Windows carry `data-layout-ignore`, so `check` doesn't see them move: the snapshots decide.                                                                                                                                                                                                                                                                                   |
| Text in an app window flickers in a slow push or drift   | Chrome sets text on whole pixels, so a camera moving a fraction of a pixel a frame makes it hop one every few frames, in the render and the studio alike. `camera()` tilts the camera by `CAM_TILT` (0.003°) while it moves, which places the glyphs between pixels; at rest it stays level, with crisp text. `check` misses it: look for spikes in 30 fps snapshot diffs.    |
| `text_occluded` on the name                              | The sheen is a layer over the name on purpose: both carry `data-layout-allow-occlusion`. Anything else covering text is a real finding.                                                                                                                                                                                                                                       |
| The cursor sits at (0, 0)                                | A scene without a cursor: it stays hidden unless `cur` is set.                                                                                                                                                                                                                                                                                                                |
| A gradient word shows the whole gradient in every letter | Split letters need `background-size` = word width and `background-position` = −the letter's left edge (the title does this from the measured name).                                                                                                                                                                                                                           |
| A dark band over a light canvas under the caption        | The caption's scrim. Frame the light part above the bottom 200 px of the frame.                                                                                                                                                                                                                                                                                               |
| A dark smear over a light canvas beside a code card      | The veil behind the card: `veil: false` where the window behind is light, and frame the dark panel instead.                                                                                                                                                                                                                                                                   |
| The build stops: "would load from the network"           | The lift or a pattern references a remote file (`url(https://…)`, `@import`, `src`): make it local.                                                                                                                                                                                                                                                                           |
| `narrate.mjs` stops: a line runs past its scene          | Shorten the line, start it earlier, or lengthen the scene; the message names scene and overhang. A line's `at` counts from when the scene stands.                                                                                                                                                                                                                             |
| `narrate.mjs` gets 401 or `quota_exceeded`               | 401: the key is wrong or lacks the Text to Speech permission. `quota_exceeded`: the month's 10,000 free characters are spent; cached lines still work, new ones wait for the reset.                                                                                                                                                                                           |
| `music.mjs` hangs or gets HTML                           | Openverse throttles anonymous clients; the script waits and retries. Try again a minute later.                                                                                                                                                                                                                                                                                |
| A phone-sized lift breaks the desktop windows            | Lift the phone at its size (`viewport` `{ width: 390, height: 844 }`, `touch: true`), check it with `verify-lift.mjs … --size 390x844`, give it its own build and scope (`ngm`) and show it with `device: 'phone'`.                                                                                                                                                           |
| The build stops on a scene's camera keys                 | `comes before key N-1 has held and left`: a key's `t` is earlier than the previous `t` + `hold`. `hold must be seconds, 0 or more`: a negative `hold` would start the move before its key. `the camera's drift would start at … s, after the scene's own time ends`: the last key leaves after the scene. Fix the keys.                                                       |
| `is too short for its camera pan` (or `two camera pans`) | `dur` has to hold the pans (1.05 s each) and 0.4 s on top. Lengthen the scene to the seconds the message names, or set `from: 'cut'` on it or on the next scene.                                                                                                                                                                                                              |
| "the first scene is not entered from anywhere"           | `from` on the first scene: leave it out.                                                                                                                                                                                                                                                                                                                                      |
| "the title leaves by its flight into the mark"           | `from: 'pan'` on the scene after the title: drop `from` (it is cut in) or use `'cut'`.                                                                                                                                                                                                                                                                                        |
| "scan builds the styleguide from nothing"                | An `app` beat with `scan: true` and an explicit `from: 'pan'`, whose pan already brings the window: drop `scan`, or leave `from` out (a `scan` beat is cut in).                                                                                                                                                                                                               |
| "scan builds the desktop window from nothing"            | `scan: true` on a `device: 'phone'` beat: a phone has none, drop `scan`.                                                                                                                                                                                                                                                                                                      |
| "no shot 'build/name' (lift it with a "shot" step)"      | The build or the sketch stops before writing anything. Add the `shot` step to the hero's lift config (`scale: 2`) and lift again: the file is `shot-<name>.png` in that build's lift dir.                                                                                                                                                                                     |
| "a library needs crop"                                   | `crop` is where the dive tile's picture lies, `{ x, y, w, h }` in px of the 1440×900 window at 456:285: take the `box` of a mark on that page's demo (stage px) and subtract the window's origin (240, 90); a `box` passed as it is still passes the checks and opens the window from the wrong spot. The dive tile's `shot` must clip that same region. There is no default. |
| "simulation '…' is W x H but the base '…' is" (a `lens`) | `base` and every `sims` shot must be one page captured with and without the simulation, at the same `scale`, as the window itself (viewport 1440×900): lift them again in one config.                                                                                                                                                                                         |
| "cell '…' is W x H but '…' is" (a `states` scene)        | The cells `<prefix>-<r><c>` must be one capture of one size. At most 5 variants (rows `r`) and 6 states (columns `c`); `headers` has one entry per state.                                                                                                                                                                                                                     |
| "lengthen dur" from a hero scene                         | Its animation has to be done before the scene ends, and a pan in and a pan out take 1.05 s each of `dur`. Lengthen the scene (a `scan`: or shorten its typing, `t0` and `seconds`).                                                                                                                                                                                           |
| "src has … lines" or "line … of src is … columns wide"   | The `scan` card shows 27 lines of 106 columns: quote an excerpt, or make the showcase shorter.                                                                                                                                                                                                                                                                                |
| `deliver.mjs`: "… is off target"                         | An encode misses −16 ±1 LUFS or −1.5 dBFS true peak: the AAC encode added more than `LOUD.HEADROOM` (0.5 dB, in `scripts/deliver.mjs`) leaves. Raise it and encode again with `--skip-render --force`; if the LUFS are what is off, look at the master's level.                                                                                                               |
| "port 4433 is in use"                                    | Another sketch (or anything) holds it: `lsof -i :4433`, stop it. `sketch.mjs` never takes another port.                                                                                                                                                                                                                                                                       |
| `ENOENT … node_modules/three/build/three.module.js`      | three.js is a root devDependency (0.187.0) that this checkout lacks: `npm install` at the repo root.                                                                                                                                                                                                                                                                          |
| "is shown by the phone scene" (`measure.mjs`)            | A state is laid out once. A state a `device: 'phone'` beat shows cannot be shown by another beat: lift it twice, the phone as a build of its own (`ngm`), the desktop copy under another name.                                                                                                                                                                                |
