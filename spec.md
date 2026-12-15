# Serpent Ring — Game Specification

**Status:** running specification of the shipped game (present tense).
**Genre:** realtime growth arena, solo against bot rivals
**Platform:** a StarHermit engine script game (engine 1.57.0, `engine.minor=57`): played natively by the StarHermit client and in browsers by the engine's web runtime (`index.html` is the engine's loader)
**Rendering:** a 2D ring drawn with `starhermit:draw` over a baked `starhermit:canvas` backdrop; menus and HUD on `starhermit:ui`

## 1. Product vision

Serpent Ring is a game in which players steer continuously, gather motes to grow, boost at a length cost, and avoid colliding with other bodies. Its signature setting is a dark botanical arena traced by luminous serpents. The product should feel immediately understandable, responsive within one input, and polished enough that the board or playfield itself is the visual hero. Sessions should begin quickly, make the next useful action obvious without solving the game for the player, and end with a clear explanation of score and progress.

The experience must be original. Do not copy names, layouts, characters, iconography, writing, audio, progression maps, or level data from an existing title. Use an original visual language, original procedural assets, and internally authored content.

### Design pillars

1. **Readable before spectacular:** legal actions, hazards, selection, ownership, and goals remain legible with effects disabled.
2. **One-input confidence:** every press, tap, drag, key, or pointer action gives immediate visual and sonic acknowledgment.
3. **Short path to play:** a returning player reaches the primary playfield in at most two deliberate actions.
4. **Fair mastery:** randomness is seeded and inspectable; outcomes never depend on hidden purchases or invisible stat boosts.
5. **Scalable beauty:** the same art direction survives low-power mobile hardware and high-resolution desktop displays.

## 2. Core game design

### Objective and rules contract

Steer continuously, gather motes to grow, boost at a length cost, and avoid colliding with other bodies.

The rules engine must represent legal actions independently from rendering. It must expose legal-action queries, deterministic resolution, serializable state, a monotonically increasing turn/tick number, and a terminal-state reason. Tutorials and hints call the same legal-action API used by play rather than duplicating rules.

### Core loop

The repeated loop is: **steer, collect mass, boost, shape routes, and force or avoid collisions**. Input is locked only during the shortest non-interruptible resolution phase. Cosmetic animation may continue after the logical state is ready, but skip/fast-forward must settle every object into the exact deterministic end state.

### Scoring and victory

Rank by peak length and survival; collisions and pickups are authoritative. Body and thorn crashes leave collectible motes. The outer rim and inner island end a serpent's run without leaving motes. Older replay and state files carry their original wall-drop rules, and player records continue to use the same stage IDs. Results show a component breakdown rather than one unexplained total. Store integers for score and simulation units; format values only in presentation. Ties use, in order: primary objective completion, fewer invalid actions, lower authoritative elapsed time, then stable session identifier.

Runaway Motes is a challenge with ringed motes that retreat from approaching serpents and slide along the ring edges. Catching one during a boost doubles its ordinary mote points and adds a visible boost-catch entry in the results. The other rounds keep their existing mote rules.

### Modes

- **Learn:** interactive lessons introduce one rule at a time and require the player to perform the action.
- **Journey:** authored progression with gradually combined mechanics and periodic mastery stages.
- **Daily:** one shared seed and ruleset per UTC day, synchronized to platform time.
- **Practice:** selectable difficulty, a room and a tactic style, restart, undo where rules permit, and no effect on competitive rating.
- **Duel:** two people steer in one ring on one device (no rivals, unranked, no records). The serpent still alive wins; with both alive at 75 seconds or both down, the higher total wins; equal totals are a draw.
- **Challenge:** constrained goals such as move limits, speed targets, altered layouts, or restricted tools.
- **Hosted play:** not offered. The game is solo against bot rivals (or two players on one device in a Duel); every rival is a bot, and no other players join from elsewhere; the title's “Invite a friend” only copies the platform invite link.

### Difficulty and content generation

- Represent content as versioned data: identifier, seed, initial state, goals, allowed mechanics, par values, tutorial flags, and presentation theme.
- Run offline validators to prove basic legality, reachable goals, bounded duration, and absence of soft locks. Logic puzzles additionally require a unique or explicitly accepted solution class.
- Difficulty is measured from solution depth, branching factor, time pressure, motor precision, hidden information, and recovery options—not merely larger numbers.
- Introduce one new concept in isolation, combine it with one known concept, then test mastery before adding another.
- Daily seeds are immutable after publication. If content is defective, mark the day excluded from ranking rather than silently replacing it.

### Game-state model

`boot → title → profile-ready → mode-select → preparing → tutorial/countdown → active ↔ paused/reconnecting → resolving → results → progression`.

Every transition has one owner and an explicit reason. Backgrounding (the runtime's suspend) pauses the round.

## 3. Interaction and user-interface design

### Screens

Every screen sits under a title bar (name, the signed-in player, the cloud sync chip — offline / saving… / synced — a UTC clock, and **?** for Help) in a centred column up to 760 px wide that scrolls when taller than the window.

- **Title:** the ring vignette (a looping miniature of the ring with two serpents, fading into the page), the name, the tagline and the menu: Play, Daily Challenge, Journey, Learn, Challenge, Options (the runtime's Options menu), and Sign in with StarHermit for a guest or Invite a friend when signed in.
- **Choose a mode:** six cards (Practice, Journey, Learn, Daily Challenge, Challenge, Duel) in auto-fit columns of at least 200 px.
- **Practice:** a room, a tactic style and a difficulty (undo allowed, unranked). Rooms set how crowded the ring is: Quiet (2 rivals), Classic (the difficulty's own count, the default) and Crowded (9); each room has its own seed. Styles are visible trade-offs: Hunter (boost 1.9× instead of 1.7×, but it drains a mass every 5 boost ticks and needs 30 mass), Baiter (mote reach 560 instead of 420, but base speed 40 instead of 42) and Builder (one trail tick per 1.5 mass instead of 2, but a mass every 4 boost ticks while boosting); Standard is always open. Hunter opens after clearing one Journey stage, Baiter after clearing one Challenge, Builder after three Journey clears; locked styles show their requirement. The chosen room and style show in the HUD and in the round's id (`practice-<difficulty>[-<room>][-<style>]`), so they stay out of ranked rounds.
- **Daily Challenge:** today's ring name and brief, Play the daily challenge, Rules and details (Help, which returns here).
- **Monthly Challenge:** the first card in Challenge shows the active UTC month and its rule. Even months halve the boost mass drain. Odd months double mote points. Each month has its own shared seed and local best, and a new start or retry uses the current month.
- **Friend score challenges:** the results of a scored ring can copy a link for a friend. It opens the same seeded ring with the sender's total as the target. The results compare the friend's score with that target. Linked attempts leave ranked scores and ordinary progression records alone.
- **Journey:** 40 stages grouped under five chapter headings. **Learn** offers five lessons. **Challenge** offers rings with distinct rules. Each list ends with a back button.
- **Coil score:** a serpent whose own trail loops back to within 4 m of an older point (at least 40 trail points back) coils a smaller serpent whose head and body lie inside that loop. The coiled serpent is eliminated without leaving motes, and the coiler is credited an elimination and takes its mass. Coils are off unless a ruleset enables `mechanics.coil`; **Coil Clash** (a Challenge) enables them with slow, light rivals and a goal of two coils, shows a coil hint in the HUD, and announces each coil with a toast and a burst.
- **Warden Ring:** a Challenge with a gold Warden, a giant that patrols the ring's midline counter-clockwise at 55 % speed, never eats, cannot die from collisions, and is toppled only by a coil (any mass). Touching its body ends the player's run. Its fall spills every body point as a three-value mote, and the goal is one elimination.
- **Duel:** in a Duel the first player is the pale serpent (A / D, ← / →, Space / W / ↑, or the mouse) and the second the coloured one (J / L and I; rebindable). With touch, a finger that lands on the left half of the ring steers and boosts the first serpent and one on the right half the second, each toward its own finger. The HUD shows both scores and the controls; the results show who wins and each player's total.
- **Powerup Grove:** blue crosses double mote pickup reach. Amber chevrons double the steering rate. Each effect lasts ten seconds, and pickups return after fifteen seconds. Rivals can collect both. A brief colored ring marks collection, and remaining effect time appears below the goal. The Grove uses a slower glide and awards eight points per second survived. The rim guard rebounds the player inward once during the first fifteen seconds if they hit the outer edge. The rebound tops up active powers to at least six seconds and carries the head inward for 0.7 seconds before applying any steering input. The heading arrow stays visible through the rebound and until the next steering input after it.
- **The ring:** the playfield (up to 720 px wide and 68 % of the window tall), the objective line, the progress line (goal progress and length, or the lesson step) and the pause button.
- **Paused:** Resume, Options (the runtime's volumes, graphics level, language, controls) and Leave to title.
- **Results:** the headline (Goal complete! / Lesson complete! / Ring claimed you.), the score breakdown, the total with peak length and ticks, how the round ended, the item's records (best, goal met / plays, best peak), the leaderboard line for ranked rounds when signed in, Play again and Leave to title.
- **Help:** the rules and the effective key bindings; Close help returns to the screen it was opened from (from the ring it pauses first).

### Responsive layouts

Layouts are picked by the window's logical size: narrow (≤ 700 px) tightens the padding; short landscape (≤ 520 px tall and wider than tall) puts the HUD and pause button beside a height-sized ring, shows the title menu in two columns without the vignette, and puts the results' score table beside the notes and buttons. The runtime's interface size, text size and safe area apply.

### Input

| Action | Keys (default) | Gamepad | Pointer / touch |
| --- | --- | --- | --- |
| Steer left / right | ← / A, → / D | D-pad, left stick | the serpent turns toward the pointer over the ring (about its centre); a finger on the ring steers the same way (one finger only steers; a second finger held on the ring boosts) |
| Boost (hold) | Space, ↑, W | A (South), right trigger | mouse press / hold on the ring; a second finger held on the ring |
| Undo (Practice) | U, Ctrl+Z | X (West) | — |
| Duel player 2: left / right, boost | J / L, I | — | a finger on the right half of the ring |
| Pause / resume | Esc, P | Start | the ⏸ button |

Held steering keys turn the wanted heading at the rate the simulation turns (slower while boosting); both held means the last pressed wins. Players rebind keys and pads in the runtime's Options. Menus are navigable by Tab / arrows / Enter, the D-pad and South, and by pointer or touch.

### Accessibility

Every control is a runtime UI widget with a screen-reader name (the playfield is an image named “Serpent Ring playfield”); the objective, lesson steps and the player's fate are announced as a polite live region, as is the results headline. The runtime's high contrast swaps in a black-and-white token set; its reduced motion stops the ambient spores, mote pulses and particles; its text size and interface size scale the UI.

## 4. Visual and audio design

The ring keeps the browser build's look: five themes (Night Garden, Ember Thicket, Frost Reeds, Golden Hollow, Void Orchard). The backdrop — radial sky, foliage fronds outside the rim, the textured floor with growth rings and moss specks, rim and rim glow, the island, the colour grade and vignette, and the thorns (which never move) — is painted with the old canvas code into an OffscreenCanvas once per size, theme and look, one stage a frame within the canvas work budget. Everything that moves is drawn each frame with draw primitives: drifting spores and the rim shimmer, motes with additive halos and pulsing bloom glow sprites, serpent shadows, glows, tapered bodies (round-joined segments in chunks), dorsal scale marks and oriented heads with eyes, and additive particles (eat sparkles, boost wake, death bursts). The player's serpent is always the pale one with a pure-white head and a ring; rivals keep their hues. Gameplay colours are never graded.

### Graphics levels

The runtime's quality level picks the old presets (js/look.js): **Low** draws the plain baseline (flat ring, dot trails, no effects, pixel ratio 1); **Balanced** adds the detailed backdrop, glow, colour grade, low particles and the animated backdrop (pixel ratio ≤ 1.5); **High** adds drop shadows and full particles (≤ 2); **Ultra** the stronger glow. Particle and spore counts scale up to 2× with the runtime's level within a tier. The runtime owns Auto, render scale, adaptive resolution and the frame-rate limit.

### Audio

The authored one-shots (sfx/*.opus) play per event, rotating through each event's clips: eating and boost starts for the player's own serpent, deaths anywhere in the ring (at most one clip per kind per tick). Clips load one at a time once the mixer runs. The runtime's Options own volumes and mute. (The browser build's synthesized fallback blips while a clip decoded are not ported; a clip still loading is silent.)

### Localization

Every game string is translated in en-US, en-GB, es-419, es-ES, de-DE, fr-FR, fr-CA, pt-BR and it-IT (assets/strings.json, English text as keys) and drawn through `T()` each frame in the runtime's interface language (Options › Language, else the account's or device's), so a change shows on the next frame.

## 5. Technical architecture

- `js/rules.js` — the deterministic 30 Hz simulation (integer positions and headings, seeded rng streams, bots, motes, thorns, boost, undo ring, scoring, results); `js/content.js` — themes, stages, lessons, challenges, practice difficulties, the Daily; both unchanged from the browser build.
- `js/session.js` — one round: held steering and pointer aims folded into commands each tick (the old main.js loop) and the Learn-mode lesson tracker; shared by the client and the tools.
- `js/progress.js` — the records document and its merge; `js/look.js` — the graphics presets; `assets/strings.json` — strings.
- `native/main.ts` (screen flow, input, the fixed-step clock, results, score posting), `native/screens.ts` (all UI), `native/render.ts` (the ring), `native/platform.ts` (save, player, clock, leaderboard), `native/audio.ts`, `native/style.ts` (tools/ui-style.css → assets/ui-style.json), `native/i18n.ts`, `native/game.ts` (typed facade).

### Determinism

The runtime's fixed steps run at the rules' own rate (30 Hz): one rules tick per step, so slow frames never change a round and play scripts replay exactly (render checks play one step a frame). Cosmetic particles use their own randomness and never touch the rules' rng.

## 6. StarHermit integration

- **Save:** the engine save (`saves`, schema 1, on the device and in the player's cloud slot) holds the records document; two devices' saves merge (most plays and wins, best total and peak per item). The browser build's cloud slot (`game:serpent-ring`) shows as foreign and is merged in and replaced once. Guests' old browser localStorage records do not migrate.
- **Settings:** the browser build's settings KV groups (graphics preset, volumes) are the runtime's Options now; the old keys are removed.
- **Leaderboard:** signed in, a finished Daily Challenge or Challenge posts its total (≥ 0) to the `high-score` board through `score-script.js` (a practice session whose socket carries `{ type: 'result', scores }`; the script range-checks it), then shows the player's rank. Learn, Journey and Practice rounds are not posted.
- **Clock:** the Daily's UTC day and the title-bar clock use the platform's server time once it has answered, else the device's clock.
- **Account:** Sign in with StarHermit (guests), Invite a friend (copies the platform invite link), a toast when the session ends.
- **Not offered:** hosted multiplayer (the browser build never connected one), achievements (defined in content but never awarded by the browser build).

## 7. Content, economy, and retention

- Launch scope: tutorial sequence, at least 40 authored stages or equivalent procedural depth, daily challenge, practice, five visual themes, and a mastery track.
- Cosmetic rewards may alter materials, trails, board surrounds, ambience, or profile flourishes, but never hitboxes, timing windows, information, or power.
- Reward cadence: early feedback every session, meaningful unlock every 3–5 sessions, and long-term goals visible without manipulative countdowns.
- No real-money wagering, paid random rewards, forced advertising, energy pressure, punitive streak loss, or purchases that affect competitive outcomes.
- Notifications, if ever added by the host, are opt-in, frequency-capped, quiet-hour aware, and never use false urgency.

## 8. Analytics and privacy

Measure tutorial completion, first meaningful action time, session duration bands, level attempts, quit state, input modality, performance tier, reconnect success, and accessibility feature usage only in aggregate. Use random session identifiers, short retention, and explicit consent where required. Never collect message content, drawings, voice, private board notes, or exact pointer trails as analytics.

Success targets for the first public test: median first-play time under 20 seconds, tutorial completion above 80%, crash-free sessions above 99.5%, p95 input acknowledgment below 100 ms locally, and at least 95% of supported mobile sessions holding their selected frame-rate tier.

## 9. Testing and acceptance criteria

- `npm test`: the rules, content, round, records and look unit tests (`tests/run-tests.js`), every client string translated in all nine locales with matching placeholders (`tests/i18n.test.mjs`), then `tests/native.mjs`: the web index matches the files, `tsc` (strict, the engine's d.ts), `starhermit check .` with no warnings, and every `tests/native/*.play` as a signed-out render check driving the real UI:
  - `learn-keys.play` (desktop): title, Help, modes, Practice list, then Lesson 1 steered by keys to “Lesson complete!” with its exact total;
  - `journey-phone.play` (390×844 @3, menus by touch): Journey stage 1 to its goal;
  - `challenge-land.play` (844×390 @3): the Ember Sprint challenge to its goal;
  - `menus.play` (desktop): the Daily brief and its rules, pause by Esc and the ⏸ button, Leave to title, Practice with undo, and the runtime's Options;
  - `duel.play`, `warden.play`, `coil-clash.play` and `practice-room.play` (844×390): the Duel with both players' keys to its results, the Warden Ring and Coil Clash HUD hints and goals, and the Practice room and style pickers with their locked requirements and the Crowded room's HUD;
  - `.daily.play` (written at test time): today's Daily played by the bot to its end.
  The round scripts are generated by `tools/gen-plays.mjs` from a steering bot (`tools/plan.mjs`) that plays with the real rules and the client's round code; each expects the round's exact total, peak length and ticks.
- `npm run test:browser` (`tools/browser-play.mjs`) plays the packaged loader in Chrome with desktop and phone viewports. It exercises desktop keys, mouse and pause, a finger drag in portrait Lesson 1, and a measured in-round turn, pause and results in landscape Ember Sprint at DPR 3. The landscape route also plays the Daily to results.
- `npm run package` regenerates `index.html` and `starhermit-files.json` after every change; `npm run css` the UI styles.

## 10. Known limitations

- The mouse steers by hovering over the ring and boosts while pressed (in stages that allow boost); touch steers with one finger and boosts with a second.
- Results gained a Leave to title button and Help returns to the screen it was opened from (the browser build's Help always went back to the title).

<!-- regional-localization:start -->

### Regional interface languages

The string tables include complete regional variants for `fr-BE`, `de-BE`, `en-SG`, `en-HK`, `en-BQ`, `es-CO`, `de-IT`, `fr-IT`, `es-CL`, `es-AR`, `es-EC`, `de-BR`. These reuse the corresponding existing translations in their language family. The runtime can resolve the exact regional tag. Language selection is available from the game’s Options panel or F2 and is saved per player in `ui.language`. Changes apply during play. Additional national, regional and indigenous language packs are only shipped once every English message has a translation with intact placeholders and markup. Complete additional language tables: `ja-JP`, `nl-BE`, `zh-SG`, `ms-SG`, `ta-SG`, `zh-HK`, `yue-HK`, `nl-NL`, `fi-FI`, `sv-FI`, `et-EE`, `id-ID`, `vi-VN`, `da-DE`, `lb-BE`, `co-FR`, `eu-FR`, `ca-FR`, `oc-FR`, `sl-IT`, `ca-IT`, `oc-IT`, `ru-FI`, `ca-ES`, `eu-ES`, `gl-ES`, `ru-EE`, `su-ID`, `fur-IT`, `bew-ID`, `km-VN`.

<!-- regional-localization:end -->

## Engine 1.57.0

Browser play uses the StarHermit 1.57.0 web runtime on WebGPU, or WebGL 2 where WebGPU is missing. Automatic ray-traced shadows are enabled on supported Vulkan devices, with mapped-shadow fallbacks elsewhere. Packaging creates block-compressed runtime textures and compressed glTF copies, retaining original image fallbacks.

The help screen replays through retained native UI while its contents, options, layout and key bindings are unchanged.

Browser rendering uses the engine's asynchronous pipeline creation so newly encountered materials do not stall the page. Native play retains the engine's synchronous pipeline behavior.

On engine 1.53.0 and later, browser play through WebGL 2 compiles a frame's shader programs together and holds that frame until they are linked, blends skinned meshes in one pass, reuses the window pass's depth, and uses a hardware WebGL 2 context when WebGPU's adapter is software.

Host API minor 57 gives the runtime's Options panel Auto and Custom graphics. Browser Auto uses GPU frame timings when WebGPU exposes timestamp queries, and it keeps the current resolution if lowering it fails to improve frame pacing.

## Gentle starts and danger cues

Lessons, the first ten Journey stages and Calm practice carry a rim guard with three charges for the first two minutes: each touch of the outer rim turns the serpent back (a toast and the HUD's remaining-time line say so). Other rounds keep none. In every round the outer rim and the island flush red, brighter and thicker, as the player's head comes within 42 m of them, and the first approach also shows a one-time toast. Results state what ended the run, how far the player got (metres or points, with a ten-segment bar and a percentage), and a "New best!" line when the record improved. Every round shows a steer hint, and a boost hint where boost is allowed, until the player first steers.

The same guard (`rimGuardCharges`) also turns the serpent back from the central island, with its own island tip on results. After a Journey win a "Next stage" button starts the following stage. On touch, one finger steers on the ring; a second finger boosts, and on portrait phones a "Boost pad" under the ring can be held for boost.
