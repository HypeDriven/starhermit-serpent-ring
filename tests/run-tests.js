/**
 * Serpent Ring — test runner (node tests/run-tests.js / npm test).
 */
import { JOURNEY, CHALLENGES, LESSONS, contentById, practiceContent, DUEL, validateAllContent, dailyContent, monthlyContent, monthlyKey } from '../js/content.js';
import {
  createGame, defaultRuleset, step, applyCommand, getLegalActions, hashState,
  makeResult, getResults, scoreBreakdown, totalScore, seedFromString, cloneState, HEADING_MAX, TICK_RATE, angleToHeading,
  makeReplay, finalizeReplay, verifyReplay,
} from '../js/rules.js';
import { LESSON_CHECKS, createRound, tick, finished, human, aim, seats, duelOutcome, undo as undoRound } from '../js/session.js';
import * as look from '../js/look.js';
import * as progress from '../js/progress.js';
import { friendChallengeLink, readFriendChallenge } from '../js/friend-challenge.js';

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log('ok   - ' + name);
  } catch (err) {
    failed++;
    console.error('FAIL - ' + name + ': ' + err.message);
  }
}

const game = (over = {}, seed = seedFromString('test')) =>
  createGame({ seed, ruleset: defaultRuleset(over), modeId: 'test' });

await t('journey has 40 stages', () => check(JOURNEY.length === 40));
await t('challenges present', () => check(CHALLENGES.length >= 6));
await t('monthly rings rotate at UTC month boundaries with a distinct seed, balance and local record ID', () => {
  const before = monthlyKey(new Date('2026-12-31T23:59:59Z'));
  const after = monthlyKey(new Date('2027-01-01T00:00:00Z'));
  check(before === '2026-12' && after === '2027-01');
  const lowCost = monthlyContent(before), doublePoints = monthlyContent(after);
  check(lowCost.seed !== doublePoints.seed && lowCost.id !== doublePoints.id);
  check(lowCost.kind === 'monthly' && !lowCost.ranked && !doublePoints.ranked);
  check(lowCost.ruleset.serpent.boostDrainInterval === 12 && lowCost.ruleset.scoring.mote === 10);
  check(doublePoints.ruleset.serpent.boostDrainInterval === 6 && doublePoints.ruleset.scoring.mote === 20);
  check(JSON.stringify(contentById(lowCost.id)) === JSON.stringify(lowCost));
  check(contentById('monthly-2026-13') === null);
});
await t('score challenge links reproduce the same seed and rules for signed-out friends', () => {
  for (const id of ['ch-runaway-motes', 'practice-calm', 'daily-2026-02-28', 'monthly-2026-12']) {
    const original = contentById(id);
    const link = friendChallengeLink(id, 1234);
    check(!!link);
    const payload = new URLSearchParams(new URL(link).hash.slice(1)).get('p.friend');
    const opened = readFriendChallenge(payload);
    check(opened?.friendScore === 1234);
    check(opened.seed === original.seed);
    check(JSON.stringify(opened.ruleset) === JSON.stringify(original.ruleset));
  }
  for (const payload of ['2.ch-runaway-motes.10', '1.learn-boost.10', '1.daily-2026-02-30.10',
    '1.monthly-2026-13.10', '1.ch-runaway-motes.0', '1.ch-runaway-motes.99999999', '1.practice-bogus.10', '1.none.10']) {
    check(readFriendChallenge(payload) === null, payload);
  }
});
await t('ringed motes flee and award extra points only during boost', () => {
  const state = game({ bots: { count: 0 }, motes: { target: 0, fleeEvery: 6 } });
  const player = state.serpents[0];
  Object.assign(player, { x: 5000, y: 0, heading: 0, targetHeading: 0, mass: 24 });
  state.motes.push({ id: 1, x: 6000, y: 0, v: 2, bloom: false, flee: true });
  const twin = cloneState(state);
  step(state);
  step(twin);
  check(state.motes[0].x > 6000, 'the mote did not retreat');
  check(hashState(state) === hashState(twin), 'the fleeing route was not deterministic');

  state.motes[0].x = player.x + 390;
  const boosted = cloneState(state);
  check(applyCommand(boosted, { id: 1, serpent: player.id, type: 'boost', on: true }).ok, 'boost did not start');
  const normalEat = step(state).find(e => e.type === 'eat');
  const boostEat = step(boosted).find(e => e.type === 'eat');
  check(normalEat && normalEat.bonus === undefined, 'normal catch awarded a boost bonus');
  check(boostEat?.bonus === 10, 'boost catch missed its visible bonus');
  check(totalScore(boosted.ruleset, boosted.serpents[0]) === totalScore(state.ruleset, player) + 10, 'boost catch was not scored');
  check(scoreBreakdown(boosted.ruleset, boosted.serpents[0]).find(row => row.key === 'boostCatches')?.amount === 10);
});
await t('Powerup Grove starts with two distinct pickups within reach of the spawn heading', () => {
  const item = contentById('ch-powerup-grove');
  const round = createRound(item);
  const collected = new Set();
  for (let i = 0; i < 240; i++) {
    for (const event of tick(round)) {
      if (event.type === 'powerup' && event.serpent === human(round).id) collected.add(event.kind);
    }
  }
  check(collected.has('reach') && collected.has('turn'), 'the spawn route should reach both pickups');
  check(!finished(round), 'the ring should leave time to steer with the powerups');
  check(human(round).powerups.turn > round.state.tick, 'quick turn should still be active after eight seconds');
  check(scoreBreakdown(item.ruleset, human(round)).find(row => row.key === 'survival')?.amount === 64);
});
await t('Powerup Grove rim guard turns the player back once and expires', () => {
  const base = { bots: { count: 0 }, motes: { target: 0 }, serpent: { spawnInvuln: 0 } };
  const item = contentById('ch-powerup-grove');
  const round = createRound({ ...item, ruleset: defaultRuleset({ ...base, arena: item.ruleset.arena }) });
  const me = human(round);
  const rim = item.ruleset.arena.outer - round.state.ruleset.serpent.bodyRadius;
  const aimAtRim = () => Object.assign(me, { x: rim - 5, y: 0, heading: 0, targetHeading: 0 });
  aimAtRim();
  me.powerups = { reach: 2 * TICK_RATE };
  const events = tick(round);
  check(events.some(event => event.type === 'rim-guard' && event.serpent === me.id));
  check(me.alive && me.rimGuardUsed && me.x < rim && round.desiredHeading === HEADING_MAX / 2);
  check(rim - me.x >= 24 * round.state.ruleset.serpent.baseSpeed, 'the rebound should give the player room to steer');
  check(me.powerups.reach === round.state.tick + 6 * TICK_RATE && me.powerups.turn === undefined,
    'the rebound should top up active powers without granting uncollected powers');
  check(hashState(round.state) === hashState(cloneState(round.state)), 'the used guard must survive replay cloning');
  aim(round, 0);
  for (let i = 0; i < item.ruleset.arena.rimGuardSteerTicks; i++) tick(round);
  check(me.alive && me.heading === HEADING_MAX / 2 && me.targetHeading === 0,
    'the rebound should carry the head inward while retaining the requested direction');
  tick(round);
  check(me.heading !== HEADING_MAX / 2, 'the requested steering should apply at the end of the rebound');
  aimAtRim();
  tick(round);
  check(finished(round), 'the second rim hit must end the round');

  const expired = game({ ...base, arena: item.ruleset.arena });
  expired.tick = item.ruleset.arena.rimGuardTicks - 1;
  Object.assign(expired.serpents[0], { x: rim - 5, y: 0, heading: 0, targetHeading: 0 });
  check(step(expired).some(event => event.type === 'death' && event.cause === 'wall'), 'expired guard protected a rim hit');
  const inner = game({ ...base, arena: item.ruleset.arena });
  Object.assign(inner.serpents[0], { x: item.ruleset.arena.inner + inner.ruleset.serpent.bodyRadius + 5, y: 0,
    heading: HEADING_MAX / 2, targetHeading: HEADING_MAX / 2 });
  check(step(inner).some(event => event.type === 'death' && event.cause === 'wall'), 'guard must not protect the inner island');
});
await t('powerups change reach and turning temporarily, survive replay cloning, and return to the field', () => {
  const settings = {
    bots: { count: 0 }, motes: { target: 0 },
    powerups: [{ kind: 'reach', x: 5000, y: 0 }, { kind: 'turn', x: 5000, y: 0 }],
  };
  const state = game(settings);
  const ordinary = game({ ...settings, powerups: [] });
  for (const copy of [state, ordinary]) {
    Object.assign(copy.serpents[0], { x: 5000, y: 0, heading: 0, targetHeading: 16000 });
    copy.motes.push({ id: 1, x: 5680, y: 0, v: 2, bloom: false });
  }
  step(state);
  step(ordinary);
  const player = state.serpents[0];
  check(state.motes.length === 0 && ordinary.motes.length === 1, 'wide reach missed the distant mote');
  check(player.heading === ordinary.serpents[0].heading * 2, 'quick turn did not change steering');
  check(player.powerups.reach === 1 + 10 * TICK_RATE && player.powerups.turn === player.powerups.reach);
  check(state.powerups.every(pickup => pickup.readyTick === 1 + 15 * TICK_RATE));
  check(hashState(state) === hashState(cloneState(state)), 'pickup cooldowns and effects must round-trip');

  state.tick = player.powerups.turn - 1;
  Object.assign(player, { x: 5000, y: 0, heading: 0, targetHeading: 16000 });
  state.motes.push({ id: 2, x: 5680, y: 0, v: 2, bloom: false });
  check(!step(state).some(event => event.type === 'powerup'), 'picked-up items returned early');
  check(player.heading === ordinary.serpents[0].heading && state.motes.length === 1, 'benefit did not expire');

  state.tick = state.powerups[0].readyTick - 1;
  Object.assign(player, { x: 5000, y: 0 });
  check(step(state).filter(event => event.type === 'powerup').length === 2, 'both pickups should return');
});
await t('coil score: a body ring eliminates a smaller serpent and pays its mass, only when enabled', () => {
  const build = (mechanics, victimMass = 10, victimOutside = false) => {
    const state = createGame({
      seed: 5, modeId: 'test',
      ruleset: defaultRuleset({ bots: { count: 0 }, motes: { target: 0 }, mechanics, serpent: { spawnInvuln: 0 } }),
      players: [{ id: 'big', name: 'Big', isBot: false }, { id: 'small', name: 'Small', isBot: false }],
    });
    const [big, small] = state.serpents;
    big.mass = 200;
    big.trail = Array.from({ length: 139 }, (_, k) => ({
      x: Math.round(6000 + 1000 * Math.cos(-k * 0.045)), y: Math.round(1000 * Math.sin(-k * 0.045)),
    }));
    big.x = big.trail[0].x; big.y = big.trail[0].y;
    big.heading = big.targetHeading = HEADING_MAX * 3 / 4;
    const cx = victimOutside ? 9000 : 6000;
    small.mass = victimMass;
    small.x = cx; small.y = 0;
    small.heading = small.targetHeading = 0;
    small.trail = Array.from({ length: 45 }, (_, k) => ({ x: cx - k * 4, y: 0 }));
    return state;
  };
  const on = build({ coil: true });
  const events = step(on);
  const [big, small] = on.serpents;
  check(!small.alive && small.deathCause === 'coil', 'the coiled serpent survived');
  check(events.some(e => e.type === 'coil' && e.serpent === 'big' && e.victim === 'small' && e.mass === 10), 'no coil event');
  check(big.alive && big.score.eliminations === 1 && big.mass === 210, 'elimination or mass was not paid');
  check(on.motes.length === 0, 'a coil must not leave motes');
  check(hashState(on) === hashState(cloneState(on)), 'coil state must round-trip');

  const off = build({}); step(off);
  check(off.serpents[1].alive, 'coil fired while disabled');
  const larger = build({ coil: true }, 300); step(larger);
  check(larger.serpents[1].alive, 'a larger serpent was coiled');
  const outside = build({ coil: true }, 10, true); step(outside);
  check(outside.serpents[1].alive, 'a serpent outside the ring was coiled');
});
await t('boss: a scripted giant patrols the ring, never eats, and falls only to a coil, spilling a mote pile', () => {
  const build = () => createGame({
    seed: 9, modeId: 'test',
    ruleset: defaultRuleset({
      bots: { count: 0 }, motes: { target: 0, maxField: 420 }, mechanics: { coil: true }, serpent: { spawnInvuln: 0 },
      goals: [{ type: 'eliminate', value: 1 }], winBy: 'goal', boss: { mass: 0, speedPct: 55 },
    }),
    players: [{ id: 'p1', name: 'You', isBot: false }],
  });
  const patrol = build();
  const boss = patrol.serpents.find((s) => s.boss);
  check(boss && boss.isBot && boss.speedPct === 55, 'no boss was created');
  patrol.motes.push({ id: 1, x: boss.x, y: boss.y, v: 3 });
  for (let i = 0; i < 600; i++) { patrol.serpents[0].alive = true; patrol.serpents[0].x = 0; patrol.serpents[0].y = 9000; step(patrol); }
  const r = Math.hypot(boss.x, boss.y);
  check(boss.alive && boss.mass === 0, 'the boss ate or died on patrol');
  check(r > patrol.arena.inner + 400 && r < patrol.arena.outer - 400, 'the boss left the ring: ' + r);
  check(boss.trail.length === 45, 'the boss length changed: ' + boss.trail.length);

  const state = build();
  const [me, warden] = [state.serpents[0], state.serpents[1]];
  me.mass = 200;
  me.trail = Array.from({ length: 139 }, (_, k) => ({
    x: Math.round(6000 + 1000 * Math.cos(-k * 0.045)), y: Math.round(1000 * Math.sin(-k * 0.045)),
  }));
  me.x = me.trail[0].x; me.y = me.trail[0].y;
  me.heading = me.targetHeading = HEADING_MAX * 3 / 4;
  warden.x = 6000; warden.y = 0; warden.heading = warden.targetHeading = 0;
  warden.trail = Array.from({ length: 45 }, (_, k) => ({ x: 6000 - k * 4, y: 0 }));
  const events = step(state);
  check(!warden.alive && warden.deathCause === 'coil', 'the boss survived the coil');
  const coil = events.find((e) => e.type === 'coil');
  check(coil && coil.boss && coil.mass === 0, 'no boss coil event');
  check(me.mass === 200 && me.score.eliminations === 1, 'the coiler was paid mass instead of a pile');
  check(state.motes.length === 45 && state.motes.every((m) => m.v === 3), 'the boss did not spill its body: ' + state.motes.length);
  check(state.phase === 'terminal' && state.terminal.reason === 'goal-reached', 'toppling the boss did not finish the round');
  check(hashState(state) === hashState(cloneState(state)), 'boss state must round-trip');

  const touch = build();
  const [victim, giant] = touch.serpents;
  victim.invuln = 0; victim.x = giant.trail[10].x; victim.y = giant.trail[10].y;
  step(touch);
  check(touch.serpents[0].alive === false && giant.alive, 'touching the boss must be fatal to the player only');
  check(touch.phase === 'terminal' && touch.terminal.reason === 'collision', 'the Warden crediting itself a kill must not count as the goal: ' + touch.terminal?.reason);
});
await t('bot starting mass and speed are opt-in per ruleset', () => {
  const plain = game({ bots: { count: 1 } });
  check(plain.serpents[1].mass === 0 && !plain.serpents[1].speedPct, 'defaults changed');
  const slow = game({ bots: { count: 1, startingMass: 12, speedPct: 70 }, serpent: { startingMass: 40 } });
  check(slow.serpents[0].mass === 40 && slow.serpents[1].mass === 12 && slow.serpents[1].speedPct === 70, 'bot options not applied');
  const a = slow.serpents[1], x0 = a.x, y0 = a.y;
  slow.serpents[0].alive = false;
  step(slow);
  const moved = Math.hypot(a.x - x0, a.y - y0);
  check(moved > 25 && moved < 32, 'a 70% serpent should move about 29 units a tick: ' + moved);
});
await t('Coil Clash and Warden Ring are authored challenges that enable coils', () => {
  for (const id of ['ch-coil-clash', 'ch-warden']) {
    const c = contentById(id);
    check(c && c.kind === 'challenge' && c.ruleset.mechanics.coil && c.ruleset.goals[0].type === 'eliminate', id + ' is wrong');
  }
  check(contentById('ch-warden').ruleset.boss, 'Warden Ring has no boss');
});
await t('practice rooms and tactic styles: ids round-trip, styles stay visible trade-offs, unlocks follow clears', () => {
  const classic = practiceContent('standard');
  check(classic.id === 'practice-standard' && classic.ruleset.bots.count === 4, 'classic practice changed');
  check(practiceContent('standard', 'quiet').ruleset.bots.count === 2, 'quiet room');
  check(practiceContent('standard', 'crowded').ruleset.bots.count === 9, 'crowded room');
  check(practiceContent('calm', 'crowded').seed !== practiceContent('calm').seed, 'rooms share a seed');
  const hunter = practiceContent('fierce', 'quiet', 'hunter');
  check(hunter.id === 'practice-fierce-quiet-hunter' && contentById(hunter.id).id === hunter.id, 'id did not round-trip');
  check(hunter.ruleset.serpent.boostNum === 19 && hunter.ruleset.serpent.minBoostMass === 30, 'hunter trade-off missing');
  check(practiceContent('standard', 'classic', 'baiter').ruleset.serpent.eatRadius === 560, 'baiter reach');
  check(practiceContent('standard', 'classic', 'builder').ruleset.serpent.massPerTrail === 1.5, 'builder body');
  check(practiceContent('standard', 'nowhere') === null && contentById('practice-standard-hunter-quiet-x') === null, 'bad ids resolve');
  check(contentById('practice-standard-hunter').ruleset.allowUndo, 'practice lost undo');
  const doc = progress.emptyDoc();
  check(progress.styleUnlocked(doc, 'standard') && !['hunter', 'baiter', 'builder'].some((x) => progress.styleUnlocked(doc, x)), 'styles open from the start');
  doc.records.j01 = { plays: 1, wins: 1, best: 1, bestPeak: 1 };
  check(progress.styleUnlocked(doc, 'hunter') && !progress.styleUnlocked(doc, 'baiter'), 'hunter should need one Journey clear');
  doc.records['ch-mote-rush'] = { plays: 1, wins: 0, best: 1, bestPeak: 1 };
  check(!progress.styleUnlocked(doc, 'baiter'), 'a lost challenge unlocked baiter');
  doc.records['ch-mote-rush'].wins = 1;
  check(progress.styleUnlocked(doc, 'baiter') && !progress.styleUnlocked(doc, 'builder'), 'baiter should need one Challenge clear');
  doc.records.j02 = { plays: 1, wins: 1, best: 1, bestPeak: 1 }; doc.records.j03 = { plays: 1, wins: 1, best: 1, bestPeak: 1 };
  check(progress.styleUnlocked(doc, 'builder'), 'builder should need three Journey clears');
});
await t('duel: two human seats steer and boost independently; the survivor wins, else the higher total, else a draw', () => {
  const cur = createRound(DUEL);
  const [a, b] = cur.state.serpents;
  check(!a.isBot && !b.isBot && cur.state.serpents.length === 2 && seats(cur).length === 2, 'a duel has two human serpents');
  check(contentById('duel') === DUEL && DUEL.ruleset.bots.count === 0, 'duel content');
  const h1 = a.targetHeading;
  aim(cur, 2.0, 1);
  tick(cur); // steering commands settle on the next tick
  check(a.targetHeading === h1 && b.targetHeading === angleToHeading(2.0), 'seat 2 steered seat 1 or did not steer');
  a.mass = 100; b.mass = 100;
  cur.p2.boostWanted = true;
  tick(cur);
  check(b.boostOn && !a.boostOn, 'boost did not follow its own seat');
  cur.p2.steerDir = 1;
  const before = cur.p2.desiredHeading;
  tick(cur);
  check(cur.p2.desiredHeading !== before && cur.steerDir === 0, 'left seat 2 key moved the wrong seat');
  check(duelOutcome(cur).rows.length === 2, 'outcome rows');
  // outcome rules
  const out = (alive1, alive2, m1, m2) => {
    const c = createRound(DUEL);
    const [x, y] = c.state.serpents;
    x.alive = alive1; y.alive = alive2; x.score.motes = m1; y.score.motes = m2;
    return duelOutcome(c).winner;
  };
  check(out(true, false, 0, 50) === 'p1' && out(false, true, 50, 0) === 'p2', 'the survivor must win');
  check(out(true, true, 5, 3) === 'p1' && out(true, true, 3, 5) === 'p2' && out(false, false, 4, 9) === 'p2', 'higher total must win');
  check(out(true, true, 4, 4) === null, 'equal totals are a draw');
  // the round ends when one falls
  const c = createRound(DUEL);
  c.state.serpents[1].alive = false;
  tick(c);
  check(finished(c) && c.state.terminal.reason === 'last-standing', 'a duel must end when one serpent falls');
});
await t('lessons present', () => check(LESSONS.length === 5));

// Keep authored lesson checks and the Learn-mode tracker (js/session.js) in step.
await t('every lesson step uses a check the UI implements', () => {
  for (const l of LESSONS) {
    check(Array.isArray(l.steps) && l.steps.length > 0, l.id + ' has no steps');
    for (const s of l.steps) {
      check(LESSON_CHECKS.includes(s.check.type), `${l.id}/${s.id}: unknown check ${s.check.type}`);
      check(s.check.value > 0, `${l.id}/${s.id}: check without value`);
      check(typeof s.text === 'string' && s.text.length > 0, `${l.id}/${s.id}: no instruction text`);
    }
  }
});

await t('all content validates statically', () => {
  const bad = validateAllContent().filter((r) => !r.ok);
  check(bad.length === 0, JSON.stringify(bad));
  const daily = dailyContent();
  check(daily.ruleset.goals.length > 0, 'daily has no goal');
});

await t('simulation is deterministic for a seed', () => {
  const a = game({ bots: { count: 3 } });
  const b = game({ bots: { count: 3 } });
  for (let i = 0; i < 200; i++) { step(a); step(b); }
  check(hashState(a) === hashState(b), 'identical seeds diverged');
});

await t('serialization round-trips without changing the hash', () => {
  const a = game({ bots: { count: 2 } });
  for (let i = 0; i < 50; i++) step(a);
  check(hashState(cloneState(a)) === hashState(a), 'clone diverged');
});

await t('serpents grow by eating and the trail follows mass', () => {
  const s0 = game({ bots: { count: 0 } });
  const me = s0.serpents[0];
  const before = me.trail.length;
  for (let i = 0; i < 300; i++) step(s0);
  check(me.score.motes > 0, 'nothing was eaten in 10 s');
  check(me.trail.length > before, 'trail did not grow with mass');
});

await t('boost is illegal without mass and legal with it', () => {
  const s0 = game({ bots: { count: 0 } });
  const me = s0.serpents[0];
  check(!getLegalActions(s0, me.id).boost.valid, 'boost allowed at zero mass');
  const rejected = applyCommand(s0, { id: 'x1', serpent: me.id, type: 'boost', on: true });
  check(!rejected.ok && rejected.reason === 'insufficient-mass', 'wrong rejection reason');
  check(me.invalidActions === 1, 'invalid action not counted');
  me.mass = 100;
  check(getLegalActions(s0, me.id).boost.valid, 'boost still refused with mass');
  check(applyCommand(s0, { id: 'x2', serpent: me.id, type: 'boost', on: true }).ok);
  step(s0);
  check(me.boostOn, 'boost did not engage');
});

await t('malformed and out-of-range commands are rejected', () => {
  const s0 = game({ bots: { count: 0 } });
  const me = s0.serpents[0];
  check(!applyCommand(s0, { serpent: me.id, type: 'steer', heading: HEADING_MAX }).ok, 'heading bound not enforced');
  check(!applyCommand(s0, { serpent: me.id, type: 'steer', heading: NaN }).ok, 'NaN heading accepted');
  check(!applyCommand(s0, { serpent: 'nobody', type: 'steer', heading: 0 }).ok, 'unknown serpent accepted');
  check(!applyCommand(s0, { serpent: me.id, type: 'fly' }).ok, 'unknown command accepted');
  const dup = { id: 'dup', serpent: me.id, type: 'steer', heading: 100 };
  check(applyCommand(s0, dup).ok, 'first command rejected');
  check(!applyCommand(s0, dup).ok, 'duplicate id accepted');
});

await t('hitting either wall ends a solo round without a drop', () => {
  for (const inner of [false, true]) {
    const state = game({ bots: { count: 0 }, motes: { target: 0 } });
    const me = state.serpents[0];
    me.invuln = 0;
    me.x = inner ? state.arena.inner + 10 : state.arena.outer - 10;
    me.y = 0;
    const events = step(state);
    check(events.some((e) => e.type === 'death' && e.cause === 'wall'), 'missing wall death');
    check(state.terminal?.reason === 'collision', 'round did not end by collision');
    check(state.moteSeq === 0, 'wall death spawned motes');
  }
});

await t('non-wall deaths still leave motes', () => {
  const state = game({ bots: { count: 0 }, motes: { target: 0 } });
  const me = state.serpents[0];
  me.invuln = 0;
  state.arena.thorns.push({ x: me.x, y: me.y, r: 450 });
  const events = step(state);
  check(events.some((e) => e.type === 'death' && e.cause === 'thorn'), 'missing thorn death');
  check(state.motes.length > 0, 'thorn death left no motes');
});

await t('legacy wall deaths retain their replay drops and hashes', () => {
  const oldRules = defaultRuleset({ bots: { count: 0 }, motes: { target: 0 } });
  delete oldRules.motes.wallDrops;
  const state = createGame({ seed: 37, ruleset: oldRules });
  const replay = makeReplay(state);
  while (state.phase === 'active' && state.tick < 500) step(state);
  check(state.serpents[0].deathCause === 'wall' && state.motes.length > 0, 'legacy wall drop lost');
  check(verifyReplay(finalizeReplay(replay, state)).ok, 'legacy replay failed to verify');
});

await t('undo is legal only where the ruleset permits and rewinds state', () => {
  // Ranked-style ruleset: the query must refuse, and the command must agree.
  const s0 = game({ bots: { count: 0 }, allowUndo: false });
  const me = s0.serpents[0];
  check(!getLegalActions(s0, me.id).undo.valid, 'undo allowed without allowUndo');
  const refused = applyCommand(s0, { id: 'u0', serpent: me.id, type: 'undo' });
  check(!refused.ok && refused.reason === 'undo-not-permitted', 'wrong refusal reason');

  // Practice-style ruleset: undo rewinds position, mass and score.
  const s1 = game({ bots: { count: 0 }, allowUndo: true });
  const p1 = s1.serpents[0];
  for (let i = 0; i < 40; i++) step(s1);
  check(getLegalActions(s1, p1.id).undo.valid, 'undo refused in practice');
  const before = { x: p1.x, y: p1.y, motes: p1.score.motes, trail: p1.trail.length };
  for (let i = 0; i < 10; i++) step(s1);
  const accepted = applyCommand(s1, { id: 'u1', serpent: p1.id, type: 'undo' });
  check(accepted.ok, 'undo command rejected in practice');
  const events = step(s1);
  check(events.some((e) => e.type === 'undo' && e.serpent === p1.id), 'undo event not emitted');
  check(p1.x !== before.x || p1.y !== before.y, 'position did not change across rewind');
  check(p1.score.motes <= before.motes + 10, 'mote count rewound implausibly');
  check(p1.trail.length <= before.trail + 10, 'trail grew across rewind');
  check(p1.undoRing.length <= 1, 'undo ring not drained');
  check(p1.invalidActions === 0, 'undo counted as invalid');
});

await t('results expose a component breakdown that sums to the total', () => {
  const s0 = game({ bots: { count: 1 } });
  for (let i = 0; i < 120; i++) step(s0);
  const me = s0.serpents[0];
  const res = makeResult(s0, me, 'local');
  check(Array.isArray(res.breakdown), 'breakdown is not a list');
  check(res.breakdown.length === scoreBreakdown(s0.ruleset, me).length);
  const sum = res.breakdown.reduce((n, r) => n + r.amount, 0);
  check(sum === res.total, `breakdown ${sum} != total ${res.total}`);
  check(res.breakdown.every((r) => typeof r.label === 'string' && Number.isFinite(r.amount)),
    'breakdown rows are not label/amount pairs');
  const ranked = getResults(s0);
  check(ranked[0].placement === 1 && ranked.length === s0.serpents.length, 'ranking malformed');
});

// ---- The round (js/session.js): the client's input path ----
await t('round: held steering turns at the simulation rate and the serpent follows', () => {
  const cur = createRound(LESSONS[0]);
  const me = human(cur);
  const h0 = me.heading;
  cur.steerDir = 1;
  for (let i = 0; i < 5; i++) tick(cur);
  check(((me.heading - h0 + HEADING_MAX) % HEADING_MAX) === 5 * cur.state.ruleset.serpent.turnRate, 'turned 5 ticks of turnRate');
  cur.steerDir = 0;
  aim(cur, 0);
  check(cur.state.commandQueue.length > 0 || me.targetHeading === 0, 'pointer aim queued a steer');
});

await t('round: lesson 1 completes by orbiting; the round ends there', () => {
  const cur = createRound(LESSONS[0]);
  let n = 0;
  while (!finished(cur) && n++ < 4000) {
    const me = human(cur);
    const mid = (cur.state.arena.outer + cur.state.arena.inner) / 2;
    const r = Math.hypot(me.x, me.y);
    aim(cur, Math.atan2(me.y, me.x) + Math.PI / 2 + Math.max(-0.6, Math.min(0.6, (r - mid) / 3000)));
    tick(cur);
  }
  check(cur.lesson.done && cur.lesson.index === LESSONS[0].steps.length, 'every step met');
});

await t('round: undo only in Practice', () => {
  const ranked = createRound(JOURNEY[0]);
  for (let i = 0; i < 20; i++) tick(ranked);
  check(!undoRound(ranked), 'no undo in the Journey');
  const prac = createRound({ id: 'practice-calm', kind: 'practice', name: 'x', seed: 7, ruleset: defaultRuleset({ allowUndo: true, bots: { count: 0 } }) });
  for (let i = 0; i < 20; i++) tick(prac);
  check(undoRound(prac), 'undo in Practice');
});

// ---- Records (js/progress.js) ----
await t('records: a round folds in; docs merge to the better of both; foreign text reads', () => {
  const doc = progress.emptyDoc();
  progress.recordResult(doc, { id: 'j01' }, { total: 120, goalMet: false, peakTrail: 60 });
  const rec = progress.recordResult(doc, { id: 'j01' }, { total: 90, goalMet: true, peakTrail: 80 });
  check(rec.plays === 2 && rec.wins === 1 && rec.best === 120 && rec.bestPeak === 80, JSON.stringify(rec));
  const other = { version: 1, records: { j01: { plays: 5, wins: 0, best: 50, bestPeak: 99 }, j02: { plays: 1, wins: 1, best: 7, bestPeak: 45 } } };
  const m = progress.mergeDocs(doc, other);
  check(JSON.stringify(m.records.j01) === JSON.stringify({ plays: 5, wins: 1, best: 120, bestPeak: 99 }), 'j01 merged');
  check(m.records.j02.best === 7, 'j02 kept');
  check(progress.sameDoc(progress.mergeDocs(m, doc), m), 'merge is idempotent');
  check(progress.readForeign(JSON.stringify(other)).records.j02.plays === 1, 'foreign doc read');
  check(progress.readForeign('not json') === null && progress.readForeign('{"version":2}') === null, 'junk rejected');
  check(Object.keys(progress.normalize({ version: 1, records: { a: null, b: { plays: -3, best: 'x' } } }).records).join() === 'b', 'normalize drops junk');
});

// ---- The look per graphics level (js/look.js, the old gfx.js presets) ----
await t('look: the four presets keep the old tiers and budgets, scaled ≤ 2× by the level', () => {
  const low = look.lookFor('low');
  check(!low.effects && low.dprCap === 1 && look.particleCap(low) === 0, 'low is the plain drawing');
  const bal = look.lookFor('balanced');
  check(bal.glow === 'on' && bal.shadows === 'off' && bal.grade === 'on' && bal.detail === 'detailed', 'balanced row');
  check(look.particleCap(bal) === Math.round(look.BUDGETS.balanced.particles / 3), 'balanced: Particles low = 1/3');
  const hi = look.lookFor('high', 1);
  check(JSON.stringify(hi.budget) === JSON.stringify(look.BUDGETS.high), 'anchor level = tuned budget');
  check(look.lookFor('ultra', 8).budget.spores <= 2 * look.BUDGETS.ultra.spores, 'scale ≤ 2×');
  check(look.lookFor('ultra', 2).glow === 'high' && look.lookFor('bogus').preset === 'balanced', 'ultra glow; unknown → balanced');
  const keys = ['particles', 'spores', 'fronds', 'specks', 'samples', 'chunks', 'haloRings'];
  for (let i = 1; i < look.TIERS.length; i++) for (const k of keys) check(look.BUDGETS[look.TIERS[i]][k] >= look.BUDGETS[look.TIERS[i - 1]][k], `${k} grows`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
