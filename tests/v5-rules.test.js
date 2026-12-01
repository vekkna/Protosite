// V5.2 rules (V5.1 of 2026-11-27 plus March-and-Shoot, 2026-11-28; the rule set is still 'v5' internally): V4's shooting, Shaken, dice and terrain, with hills
// slowing units that enter them, and new movement: March (Mobility pivots at any point, one more if it doesn't move, no
// contact), Charge (edge from the start line, hinge flush, slide to the edge's centre, free strike at the target; it
// may touch no other unit), no Reform, Withdraw (Master Tactician's unit touching one enemy: line up flush and centred
// on the contact, facing it, then march backwards at half Pace as far as it can, out of contact (until 2026-11-29 it could
// also face away and march forwards at full Pace; the rulebook drops that), or
// forwards at full Pace), and a strike on a flank rerolls its misses once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, rules = 'v5', terrain = [], master = 'p1') {
    let s = E.createGame({ units, seed: 1, rules, terrain });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = master; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    return s;
}
const far = [U('e', 'p2', 800, 40)];
const activate = id => ({ type: 'activate', unitId: id });
const unit = (s, id) => s.units.find(u => u.id === id);
const gap = (s, a, b) => E.geometry.polyDist(E.geometry.rect(unit(s, a)), E.geometry.rect(unit(s, b)));
const norm = a => ((a % 360) + 360) % 360;

test('V5.2: is its own rule set, called V5.2 (internally v5), built on V4', () => {
    assert.equal(E.normalizeRules('v5'), 'v5');
    assert.equal(E.rulesName('v5'), 'V5.2');
    const s = battle([U('a', 'p1', 400, 400), ...far]);
    assert.equal(s.rules, 'v5');
    assert.ok(E.v5Rules(s) && E.v4Rules(s) && !E.v4Only(s) && !E.reformAction(s) && !E.rallyAllowed(s) && E.hillsSlow(s));
    assert.ok(!E.v5Rules(battle([U('a', 'p1', 400, 400), ...far], 'v4')));
});

test('V5.1: a March may pivot at any point, carrying on relative to its new facing', () => {
    let s = run(battle([U('a', 'p1', 400, 400, { mobility: 2 }), ...far]), activate('a'), { type: 'move', inches: 2 }, { type: 'pivot', degrees: 90 });
    const o = E.unitOptions(s, 'a');
    assert.ok(Math.abs(o.forward.max - 4) < 1e-6, `4 inches of Pace left after the pivot (${o.forward.max})`);
    s = E.apply(s, { type: 'move', inches: 4 });
    assert.equal(unit(s, 'a').x, 480, 'carried on to the right, its new forwards');
    assert.equal(unit(s, 'a').y, 360);
});

test('V5.1: no Reform; a unit that doesn’t move gets one more pivot (so Mobility 0 can turn)', () => {
    const s = run(battle([U('a', 'p1', 400, 400, { mobility: 0 }), ...far]), activate('a'));
    const o = E.unitOptions(s, 'a');
    assert.equal(o.reform, null);
    assert.equal(o.pivot.remaining, 1);
    assert.throws(() => E.apply(s, { type: 'pivot', degrees: 90, reform: true }), /Reform is not in these rules/);
    const turned = E.apply(s, { type: 'pivot', degrees: 90 });
    assert.equal(unit(turned, 'a').angle, 90);
    assert.equal(turned.activation, null, 'it used the extra pivot, so it can’t move: the activation ends');
    // Mobility 1: two pivots if it stays put, but only one once it has moved.
    const m1 = run(battle([U('a', 'p1', 400, 400, { mobility: 1 }), ...far]), activate('a'));
    assert.equal(E.unitOptions(m1, 'a').pivot.remaining, 2);
    assert.equal(E.unitOptions(E.apply(m1, { type: 'move', inches: 1 }), 'a').pivot.remaining, 1);
});

test('V5: a March stops short of friends, impassable terrain and enemies it can’t charge', () => {
    const friend = run(battle([U('a', 'p1', 400, 400), U('f', 'p1', 400, 320), ...far]), activate('a'));
    const lim = E.unitOptions(friend, 'a').forward;
    assert.ok(lim.max < 2 && lim.max > 1.9, `stops just short (${lim.max})`);
    assert.ok(gap(E.apply(friend, { type: 'move', inches: lim.max }), 'a', 'f') > 0.5, 'not touching the friend');
    const back = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 400, 460)]), activate('a'));
    const b = E.unitOptions(back, 'a').backward;
    assert.equal(b.charge, null);
    assert.ok(gap(E.apply(back, { type: 'move', inches: b.max, backwards: true }), 'a', 'e') > 0.5, 'a backward March doesn’t touch the enemy');
});

test('V5.1: a straight charge meets the front, ends flush and strikes only the target', () => {
    const units = [U('a', 'p1', 400, 400), U('e', 'p2', 400, 300, { angle: 180 }), U('g', 'p2', 600, 300, { angle: 180 })];
    let s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge?.targets.includes('e'), lim.reason);
    assert.equal(lim.charge.edge, 0);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.equal(unit(s, 'a').y, 340); assert.equal(norm(unit(s, 'a').angle), 0);
    assert.ok(s.activation.charged);
    assert.deepEqual(E.unitOptions(s, 'a').strike.map(t => t.id), ['e'], 'free strike only at the target');
});

test('V5.1: a charge may not end touching any unit but its target', () => {
    // g stands just right of where a would end up, flush against e's front: a would touch it.
    const units = [U('a', 'p1', 400, 400), U('e', 'p2', 400, 300, { angle: 180 }), U('g', 'p2', 460, 345, { angle: 180 })];
    const lim = E.unitOptions(run(battle(units), activate('a')), 'a').forward;
    assert.equal(lim.charge, null);
    assert.match(lim.reason, /No room to line up flush against e’s front: it would touch g/);
});

test('V5: an angled charge hinges about the contact point until flush with the edge', () => {
    let s = run(battle([U('a', 'p1', 420, 400, { angle: 10 }), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    const a = unit(s, 'a'), r = E.geometry.rect(a);
    assert.ok(Math.abs(norm(a.angle + 180) - 180) < 1e-6, `faces the front squarely (${a.angle})`);
    assert.ok(Math.abs(r[0].y - 340) < 1e-6 && Math.abs(r[1].y - 340) < 1e-6, 'front edge flush on e’s front edge');
    assert.ok(Math.abs(r[0].x - 430) < 0.05, `then slides along the edge until it touches its centre (x 430): ${r[0].x}`);
    assert.ok(E.geometry.touching(a, unit(s, 'e')));
});

test('V5: a charger that meets only the end of the edge slides along it to touch the centre', () => {
    // a overlaps e's front edge by 2 px at the far left; e's front edge runs x 400..460, centre 430.
    let s = run(battle([U('a', 'p1', 342, 400), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    s = E.apply(s, { type: 'move', inches: E.unitOptions(s, 'a').forward.max });
    const r = E.geometry.rect(unit(s, 'a'));
    assert.ok(Math.abs(r[1].x - 430) < 0.05 && Math.abs(r[1].y - 340) < 1e-6, `front-right corner on the centre: ${r[1].x}, ${r[1].y}`);
    assert.ok(E.geometry.touching(unit(s, 'a'), unit(s, 'e')));
    // Already touching the centre: no slide.
    let t = run(battle([U('a', 'p1', 380, 400), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    t = E.apply(t, { type: 'move', inches: E.unitOptions(t, 'a').forward.max });
    assert.equal(unit(t, 'a').x, 380);
});

test('V5: the slide to the centre stops where a friend is in the way', () => {
    const units = [U('a', 'p1', 342, 400), U('e', 'p2', 400, 300, { angle: 180 }), U('f', 'p1', 415, 345)];
    let s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    const a = unit(s, 'a');
    assert.ok(a.x > 354 && a.x < 355, `slid only up to f (${a.x})`);
    assert.ok(gap(s, 'a', 'f') > 0.02 && gap(s, 'a', 'f') < 0.1, 'stops just short of the friend');
});

test('V5: a flank strike rerolls its misses once (and keeps the target’s Defence)', () => {
    // e faces right; a (3 dice) comes down onto its left flank.
    let s = run(battle([U('a', 'p1', 400, 180, { angle: 180 }), U('e', 'p2', 400, 260, { angle: 90, defence: 5 })]), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.equal(lim.charge?.edge, 3, lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    const t = E.unitOptions(s, 'a').strike[0].preview;
    assert.equal(t.tn, 5); assert.equal(t.reroll, true); assert.match(t.rerollNote, /misses rerolled once/);
    // Each die hits 5+ with 1/3, or 1/3 + 2/3 x 1/3 = 5/9 with the reroll: 3 dice expect 5/3 strain.
    assert.ok(Math.abs(t.expected - 5 / 3) < 1e-9, `expected ${t.expected}`);
    // Rolled for real: every miss is rolled once more, and the log says so.
    const struck = E.apply(s, { type: 'strike', targetId: 'e' }), ev = struck.events.find(x => x.type === 'attack');
    assert.equal(ev.rerolls.length, ev.rolls.filter(n => n < 5).length);
    assert.equal(ev.strain, [...ev.rolls, ...ev.rerolls].filter(n => n >= 5).length);
    assert.match(struck.log.find(l => / strikes /.test(l)), /rerolling misses \(flank attack\)/);
    // The same strike from the front: no reroll.
    const front = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 400, 300, { angle: 180, defence: 5 })]), activate('a'));
    const charged = E.apply(front, { type: 'move', inches: E.unitOptions(front, 'a').forward.max });
    const f = E.unitOptions(charged, 'a').strike[0].preview;
    assert.equal(f.tn, 5); assert.equal(f.reroll, false); assert.ok(Math.abs(f.expected - 1) < 1e-9);
});

test('V5: if the start line crosses the target’s front, only the front may be charged', () => {
    // The line from a's front to e's centre crosses e's front, but a's path would meet e's side first.
    const s = run(battle([U('a', 'p1', 460, 330, { angle: -90, pace: 10 }), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    assert.deepEqual(E.chargeEdges(unit(s, 'a'), unit(s, 'e')), [0]);
    const lim = E.unitOptions(s, 'a').forward;
    assert.equal(lim.charge, null);
    assert.match(lim.reason, /crosses its front edge, so it can only charge its front/);
    assert.ok(gap(E.apply(s, { type: 'move', inches: lim.max }), 'a', 'e') > 0.5, 'stops short without contact');
    // Through a front corner counts as through the front.
    const corner = run(battle([U('a', 'p1', 480, 370, { angle: -45 }), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    assert.deepEqual(E.chargeEdges(unit(corner, 'a'), unit(corner, 'e')), [0]);
    assert.equal(E.unitOptions(corner, 'a').forward.charge?.edge, 0);
});

test('V5 (2026-11-28): if the start line misses the target’s front, any edge it reaches may be charged', () => {
    // From behind: the rear.
    const rear = run(battle([U('a', 'p1', 400, 200, { angle: 180 }), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    assert.deepEqual(E.chargeEdges(unit(rear, 'a'), unit(rear, 'e')), [0, 1, 2, 3]);
    assert.equal(E.unitOptions(rear, 'a').forward.charge?.edge, 2);
    // The line crosses e's rear, but a pivots first and meets its flank: still allowed (once only the rear).
    let s = run(battle([U('a', 'p1', 480, 200, { angle: 180, pace: 8 }), U('e', 'p2', 400, 300, { angle: 180 })]), activate('a'),
        { type: 'move', inches: 4 }, { type: 'pivot', degrees: 90 });
    const lim = E.unitOptions(s, 'a').forward;
    assert.equal(lim.charge?.edge, 3, lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(s.activation.charged);
});

test('V5.1: a charge may use all its Mobility pivots, at any point', () => {
    // e is off to the right: a moves up, pivots right, moves on, pivots back up, then charges e’s front.
    const units = [U('a', 'p1', 300, 500, { mobility: 2, pace: 16 }), U('e', 'p2', 420, 300, { angle: 180 })];
    let s = run(battle(units), activate('a'), { type: 'move', inches: 2 }, { type: 'pivot', degrees: 90 }, { type: 'move', inches: 6 }, { type: 'pivot', degrees: -90 });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge?.targets.includes('e'), lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(s.activation.charged);
});

test('V5: no charge where there is no room to hinge flush', () => {
    // A friend just right of where a would end up flush.
    const units = [U('a', 'p1', 420, 400, { angle: 10 }), U('e', 'p2', 400, 300, { angle: 180 }), U('f', 'p1', 493, 345)];
    const s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.equal(lim.charge, null);
    assert.match(lim.reason, /No room to line up flush/);
});

test('V5.1: engaged units can only Strike; the Master Tactician’s may Withdraw instead', () => {
    // a and e front to front.
    const units = [U('a', 'p1', 400, 400), U('e', 'p2', 400, 360, { angle: 180 }), U('x', 'p2', 100, 100, { shoot: 3, range: 30 })];
    const other = battle(units, 'v5', [], 'p2'); other.turnStep = 1;
    const theirs = run(other, activate('a'));
    let o = E.unitOptions(theirs, 'a');
    assert.equal(o.forward.max, 0); assert.equal(o.backward.max, 0); assert.equal(o.pivot.remaining, 0);
    assert.deepEqual(o.withdraw, []); assert.equal(o.strike.length, 1); assert.equal(o.engaged, true);
    assert.match(o.withdrawWhy, /Master Tactician/);
    assert.throws(() => E.apply(theirs, { type: 'withdraw', targetId: 'e' }), /Master Tactician/);
    // As the Master Tactician: one Withdraw action lines it up facing e (already does) and marches back as far as it can.
    let s = run(battle(units), activate('a'));
    o = E.unitOptions(s, 'a');
    assert.deepEqual(o.withdraw, ['e']); assert.deepEqual(o.withdrawAway, []); assert.equal(o.backward.max, 0, 'no March while engaged');
    const start = s;
    s = E.apply(start, { type: 'withdraw', targetId: 'e' });
    assert.equal(unit(s, 'a').angle, 0);
    assert.equal(unit(s, 'a').y, 460, 'marched back its full half Pace');
    assert.match(s.log[0], /withdraws from e, facing it, and marches back 3\.00″/);
    // V5.2 rulebook (2026-11-29): it can't turn its back on e and march forwards.
    assert.throws(() => E.apply(start, { type: 'withdraw', targetId: 'e', facing: 'away' }), /can’t turn away/);
    assert.ok(!E.legalActions(start).some(x => x.type === 'withdraw' && x.facing === 'away'));
});

test('V5.1: a Withdraw lines up flush and centred on where the two edges meet', () => {
    // e's front overlaps only the right half of a's front (x 430 to 460): a slides across to centre on x 445.
    const s = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 430, 360, { angle: 180 }), U('x', 'p2', 100, 100)]), activate('a'), { type: 'withdraw', targetId: 'e' });
    assert.ok(Math.abs(unit(s, 'a').x + 30 - 445) < 1e-6, `centred on the contact (${unit(s, 'a').x + 30})`);
    assert.equal(unit(s, 'a').y, 460);
});

test('V5.1: a Withdraw lines up facing the enemy’s edge it touches, then marches back; it may pivot afterwards', () => {
    // e's front is on a's right flank: a turns 90° clockwise to face it, flush against it, then backs away to the left.
    const flank = [U('a', 'p1', 400, 400, { mobility: 1 }), U('e', 'p2', 450, 400, { angle: -90 }), U('x', 'p2', 100, 100)];
    let s = run(battle(flank), activate('a'), { type: 'withdraw', targetId: 'e' });
    assert.equal(unit(s, 'a').angle, 90);
    assert.match(s.log[0], /facing it \(turning 90°\)/);
    // Lined up with its front on e's edge (x 460), centred on y 420, then 3 inches back: centre x 440 - 60.
    assert.ok(Math.abs(unit(s, 'a').x + 30 - 380) < 1e-6 && Math.abs(unit(s, 'a').y + 20 - 420) < 1e-6, `${unit(s, 'a').x}, ${unit(s, 'a').y}`);
    assert.equal(E.unitOptions(s, 'a').pivot.remaining, 1, 'a March may still pivot');
    // An enemy on a's rear: a turns right round.
    const rear = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 400, 440), U('x', 'p2', 100, 100)]), activate('a'), { type: 'withdraw', targetId: 'e' });
    assert.equal(norm(unit(rear, 'a').angle), 180);
});

test('V5.1: only a unit touching just one enemy can Withdraw', () => {
    const two = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 400, 360, { angle: 180 }), U('g', 'p2', 450, 400, { angle: -90 })]), activate('a'));
    const o = E.unitOptions(two, 'a');
    assert.deepEqual(o.withdraw, []); assert.match(o.withdrawWhy, /more than one enemy/);
});

test('V5.1: no Withdraw without room to turn or to march back out of contact', () => {
    // A friend just above a: turned 90° to face e (on a's right), a is taller and would touch it.
    const noTurn = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 450, 400, { angle: -90 }), U('f', 'p1', 400, 339, { w: 60, h: 60 }), U('x', 'p2', 100, 100)]), activate('a'));
    assert.deepEqual(E.unitOptions(noTurn, 'a').withdraw, []);
    assert.deepEqual(E.unitOptions(noTurn, 'a').withdrawAway, []);
    assert.match(E.unitOptions(noTurn, 'a').withdrawWhy, /No room to line up against the enemy: it would touch f/);
    assert.throws(() => E.apply(noTurn, { type: 'withdraw', targetId: 'e' }), /No room to line up/);
    // Its back against the battlefield's edge: it can turn but can't back away.
    const s = battle([U('a', 'p1', 400, 679.5), U('e', 'p2', 400, 639.5, { angle: 180 }), U('x', 'p2', 100, 100)]);
    assert.throws(() => E.apply(run(s, activate('a')), { type: 'withdraw', targetId: 'e' }), /out of contact/);
});

test('V5: hills slow units entering them, but not one that starts on the hill', () => {
    const hill = [{ type: 'hills', x: 380, y: 250, w: 100 }];
    const v5 = E.unitOptions(run(battle([U('a', 'p1', 400, 400, { pace: 10 }), ...far], 'v5', hill), activate('a')), 'a').forward.max;
    const v4 = E.unitOptions(run(battle([U('a', 'p1', 400, 400, { pace: 10 }), ...far], 'v4', hill), activate('a')), 'a').forward.max;
    assert.ok(v5 < 4.01, `V5 is slowed entering the hill (${v5})`);
    assert.ok(v4 > 9.9, `V4 isn’t (${v4})`);
    const onHill = E.unitOptions(run(battle([U('a', 'p1', 400, 280, { pace: 10 }), ...far], 'v5', hill), activate('a')), 'a').forward.max;
    assert.ok(onHill > 9.9, `starting on the hill isn’t slowed (${onHill})`);
});

test('V5: a Pace asterisk ignores slowing terrain, hills included (designer, 2026-11-28)', () => {
    const field = [{ type: 'field', x: 380, y: 380, w: 100 }], hill = [{ type: 'hills', x: 380, y: 250, w: 100 }];
    const opts = (terrain, o) => E.unitOptions(run(battle([U('a', 'p1', 400, 400, { pace: 8, ...o }), ...far], 'v5', terrain), activate('a')), 'a').forward.max;
    assert.ok(Math.abs(opts(field, { paceStar: true }) - 8) < 0.02, 'starting in a field, full Pace');
    assert.ok(Math.abs(opts(field, {}) - 4) < 0.02, 'without the asterisk, 4 inches');
    assert.ok(opts(hill, { paceStar: true }) > 7.98, 'enters the hill at full Pace');
    assert.ok(opts(hill, {}) < 4.01, 'without the asterisk, slowed entering the hill');
    const v4 = E.unitOptions(run(battle([U('a', 'p1', 400, 400, { pace: 8, paceStar: true }), ...far], 'v4', field), activate('a')), 'a').forward.max;
    assert.ok(Math.abs(v4 - 4) < 0.02, `V4 keeps its ruling: the asterisk does nothing (${v4})`);
});

test('V5: Shaken and V4 shooting still apply', () => {
    // e's front on a's right flank: a is Shaken.
    const s = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 450, 400, { angle: -90 }), U('x', 'p2', 100, 100)]), activate('a'));
    const o = E.unitOptions(s, 'a');
    assert.equal(o.shaken, true); assert.equal(o.strike.length, 0);
    const shooter = run(battle([U('a', 'p1', 400, 400, { shoot: 3, range: 24 }), U('e', 'p2', 400, 200)]), activate('a'));
    assert.ok(E.unitOptions(shooter, 'a').shoot.some(t => t.ok));
});

test('V5: the AI plays a whole game without errors', () => {
    const { playGame, loadRoster } = require('../tools/selfplay');
    const r = playGame(11, { p1: 'normal', p2: 'normal' }, loadRoster(), 30, 'v5');
    assert.equal(r.state.rules, 'v5');
    assert.ok(r.winner || r.rounds > 30, `stalled in round ${r.rounds}`);
    assert.ok(r.routed.p1 + r.routed.p2 > 0, 'nothing routed');
});

test('V5 AI: plans a pivot-then-charge onto the one edge it may charge', () => {
    const AI = require('../ai');
    // e faces right; from below-left, the line from a's front to e's centre crosses e's bottom (left flank) edge.
    const s = battle([U('a', 'p1', 330, 420, { pace: 8, melee: 4 }), U('e', 'p2', 400, 260, { angle: 90, defence: 5 }), U('x', 'p2', 860, 40)]);
    const { actions } = AI.choose(E.observe(s, 'p1'), 'p1', { level: 'normal', random: () => 0.5 });
    let st = E.observe(s, 'p1');
    for (const a of actions) { if (a.type === 'endActivation' && !st.activation) continue; st = E.apply(st, a); if (!st.activation && a.type === 'strike') break; }
    assert.ok(actions.some(a => a.type === 'pivot') && actions.some(a => a.type === 'strike'), JSON.stringify(actions));
    assert.ok(st.log.some(l => /charges e’s/.test(l)), st.log.slice(0, 4).join(' / '));
});

test('V5.1: a charge that, after sliding, could only touch the target’s corner is not allowed', () => {
    // a's front would meet just 0.2 px of e's front; f, beside a, stops it sliding towards the centre.
    const e = U('e', 'p2', 400, 300, { angle: 180 }), a = U('a', 'p1', 459.8, 400, { pace: 6 });
    const blocked = run(battle([a, e, U('f', 'p1', 399.77, 340), U('x', 'p2', 100, 100)]), activate('a'));
    const lim = E.unitOptions(blocked, 'a').forward;
    assert.equal(lim.charge, null);
    assert.match(lim.reason, /only its corner could be touched/);
    // With room to slide, the same charge goes in and centres on e.
    const free = E.unitOptions(run(battle([a, e, U('x', 'p2', 100, 100)]), activate('a')), 'a').forward;
    assert.ok(free.charge, free.reason);
});

test('V5.1: a unit may not be deployed touching another unit (V4 only forbids overlap)', () => {
    for (const rules of ['v5', 'v4']) {
        const s = battle([U('a', 'p1', 400, 660), U('b', 'p1', 100, 100), U('x', 'p2', 600, 40)]); s.rules = rules; s.draft = { picker: 'p1' };
        const why = E.deployError(s, unit(s, 'b'), { x: 460, y: 660, angle: 0 });
        if (rules === 'v5') assert.match(why, /can’t touch/); else assert.equal(why, '');
        assert.equal(E.deployError(s, unit(s, 'b'), { x: 462, y: 660, angle: 0 }), '');
    }
});

// ---------- V5.2: March and Shoot in the same activation, in either order ----------
const archer = (o = {}) => U('a', 'p1', 400, 400, { shoot: 2, range: 12, mobility: 1, ...o });
const target = (y = 200) => U('t', 'p2', 400, y, { angle: 180 });

test('V5.2: a unit may March and then Shoot; the Shoot ends its March', () => {
    // 200 px gap minus card depth: out of 12" range at first, in range after advancing 6".
    let s = run(battle([archer({ range: 4 }), target(240)]), activate('a'));
    assert.ok(!E.unitOptions(s, 'a').shoot.some(t => t.ok), 'out of range before moving');
    s = run(s, { type: 'move', inches: 2 });
    assert.ok(E.unitOptions(s, 'a').shoot.some(t => t.ok), 'in range after marching');
    s = E.apply(s, { type: 'shoot', targetId: 't' });
    assert.equal(s.activation, null, 'nothing is left after March then Shoot, so the activation ends');
});

test('V5.2: a Shoot after a March ends it: no more moves or pivots, even with pivots left', () => {
    let s = run(battle([archer({ mobility: 2 }), target()]), activate('a'), { type: 'pivot', degrees: 20 });
    s.hypothetical = true;
    s = E.apply(s, { type: 'shoot', targetId: 't', forcedStrain: 0 });
    assert.equal(s.activation, null, 'it had a pivot and Pace left, but its March is over, so the activation ends');
    // Engine-level check of the same state before the activation closes.
    let open = run(battle([archer({ mobility: 2 }), target()]), activate('a'), { type: 'move', inches: 1 });
    open.hypothetical = true;
    open = JSON.parse(JSON.stringify(open)); open.activation.marchDone = true; open.activation.shot = true;
    const o = E.unitOptions(open, 'a');
    assert.equal(o.forward.max, 0); assert.match(o.forward.reason, /ended its March/);
    assert.equal(o.pivot.remaining, 0);
    assert.throws(() => E.apply(open, { type: 'move', inches: 1 }), /ended its March/);
});

test('V5.2: a unit may Shoot and then March, but not Charge', () => {
    let s = run(battle([archer({ mobility: 1, pace: 6 }), target(250)]), activate('a'));
    s.hypothetical = true;
    s = E.apply(s, { type: 'shoot', targetId: 't', forcedStrain: 0 });
    assert.ok(s.activation, 'still open: it can March');
    const o = E.unitOptions(s, 'a');
    assert.equal(o.shoot.length, 0, 'only one Shoot');
    assert.equal(o.forward.charge, null, 'no charge after shooting');
    assert.match(o.forward.reason, /can’t charge/);
    assert.ok(o.forward.max > 0 && o.forward.max < 6, 'it marches up to the enemy, stopping short');
    assert.equal(o.pivot.remaining, 1, 'no extra pivot for not moving once it has shot');
    s = run(s, { type: 'move', inches: 3, backwards: true }, { type: 'pivot', degrees: 45 });
    assert.equal(s.activation, null);
});

test('V5.2: no extra pivot for a unit that shoots: using it rules out shooting', () => {
    let s = run(battle([archer({ mobility: 0 }), target()]), activate('a'));
    assert.equal(E.unitOptions(s, 'a').pivot.remaining, 1, 'the extra pivot is there before shooting');
    const turned = E.apply(s, { type: 'pivot', degrees: 5 });
    // Mobility 0 + extra pivot: it can't move or shoot afterwards, so the activation ends.
    assert.equal(turned.activation, null);
    s.hypothetical = true;
    const shot = E.apply(s, { type: 'shoot', targetId: 't', forcedStrain: 0 });
    assert.equal(shot.activation === null || E.unitOptions(shot, 'a').pivot.remaining === 0, true, 'Mobility 0 can’t pivot after shooting');
});

test('V5.2: a charge or a Withdraw can’t be followed by a Shoot', () => {
    let s = run(battle([archer({ melee: 3 }), U('t', 'p2', 400, 300, { angle: 180 })]), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.equal(E.unitOptions(s, 'a').shoot.length, 0);
    assert.throws(() => E.apply(s, { type: 'shoot', targetId: 't' }));
});

test('V5: an engaged unit can’t Shoot, even at an enemy it isn’t touching (rules: engaged units Strike or Withdraw)', () => {
    // Archers a (p1) with cavalry c (p2) touching their rear edge; a second enemy t stands well in range in front.
    const s = run(battle([U('a', 'p1', 400, 400, { shoot: 3, range: 16 }), U('c', 'p2', 400, 440), U('t', 'p2', 400, 200)]), activate('a'));
    const o = E.unitOptions(s, 'a');
    assert.ok(o.engaged);
    assert.deepEqual(o.shoot, [], 'no shooting targets are offered');
    assert.throws(() => E.apply(s, { type: 'shoot', targetId: 't' }), /touching an enemy can’t shoot/);
    assert.throws(() => E.apply(s, { type: 'shoot', targetId: 'c' }), /touching an enemy can’t shoot/);
    // Once out of contact the same shot is legal.
    const free = run(battle([U('a', 'p1', 400, 400, { shoot: 3, range: 16 }), U('c', 'p2', 400, 600), U('t', 'p2', 400, 200)]), activate('a'));
    assert.ok(E.unitOptions(free, 'a').shoot.some(x => x.id === 't' && x.ok));
});

// V5.2 (designer, 2026-11-29): a March, Charge or Withdraw may pass through a friendly unit when either is in loose
// formation (Def*), if it has room to finish clear of it. 20 px = 1 inch; a (60x40, facing up) starts 1″ behind f.
test('V5.2: a March passes through a friendly when either unit is in loose formation, but must end clear of it', () => {
    for (const [mover, friend] of [[{ defenceStar: true }, {}], [{}, { defenceStar: true }]]) {
        const s = run(battle([U('a', 'p1', 400, 400, mover), U('f', 'p1', 400, 340, friend), ...far]), activate('a'));
        const lim = E.unitOptions(s, 'a').forward;
        assert.ok(Math.abs(lim.max - 6) < 1e-6, `full Pace through the friend (${lim.max})`);
        assert.equal(lim.crossings.length, 1);
        assert.ok(Math.abs(lim.crossings[0].from - 0.95) < 1e-6 && Math.abs(lim.crossings[0].to - 5.05) < 1e-6, JSON.stringify(lim.crossings));
        const through = E.apply(s, { type: 'move', inches: 6 });
        assert.ok(unit(through, 'a').y < unit(through, 'f').y && gap(through, 'a', 'f') > 0.5, 'beyond the friend, not touching it');
        assert.throws(() => E.apply(s, { type: 'move', inches: 3 }), /clear of friendly units/);
        assert.ok(gap(E.apply(s, { type: 'move', inches: 0.9 }), 'a', 'f') > 0.5, 'may still stop short of it');
    }
    const solid = run(battle([U('a', 'p1', 400, 400), U('f', 'p1', 400, 340), ...far]), activate('a'));
    assert.ok(Math.abs(E.unitOptions(solid, 'a').forward.max - 0.95) < 1e-6, 'neither in loose formation: stops 1 px short');
    assert.equal(E.unitOptions(solid, 'a').forward.crossings, undefined);
});

test('V5.2: no pass-through without room to finish clear, past an enemy, or with the rule off; a Charge may pass through', () => {
    const short = run(battle([U('a', 'p1', 400, 400, { pace: 4, defenceStar: true }), U('f', 'p1', 400, 340), ...far]), activate('a'));
    const lim = E.unitOptions(short, 'a').forward;
    assert.ok(Math.abs(lim.max - 0.95) < 1e-6, `Pace 4 can't get clear, so it stops short (${lim.max})`);
    assert.match(lim.reason, /Not enough room to pass through/);
    // An enemy 7″ ahead, behind the friend: the Charge passes through the friend and meets the enemy.
    const charge = run(battle([U('a', 'p1', 400, 400, { pace: 8, defenceStar: true }), U('f', 'p1', 400, 340), U('e', 'p2', 400, 220, { angle: 180 })]), activate('a'));
    const c = E.unitOptions(charge, 'a').forward;
    assert.ok(c.charge && c.charge.targets[0] === 'e', JSON.stringify(c));
    assert.ok(Math.abs(c.max - 7) < 1e-6, `charges the full 7″ (${c.max})`);
    const hit = E.apply(charge, { type: 'move', inches: c.max });
    assert.ok(gap(hit, 'a', 'e') < 0.05 && gap(hit, 'a', 'f') > 0.5, 'in contact with the enemy, clear of the friend');
    // The friend right behind the enemy's front: no room for the charger, so it stops short of the friend.
    const tight = run(battle([U('a', 'p1', 400, 400, { pace: 8, defenceStar: true }), U('f', 'p1', 400, 280), U('e', 'p2', 400, 220, { angle: 180 })]), activate('a'));
    const t = E.unitOptions(tight, 'a').forward;
    assert.equal(t.charge, null);
    assert.ok(Math.abs(t.max - 3.95) < 1e-6, `stops before the friend (${t.max})`);
    // Enemies in loose formation can't be passed through.
    const enemy = run(battle([U('a', 'p1', 400, 400, { defenceStar: true }), U('e', 'p2', 400, 340, { angle: 180, defenceStar: true })]), activate('a'));
    assert.ok(E.unitOptions(enemy, 'a').forward.charge, 'the loose enemy is charged, not passed through');
    // Studies can switch the rule off.
    const off = battle([U('a', 'p1', 400, 400, { defenceStar: true }), U('f', 'p1', 400, 340), ...far]);
    assert.ok(E.createGame({ units: [], rules: 'v5', loosePassage: false }).noLoosePassage);
    off.noLoosePassage = true;
    assert.ok(Math.abs(E.unitOptions(run(off, activate('a')), 'a').forward.max - 0.95) < 1e-6);
    assert.ok(Math.abs(E.unitOptions(run(battle([U('a', 'p1', 400, 400, { defenceStar: true }), U('f', 'p1', 400, 340), ...far], 'v4'), activate('a')), 'a').forward.max - 0.95) < 0.06, 'V4 unchanged');
});

test('V5.2: a Withdraw may march back through a friend in loose formation, ending clear of it', () => {
    // a touches e's front; f (loose formation) sits 0.5″ behind a. Half Pace 6″ takes a right through f.
    const units = [U('a', 'p1', 400, 400, { pace: 12 }), U('e', 'p2', 400, 360, { angle: 180 }), U('f', 'p1', 400, 450, { defenceStar: true }), U('x', 'p2', 100, 100)];
    const s = E.apply(run(battle(units), activate('a')), { type: 'withdraw', targetId: 'e' });
    assert.equal(unit(s, 'a').y, 520, 'marched back its full half Pace, through f');
    assert.ok(gap(s, 'a', 'f') > 0.5 && gap(s, 'a', 'e') > 0.5);
    const solid = units.map(u => (u.id === 'f' ? { ...u, defenceStar: false } : u));
    assert.ok(Math.abs(unit(E.apply(run(battle(solid), activate('a')), { type: 'withdraw', targetId: 'e' }), 'a').y - 409) < 1e-6, 'without loose formation it stops 1 px short of f');
});
