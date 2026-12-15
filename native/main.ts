import { showCursor } from "./cursor.ts";
import { withLanguageRender as __l10nRender } from "./l10n/menu.ts";
// Serpent Ring on the StarHermit engine: the entry module (starhermit.txt
// engine.entry), played natively by the StarHermit client and in browsers by
// the engine's web runtime. The rules (js/rules.js), content (js/content.js)
// and the round (js/session.js: input folded into commands per tick, the
// lesson tracker) are the browser build's, unchanged in effect; this module
// is what js/main.js did around them — the screen flow (title → modes /
// practice / daily / journey / learn / challenge / help → the ring ⇄ pause
// → results), steering by keys, pads, pointer and touch, boost, undo
// (Practice), the results with the records and the score post, and the
// lifecycle (a hidden window pauses the round, as visibilitychange did).
// Screens are drawn by screens.ts (starhermit:ui), the ring by render.ts.
//
// Time is the runtime's fixed steps at the rules' own rate (30 Hz, one rules
// tick a step), so slow frames never change a round and play scripts replay
// exactly; render checks play one step a frame.
import { afterRender, clipboard, frame, levelSettings, onFixedUpdate, onPreferencesChange, onRender, onResume, onStart, onSuspend, onUpdate, preferences, setFixedRate } from "starhermit:engine";
import type { GraphicsLevel, QualityTier } from "starhermit:engine";
import { isKeyDown, onAction, onKey, onPointerButton, onPointerMove, onTouch } from "starhermit:input";
import * as ui from "starhermit:ui";
import { launchContext, onSessionEnded, requestSignIn } from "starhermit:platform";
import { friendChallengeLink, readFriendChallenge } from "../js/friend-challenge.js";
import { Content, Looks, Rules, Session, type DuelOutcome, type GameEvent, type Item, type Rec, type Result, type Round } from "./game.ts";
import * as audio from "./audio.ts";
import { N, S, T } from "./i18n.ts";
import * as platform from "./platform.ts";
import * as render from "./render.ts";
import { drawScreens } from "./screens.ts";
import { applyTokens, initStyles } from "./style.ts";

export type Screen = "title" | "modes" | "practice" | "daily" | "journey" | "learn" | "challenge" | "help" | "play" | "pause" | "results";
export interface ResultsView {
  lessonDone: boolean; res: Result; rec: Rec | null; reason: string | null;
  lb: platform.Posted | "posting" | null;
  /** A same-device Duel's outcome (no records, score post or share). */
  duel?: DuelOutcome;
}

export const app = {
  screen: "title" as Screen,
  openedFrame: 0,
  focusNext: null as string | null,
  helpReturn: "title" as Screen,
  round: null as Round | null,
  results: null as ResultsView | null,
  dailyItem: null as Item | null,
  monthlyItem: null as Item | null,
  friendChallenge: null as Item | null,
  hasSteered: false,
  rimRecovery: false,
  /** The Practice room and tactic style chosen before the run. */
  practiceRoom: "classic",
  practiceStyle: "standard",
  /** A finger has touched the screen: hints name touch controls. */
  touched: false,
};
let clockMs = 0;
const now = (): number => clockMs / 1000;
export const fresh = (): boolean => frame().frame !== app.openedFrame;

// ------------------------------------------------------------------ helpers
const spoken: string[] = [];
/** The live regions (objective, progress, results): one announcement a frame, joined. */
export function announce(text: string): void { if (text) spoken.push(text); }
function flushAnnouncements(): void {
  if (!spoken.length) return;
  const text = spoken.splice(0).join(" ").slice(0, 500);
  try { ui.announce(text, { politeness: "polite" }); } catch { /* busy */ }
}
export function toast(text: string, seconds = 3.2): void {
  // the engine's bottom stack of 3 (.sr-toast's look); a press still reaches what is under it
  ui.toast!(text, { duration: seconds, style: ["toast", "toast-text"], dismissible: false });
}
/** A widget's press, run once the frame's UI is built (state changes mid-build would break later widgets). */
export function later(fn: () => void): void { afterRender(fn); }

// ------------------------------------------------------------------ names (main.js itemName / itemBrief)
export function itemName(item: Item): string {
  if ((item.kind === "daily" || item.kind === "monthly") && item.dayKey) return T("{name} — {day}", { name: T(item.baseName || item.name), day: item.dayKey });
  if (item.kind === "practice" && item.difficulty) return T("Practice — {name}", { name: T(item.difficulty) });
  return T(item.name);
}
export const itemBrief = (item: Item): string => (item.brief ? T(item.brief) : "");
export const themeOf = (item: Item): ReturnType<typeof Content.themeById> => Content.themeById(item.theme);

// ------------------------------------------------------------------ screens
export function open(s: Screen, focus: string | null = null): void {
  app.screen = s;
  app.openedFrame = frame().frame;
  app.focusNext = focus ?? firstFocus(s);
  ui.setFocus(null);
}
function firstFocus(s: Screen): string | null {
  switch (s) {
    case "title": return "btn-play";
    case "modes": return "mode-practice";
    case "practice": return "diff-0";
    case "daily": return "btn-play-daily";
    case "journey": return "stage-0";
    case "learn": return "lesson-0";
    case "challenge": return "chal-0";
    case "help": return "btn-help-close";
    case "pause": return "btn-resume";
    case "results": return "btn-retry";
    default: return null;
  }
}
export function showTitle(): void {
  app.round = null;
  app.results = null;
  render.resetFx();
  open("title");
}
export function showHelp(): void {
  if (app.screen === "play") { pause(); }
  app.helpReturn = app.screen === "help" ? app.helpReturn : app.screen;
  open("help");
}
export function closeHelp(): void { open(app.helpReturn === "help" ? "title" : app.helpReturn); }
export function showDaily(): void {
  app.dailyItem = Content.dailyContent(Rules.dailyKey(new Date(platform.nowMs())));
  open("daily");
}
export function startDaily(): void {
  startLevel(Content.dailyContent(Rules.dailyKey(new Date(platform.nowMs()))));
}
export function startPractice(i: number): void {
  const d = Content.PRACTICE_DIFFICULTIES[i];
  const style = platform.styleUnlocked(app.practiceStyle) ? app.practiceStyle : "standard";
  const item = d && Content.practiceContent(d.id, app.practiceRoom, style);
  if (item) startLevel(item);
}
export function startDuel(): void { startLevel(Content.DUEL); }
export function setRoom(id: string): void { app.practiceRoom = id; }
export function setStyle(id: string): void { if (platform.styleUnlocked(id)) app.practiceStyle = id; }

// ------------------------------------------------------------------ the round
const held = { left: false, right: false, last: 0, boostKey: false, boostPointer: false, left2: false, right2: false, last2: 0, boostKey2: false, boostTouch: [false, false] };
/** Duel fingers: the seat (0 left half of the ring, 1 right half) each finger id steers. */
const fingers = new Map<number, number>();
let lastSpoken = "";
let newBest = false;
/** The rim / island warning is given once a round, when the serpent first comes close. */
let warnedEdge = false;
export function startLevel(item: Item): void {
  app.round = Session.createRound(item);
  app.results = null;
  app.hasSteered = false;
  app.rimRecovery = false;
  lastSpoken = "";
  warnedEdge = false;
  render.resetFx();
  held.boostPointer = false;
  held.boostTouch = [false, false];
  fingers.clear();
  zoneFingers.clear();
  open("play", null);
  app.focusNext = null;
  announce(`${itemName(item)}. ${itemBrief(item)}`);
}
export function human(): ReturnType<typeof Session.human> { return app.round ? Session.human(app.round) : undefined; }
export function pause(): void {
  if (!app.round || app.round.over || app.screen !== "play") return;
  open("pause");
}
export function resume(): void {
  if (!app.round) { showTitle(); return; }
  open("play", null);
  app.focusNext = null;
}
export function currentMonthly(): Item {
  const key = Content.monthlyKey(new Date(platform.nowMs()));
  const current = app.monthlyItem;
  if (current?.dayKey === key) return current;
  return (app.monthlyItem = Content.monthlyContent(key));
}

export function retry(): void {
  const item = app.round?.item;
  if (item) startLevel(item.kind === "monthly" && item.friendScore === undefined ? currentMonthly() : item);
}
/** The Journey stage after the one just won, if any. */
export function nextStage(): Item | null {
  const item = app.round?.item;
  if (!item || item.kind !== "journey" || !app.results?.res.goalMet) return null;
  return Content.JOURNEY.find((j) => j.index === (item.index ?? 0) + 1) ?? null;
}
export function playNext(): void { const next = nextStage(); if (next) startLevel(next); }
export function undo(): void {
  const r = app.round;
  if (!r || r.over || app.screen !== "play") return;
  Session.undo(r);
}

/** Acknowledge simulation events with sound (main.js sonify): eating and boosting only for the player's own serpent; deaths anywhere. */
function sonify(events: GameEvent[]): void {
  if (!events.length) return;
  const me = human();
  const seated = new Set(app.round ? Session.seats(app.round).map((seat) => seat.serpent.id) : []);
  const played = new Set<string>();
  let bonus = 0;
  for (const e of events) {
    let kind: audio.Sfx | null = null;
    if ((e.type === "eat" || e.type === "boost-start") && me && e.serpent === me.id) kind = e.type;
    else if (e.type === "powerup" && me && e.serpent === me.id) {
      const message = e.kind === "reach" ? T("Wide reach collected.") : T("Quick turn collected.");
      toast(message, 1.2);
      announce(message);
      kind = "boost-start";
    }
    else if (e.type === "rim-guard" && me && e.serpent === me.id) {
      app.rimRecovery = true;
      const message = T("Rim guard saved you.");
      toast(message, 2.2);
      announce(message);
      kind = "boost-start";
    } else if (e.type === "coil" && seated.has(e.serpent ?? "")) {
      const message = e.boss ? T("Warden toppled! Its motes spill out.") : T("Coil! +{mass} mass", { mass: e.mass ?? 0 });
      toast(message, 2.4);
      announce(message);
      kind = "boost-start";
    } else if (e.type === "death") kind = "death";
    if (kind === "eat") bonus += e.bonus ?? 0;
    if (!kind || played.has(kind)) continue;
    played.add(kind);
    audio.play(kind);
  }
  if (bonus) toast(T("Boost catch +{points}", { points: bonus }), 1.4);
}

const goalType = (goal: unknown): string => (goal as { type?: string } | null)?.type ?? "";
/** The current objective, score progress and any challenge-specific tally. */
export function hudLines(): { objective: string; progress: string; tally?: string } {
  const r = app.round!;
  const me = human();
  const objective = itemName(r.item) + (r.item.brief ? " — " + itemBrief(r.item) : "");
  if (r.item.kind === "duel") {
    const [a, b] = Session.duelOutcome(r).rows;
    return {
      objective,
      progress: T("Player 1 {a} · Player 2 {b}", { a: a?.total ?? 0, b: b?.total ?? 0 }),
      tally: T("Player 1: A / D and W, or a finger on the left half. Player 2: J / L and I, or the right half."),
    };
  }
  const L = r.lesson;
  if (L && me) {
    const steps = r.item.steps!;
    const progress = !me.alive ? T("Down — press Play again to retry the lesson.")
      : L.done ? T("Lesson complete.")
      : T("Step {n} / {total} — {text}", { n: L.index + 1, total: steps.length, text: T(steps[L.index]!.text) });
    return { objective, progress };
  }
  const st = me && Rules.getGoalStatus(r.state, me.id);
  if (st && st.goal && me) {
    const tally: string[] = [];
    if (r.item.friendScore !== undefined) tally.push(T("Friend target: {score}", { score: r.item.friendScore }));
    if (r.state.ruleset.boss) tally.push(T("Loop your body around the Warden to topple it."));
    else if (r.state.ruleset.mechanics.coil) tally.push(T("Loop your body around a smaller rival to coil it."));
    if (r.item.kind === "practice" && r.item.room && r.item.style) {
      const room = Content.PRACTICE_ROOMS.find((x) => x.id === r.item.room), tactic = Content.TACTICS.find((x) => x.id === r.item.style);
      if (room && tactic && (room.id !== "classic" || tactic.id !== "standard")) tally.push(T("Room: {room} · Style: {style}", { room: T(room.name), style: T(tactic.name) }));
    }
    if ((r.state.ruleset.motes?.fleeEvery ?? 0) > 0) tally.push(`${T("Boost catches")} ${me.score.boostCatches ?? 0}`);
    if (!app.hasSteered) {
      tally.push(T("Point or drag on the ring to steer."));
      if (r.state.ruleset.mechanics.boost) tally.push(app.touched ? (boostZone.width > 0 ? T("Hold the boost pad below to boost.") : T("Hold a second finger on the ring to boost.")) : T("Press and hold on the ring to boost."));
    }
    const guardLeft = (r.state.ruleset.arena.rimGuardTicks ?? 0) - r.state.tick;
    if (guardLeft > 0 && !me.rimGuardUsed) tally.push(T("Rim guard: {n}s", { n: Math.ceil(guardLeft / Rules.TICK_RATE) }));
    if (app.rimRecovery) {
      const octant = Math.round(me.heading * 8 / Rules.HEADING_MAX) % 8;
      const direction = ["→", "↗", "↑", "↖", "←", "↙", "↓", "↘"][octant]!;
      tally.push(T("Heading {arrow}", { arrow: direction }));
    }
    const reachLeft = (me.powerups?.reach ?? 0) - r.state.tick;
    const turnLeft = (me.powerups?.turn ?? 0) - r.state.tick;
    if (reachLeft > 0) tally.push(T("Wide reach: {n}s", { n: Math.ceil(reachLeft / Rules.TICK_RATE) }));
    if (turnLeft > 0) tally.push(T("Quick turn: {n}s", { n: Math.ceil(turnLeft / Rules.TICK_RATE) }));
    return {
      objective,
      tally: tally.join(" · ") || undefined,
      progress: me.alive
        ? (goalType(st.goal) === "reach-length"
          ? T("Goal {current} / {target} m · length {len} m", { current: Session.meters(Math.min(st.current, st.target)), target: Session.meters(st.target), len: Session.meters(Rules.trailLength(r.state.ruleset, me)) })
          : T("Goal {current} / {target} · length {len} m", { current: Math.min(st.current, st.target), target: st.target, len: Session.meters(Rules.trailLength(r.state.ruleset, me)) }))
        : T("Down — watch the rim, island and thorns."),
    };
  }
  return { objective, progress: me && me.alive ? T("Glide on.") : T("Down.") };
}

function finishIfTerminal(): void {
  const r = app.round;
  if (!r || r.over || !Session.finished(r)) return;
  r.over = true;
  const lessonDone = !!(r.lesson && r.lesson.done);
  const res = Rules.makeResult(r.state, human(), "local");
  const before = platform.record(r.item.id)?.best ?? 0;
  const rec = r.item.friendScore === undefined && r.item.kind !== "duel" ? platform.recordResult(r.item, res) : null;
  newBest = !!rec && before > 0 && res.total > before;
  const view: ResultsView = { lessonDone, res, rec, reason: r.state.terminal ? r.state.terminal.reason : null, lb: null };
  if (r.item.kind === "duel") view.duel = Session.duelOutcome(r);
  app.results = view;
  open("results");
  announce(resultsHeadline());
  // Signed in: post a ranked round (Daily Challenge, Challenges) to the high-score board (score-script.js).
  const ranked = r.item.kind === "daily" || r.item.kind === "challenge";
  if (ranked && r.item.friendScore === undefined && platform.signedIn()) {
    view.lb = "posting";
    void platform.postScore(Math.max(0, res.total)).then((p) => { view.lb = p; });
  }
}
/** Why the round ended and how far the player got: shown under the results so a death is never a mystery. */
export function endLines(): string[] {
  const r = app.round, me = human(), v = app.results;
  const out: string[] = [];
  if (!r || !me || !v || v.duel || v.lessonDone) return out;
  if (!me.alive) {
    const arena = r.state.arena;
    const atRim = Math.hypot(me.x, me.y) > (arena.outer + arena.inner) / 2;
    const why = me.deathCause === "wall" ? (atRim ? T("You hit the outer rim.") : T("You hit the central island."))
      : me.deathCause === "thorn" ? T("You hit a thorn.")
      : me.deathCause === "serpent" ? T("You ran into another serpent.")
      : me.deathCause === "coil" ? T("You were coiled.") : "";
    if (why) out.push(why);
    const tip = me.deathCause === "wall" ? (atRim ? T("Tip: aim along the ring, not at a spot; the red glow warns you.") : T("Tip: circle the island at a distance; never aim at its centre."))
      : me.deathCause === "thorn" ? T("Tip: thorns grow as you near them; steer wide around them.")
      : me.deathCause === "serpent" ? T("Tip: cross behind a rival's head, never in front of it.")
      : me.deathCause === "coil" ? T("Tip: leave a rival's loop before it closes; boost to break out.") : "";
    if (tip) out.push(tip);
  }
  if (newBest) out.push(T("New best!"));
  const st = Rules.getGoalStatus(r.state, me.id);
  const goal = st?.goal as { type: string } | null | undefined;
  if (st && goal && !v.res.goalMet && st.current > 0) {
    if (goal.type === "reach-length") out.push(T("You reached {current} of {target} m.", { current: Session.meters(st.current), target: Session.meters(st.target) }));
    else if (goal.type === "score") out.push(T("You reached {current} of {target} points.", { current: st.current, target: st.target }));
    const filled = Math.max(0, Math.min(10, Math.round((10 * st.current) / Math.max(1, st.target))));
    out.push(`${"▰".repeat(filled)}${"▱".repeat(10 - filled)} ${Math.min(99, Math.floor((100 * st.current) / Math.max(1, st.target)))}%`);
  }
  return out;
}
export function resultsHeadline(): string {
  const v = app.results;
  if (!v) return "";
  if (v.duel) return v.duel.winner === "p1" ? T("Player 1 wins!") : v.duel.winner === "p2" ? T("Player 2 wins!") : T("A draw!");
  const target = app.round?.item.friendScore;
  if (target !== undefined && v.res.total >= target) return T("Goal complete!");
  return v.lessonDone ? T("Lesson complete!") : v.res.goalMet ? T("Goal complete!") : T("Ring claimed you.");
}
export function lbLine(): string | null {
  const lb = app.results?.lb;
  if (!lb) return null;
  if (lb === "posting") return S("leaderboardPosting");
  return !lb.posted ? S("leaderboardNotPosted") : lb.rank ? S("leaderboardRank", { rank: lb.rank }) : S("leaderboardPosted");
}
export const BREAKDOWN: Record<string, string> = {
  motes: N("Motes gathered"), boostCatches: N("Boost catches"), mass: N("Mass consumed"), peak: N("Peak length"),
  survival: N("Survival"), eliminations: N("Eliminations"), goal: N("Objective"),
};
/** The Duel's seats (the keys are in the translation tables). */
export const PLAYER_NAMES: Record<string, string> = { p1: N("Player 1"), p2: N("Player 2") };
export const END_REASONS: Record<string, string> = {
  "goal-reached": N("goal reached"), "last-standing": N("last one standing"), "time-up": N("time up"),
  conceded: N("conceded"), collision: N("collision"),
};

// ------------------------------------------------------------------ account
export function signIn(): void { void requestSignIn().catch(() => undefined); }
export function invite(): void {
  const link = platform.inviteLink();
  if (!link) return;
  try { clipboard.writeText(link); toast(S("inviteCopied")); } catch { toast(S("inviteLink", { link }), 8); }
}

export function shareScore(): void {
  const item = app.round?.item, result = app.results?.res;
  if (!item || !result) return;
  const link = friendChallengeLink(item.id, result.total);
  if (!link) return;
  try { clipboard.writeText(link); toast(T("Score challenge link copied.")); }
  catch { toast(S("inviteLink", { link }), 8); }
}

// ------------------------------------------------------------------ keys and pads (main.js keydown / keyup)
onAction((e) => {
  const a = e.action;
  if (a === "steer_left") { held.left = e.pressed; if (e.pressed) held.last = 1; }
  else if (a === "steer_right") { held.right = e.pressed; if (e.pressed) held.last = -1; }
  else if (a === "boost") held.boostKey = e.pressed;
  else if (a === "p2_left") { held.left2 = e.pressed; if (e.pressed) held.last2 = 1; }
  else if (a === "p2_right") { held.right2 = e.pressed; if (e.pressed) held.last2 = -1; }
  else if (a === "p2_boost") held.boostKey2 = e.pressed;
  if (!e.pressed || ui.capturingKeys()) return;
  if (a === "pause") {
    if (app.screen === "play" && fresh()) later(pause);
    else if (app.screen === "pause" && fresh()) later(resume);
    else if (app.screen === "help" && fresh()) later(closeHelp);
    return;
  }
  if (a === "undo" && app.screen === "play") later(undo);
  // steering and boost keys are the round's, not UI focus navigation
  if (app.screen === "play" && (a === "steer_left" || a === "steer_right" || a === "boost" || a === "p2_left" || a === "p2_right" || a === "p2_boost")) ui.setFocus(null);
});
onKey((e) => {
  // Ctrl+Z undoes too (Practice)
  if (e.pressed && !e.repeat && e.code === "KeyZ" && (isKeyDown("ControlLeft") || isKeyDown("ControlRight") || isKeyDown("MetaLeft") || isKeyDown("MetaRight")) && app.screen === "play") later(undo);
});
/** Headings increase counter-clockwise in the y-up world: positive turns left. */
function steerDir(): number {
  if (held.left && held.right) return held.last;
  return held.left ? 1 : held.right ? -1 : 0;
}

function steerDir2(): number {
  if (held.left2 && held.right2) return held.last2;
  return held.left2 ? 1 : held.right2 ? -1 : 0;
}

// ------------------------------------------------------------------ pointer and touch on the ring (main.js bindPointer)
/** The playfield's rectangle in window pixels, set by screens.ts as it lays out. */
export const field: render.Rect = { x: 0, y: 0, width: 0, height: 0 };
const inField = (x: number, y: number): boolean => field.width > 0 && x >= field.x && y >= field.y && x <= field.x + field.width && y <= field.y + field.height;
let lastTouch = -1e9;
let steering = false;
/** The portrait phone's boost pad (set by screens.ts as it lays out; width 0 when none): a finger on it boosts. */
export const boostZone: render.Rect = { x: 0, y: 0, width: 0, height: 0 };
const zoneFingers = new Set<number>();
const inZone = (x: number, y: number): boolean => boostZone.width > 0 && x >= boostZone.x && y >= boostZone.y && x <= boostZone.x + boostZone.width && y <= boostZone.y + boostZone.height;
/** Aim at the pointer about the arena centre (a dead zone of 8 CSS px). */
function steerSeat(seat: number, x: number, y: number): void {
  const r = app.round;
  if (!r || r.over || app.screen !== "play") return;
  const dx = (x - (field.x + field.width / 2)) / frame().scale;
  const dy = (y - (field.y + field.height / 2)) / frame().scale;
  if (dx * dx + dy * dy < 64) return;
  if (seat === 0) {
    app.hasSteered = true;
    if ((human()?.rimGuardRecoverUntil ?? 0) <= r.state.tick) app.rimRecovery = false;
  }
  Session.aim(r, Math.atan2(-dy, dx), seat);
}
const pointerSteer = (x: number, y: number): void => steerSeat(0, x, y);
/** A Duel finger steers the seat of the ring half it landed on, and boosts while it is down. */
function duelTouch(e: { id: number; phase: string; x: number; y: number }): void {
  if (e.phase === "start") {
    if (!inField(e.x, e.y) || app.screen !== "play") return;
    const seat = e.x < field.x + field.width / 2 ? 0 : 1;
    if ([...fingers.values()].includes(seat)) return;
    fingers.set(e.id, seat);
    held.boostTouch[seat] = true;
    steerSeat(seat, e.x, e.y);
    return;
  }
  const seat = fingers.get(e.id);
  if (seat === undefined) return;
  if (e.phase === "move") steerSeat(seat, e.x, e.y);
  else { fingers.delete(e.id); held.boostTouch[seat] = false; }
}
onPointerMove((x, y) => {
  if (now() - lastTouch < 0.6 || !inField(x, y)) return;
  pointerSteer(x, y);
});
onPointerButton((e) => {
  if (e.button !== 0 || now() - lastTouch < 0.6) return;
  if (e.pressed && inField(e.x, e.y) && app.screen === "play") { held.boostPointer = true; pointerSteer(e.x, e.y); }
  else if (!e.pressed) held.boostPointer = false;
});
onTouch((e) => {
  lastTouch = now();
  if (e.control) return;
  if (app.round?.item.kind === "duel") { duelTouch(e); return; }
  // One finger steers only; a second finger held on the ring boosts (the cost of boosting is the player's choice).
  app.touched = true;
  if (e.phase === "start" && app.screen === "play" && inZone(e.x, e.y)) { zoneFingers.add(e.id); held.boostPointer = true; return; }
  if (zoneFingers.has(e.id)) {
    if (e.phase === "end" || e.phase === "cancel") { zoneFingers.delete(e.id); if (!zoneFingers.size) held.boostPointer = false; }
    return;
  }
  if (e.phase === "start") {
    if (!inField(e.x, e.y) || app.screen !== "play") return;
    if (e.primary) { steering = true; pointerSteer(e.x, e.y); } else held.boostPointer = true;
  } else if (e.phase === "move") { if (e.primary && steering) pointerSteer(e.x, e.y); }
  else if (e.primary) { steering = false; held.boostPointer = false; } else held.boostPointer = false;
});

// ------------------------------------------------------------------ the clock: one rules tick a fixed step
let hidden = false;
onFixedUpdate(() => {
  if (hidden) return;
  clockMs += 1000 / Rules.TICK_RATE;
  const r = app.round;
  if (!r || r.over || app.screen !== "play") return;
  r.steerDir = steerDir();
  if (r.steerDir) {
    app.hasSteered = true;
    if ((human()?.rimGuardRecoverUntil ?? 0) <= r.state.tick) app.rimRecovery = false;
  }
  r.boostWanted = held.boostKey || held.boostPointer || !!held.boostTouch[0];
  if (r.p2) { r.p2.steerDir = steerDir2(); r.p2.boostWanted = held.boostKey2 || !!held.boostTouch[1]; }
  const events = Session.tick(r);
  warnNearEdge(r);
  sonify(events);
  render.fxEvents(events, r.state, themeOf(r.item));
  finishIfTerminal();
});

/** A kind word before the edge ends a first-timer's run: the rim and the island are fatal, and nothing else said so. */
function warnNearEdge(r: Round): void {
  const me = human();
  if (warnedEdge || !me || !me.alive || r.item.kind === "duel") return;
  const dist = Math.hypot(me.x, me.y), arena = r.state.arena;
  const toRim = arena.outer - dist, toIsland = arena.inner > 0 ? dist - arena.inner : Infinity;
  if (toRim > 3400 && toIsland > 3400) return;
  warnedEdge = true;
  const message = toRim <= toIsland ? T("Careful: the rim ends your glide.") : T("Careful: the island ends your glide.");
  toast(message, 2.6);
  announce(message);
}

// ------------------------------------------------------------------ boot and lifecycle
let lookKey = "";
/** The level each tier's budgets were tuned at: the particle budgets scale by the level's particles against it. */
const TIER_ANCHOR: Record<QualityTier, GraphicsLevel> = { low: "quantum", balanced: "molecular", high: "terrestrial", ultra: "galactic" };
function applyLook(): void {
  const level = frame().level;
  if (level === lookKey) return;
  lookKey = level;
  const s = levelSettings(level);
  render.setLook(Looks.lookFor(s.quality, s.particles / levelSettings(TIER_ANCHOR[s.quality]).particles));
}
onStart(() => {
  showCursor();
  setFixedRate(Rules.TICK_RATE);
  initStyles();
  platform.initPlatform();
  audio.loadSfx();
  render.setReducedMotion(preferences().reducedMotion);
  applyLook();
  app.friendChallenge = readFriendChallenge(launchContext()?.params?.friend) as Item | null;
  open("title", app.friendChallenge ? "btn-friend-challenge" : null);
});
onPreferencesChange((p) => render.setReducedMotion(p.reducedMotion));
onSessionEnded(() => toast(S("signedOut")));
onSuspend(() => {
  hidden = true;
  // backgrounding pauses the round (main.js visibilitychange)
  if (app.screen === "play" && app.round && !app.round.over) pause();
  platform.flush();
});
onResume(() => { hidden = false; });

export let frameDt = 0;
onUpdate((dt) => {
  frameDt = dt;
  applyLook();
  applyTokens(ui.preferences().highContrast);
});
onRender(__l10nRender(() => {
  drawScreens();
  if (app.screen === "play" && app.round) {
    // the progress line is a live region: speak it when the lesson step or the player's fate changes
    const r = app.round, me = human();
    const key = `${r.lesson ? `${r.lesson.index}:${r.lesson.done}` : ""}|${me?.alive}`;
    if (key !== lastSpoken) announce(hudLines().progress);
    lastSpoken = key;
  }
  flushAnnouncements();
}));
export { now };

// localization-runtime:menu
import { installLanguageMenu as __installLanguageMenu } from "./l10n/menu.ts";
__installLanguageMenu(false);
