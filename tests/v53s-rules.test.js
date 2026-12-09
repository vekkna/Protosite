// V5.3 Straight Charge (experimental, designer 2026-12-08; internal name 'v53s'): V5.3 with only the Charge changed.
// - At the start of the charge, measure from the centre of the charger's front edge towards the target's centre, up to the
//   target (the aim line). If it is no more than the charger's Pace, the target is in range, and that is never measured
//   again. If the line crosses slowing terrain, the usual 4" limit applies.
// - The line, all the way to the target's centre, may cross nothing but the target: not the charger itself (so nothing
//   behind its front edge can be charged), another unit or impassable terrain.
// - The same line picks the legal edges: if it meets the target's front, only the front may be charged.
// - The charger may pivot once at most (none with Mobility 0) before it moves.
// - Then it moves straight forwards into contact with a legal edge, however far that is. Once it moves it can't pivot. If
//   it would hit anything else first, it can't charge that unit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, terrain = [], rules = 'v53s') {
    let s = E.createGame({ units, seed: 1, rules, terrain });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = 'p1'; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    return s;
}
const activate = id => ({ type: 'activate', unitId: id });
const unit = (s, id) => s.units.find(u => u.id === id);
const touching = (s, a, b) => E.geometry.polyDist(E.geometry.rect(unit(s, a)), E.geometry.rect(unit(s, b))) <= 0.5;
// A target `gap` inches straight ahead of a (a at y 400 facing up, both 40 px deep).
const ahead = (gap, o = {}) => U('e', 'p2', 400, 400 - 40 - gap * E.PX, { angle: 180, ...o });

test('V5.3 Straight Charge: its own rule set, built on V5.3', () => {
    assert.equal(E.normalizeRules('v53s'), 'v53s');
    assert.equal(E.rulesName('v53s'), 'V5.3 Straight Charge');
    const s = battle([U('a', 'p1', 400, 400), ahead(10)]);
    assert.ok(E.straightCharge(s) && E.v53Rules(s) && E.v5Rules(s) && !E.v54Rules(s) && !E.v55Rules(s) && !E.campRules(s));
    assert.ok(!E.straightCharge(battle([U('a', 'p1', 400, 400), ahead(10)], [], 'v53')));
});

test('V5.3 Straight Charge: in range when the aim line is no longer than Pace', () => {
    let s = run(battle([U('a', 'p1', 400, 400), ahead(5.9)]), activate('a'));
    let lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    assert.ok(Math.abs(lim.max - 5.9) < 0.01);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(touching(s, 'a', 'e') && s.activation.charged);

    s = run(battle([U('a', 'p1', 400, 400), ahead(6.2)]), activate('a'));
    lim = E.unitOptions(s, 'a').forward;
    assert.ok(!lim.charge && lim.max <= 6 + 1e-6);
    assert.ok(!E.chargeReach(s, unit(s, 'a'), s.activation, unit(s, 'e')).ok);
});

test('V5.3 Straight Charge: range runs from the front-edge centre to the target’s centre, not the shortest gap', () => {
    // Off to the side: the shortest gap is about 5.1", but the aim line to the target's centre is 6.3".
    let s = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 505, 265, { angle: 90 })]), activate('a'));
    const r = E.chargeReach(s, unit(s, 'a'), s.activation, unit(s, 'e'));
    assert.ok(E.geometry.polyDist(E.geometry.rect(unit(s, 'a')), E.geometry.rect(unit(s, 'e'))) / E.PX < 6);
    assert.ok(Math.abs(r.gap - 6.3) < 0.01 && !r.ok);
    assert.deepEqual(r.line[0], { x: 430, y: 400 }, 'from the centre of the front edge');
    // Behind: measured from the front, so the charger's own depth (2") counts.
    s = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 400, 520)]), activate('a'));
    assert.ok(Math.abs(E.chargeReach(s, unit(s, 'a'), s.activation, unit(s, 'e')).gap - 6) < 0.01);
});

test('V5.3 Straight Charge: the aim line picks the legal edges', () => {
    for (const [x, y, angle] of [[400, 260, 180], [400, 260, 0], [480, 280, 90], [600, 250, 225]]) {
        const s = battle([U('a', 'p1', 400, 400), U('e', 'p2', x, y, { angle })]);
        const r = E.chargeReach(s, unit(s, 'a'), null, unit(s, 'e'));
        assert.equal(r.front, E.chargeEdges(unit(s, 'a'), unit(s, 'e')).length === 1, `${x},${y},${angle}`);
    }
});

test('V5.3 Straight Charge: once in range, the straight run may be longer than Pace', () => {
    // Real card sizes: the aim line is just under 6", but after a 15° pivot the run in is about 8.4".
    const W = 88 / 25.4 * E.PX, H = 63 / 25.4 * E.PX;
    const units = [U('a', 'p1', 400, 400, { w: W, h: H }), U('e', 'p2', 416.91045882967785, 214.0815503960855, { w: W, h: H, angle: 241 })];
    const start = run(battle(units), activate('a'));
    const r = E.chargeReach(start, unit(start, 'a'), start.activation, unit(start, 'e'));
    assert.ok(r.ok && r.gap < 6, `aim ${r.gap}`);
    const s = E.apply(start, { type: 'pivot', degrees: -15 });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    assert.ok(lim.max > 8, `run ${lim.max}`);
    assert.ok(lim.chargeBeyond <= 6 + 1e-6, 'a March still stops at Pace');
    assert.throws(() => E.apply(s, { type: 'move', inches: (lim.chargeBeyond + lim.max) / 2 }), /a charge goes all the way into contact/);
    const done = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(touching(done, 'a', 'e') && done.activation.charged);
    assert.ok(E.unitOptions(done, 'a').pivot.remaining === 0 || E.unitOptions(done, 'a').pivot.left === 0, 'no pivot after the charge');
});

test('V5.3 Straight Charge: a unit that has moved can’t charge', () => {
    let s = run(battle([U('a', 'p1', 400, 400), ahead(5)]), activate('a'), { type: 'move', inches: 1 });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(!lim.charge);
    assert.ok(lim.max < 4);
    assert.match(lim.reason, /has moved can’t charge/);
});

test('V5.3 Straight Charge: anything else in the way first means no charge', () => {
    const units = [U('a', 'p1', 400, 400), ahead(5.5), U('f', 'p1', 400, 300, { w: 20, h: 10 })];
    const s = run(battle(units), activate('a'));
    assert.ok(!E.unitOptions(s, 'a').forward.charge);
});

test('V5.3 Straight Charge: slowing terrain on the aim line cuts the range to 4"', () => {
    const units = [U('a', 'p1', 400, 400), ahead(5)];
    // a's front-edge centre is (430, 400); the line runs straight up x = 430.
    const onLine = [{ id: 'w', type: 'forest', x: 420, y: 340, w: 20, h: 20 }];
    let s = run(battle(units, onLine), activate('a'));
    let r = E.chargeReach(s, unit(s, 'a'), s.activation, unit(s, 'e'));
    assert.ok(r.slowed && r.limit === 4 && !r.ok);
    let lim = E.unitOptions(s, 'a').forward;
    assert.ok(!lim.charge);
    assert.match(lim.reason, /out of charge range.*the line crosses slowing terrain/);
    // A Pace asterisk ignores it.
    s = run(battle([U('a', 'p1', 400, 400, { paceStar: true }), ahead(5)], onLine), activate('a'));
    assert.ok(E.unitOptions(s, 'a').forward.charge);
    // In the lane but off the line: not slowed (only the line counts).
    s = run(battle(units, [{ id: 'w', type: 'forest', x: 445, y: 340, w: 14, h: 14 }]), activate('a'));
    assert.ok(!E.chargeReach(s, unit(s, 'a'), s.activation, unit(s, 'e')).slowed);
    assert.ok(E.unitOptions(s, 'a').forward.charge);
    // Within 4" it doesn't matter.
    s = run(battle([U('a', 'p1', 400, 400), ahead(3.5)], [{ id: 'w', type: 'forest', x: 420, y: 350, w: 20, h: 20 }]), activate('a'));
    assert.ok(E.unitOptions(s, 'a').forward.charge);
});

test('V5.3 Straight Charge: the line may cross nothing but the target', () => {
    const reach = (units, terrain = []) => { const s = battle(units, terrain); return E.chargeReach(s, unit(s, 'a'), null, unit(s, 'e')); };
    // A friend on the line blocks, even though a turned lane could go round it.
    let r = reach([U('a', 'p1', 400, 400), ahead(5), U('f', 'p1', 420, 340, { w: 20, h: 10 })]);
    assert.ok(r.blocked && r.blocker.id === 'f' && !r.ok);
    // So does another enemy, and impassable terrain.
    assert.equal(reach([U('a', 'p1', 400, 400), ahead(5), U('g', 'p2', 420, 340, { w: 20, h: 10 })]).blocker.id, 'g');
    assert.equal(reach([U('a', 'p1', 400, 400), ahead(5)], [{ id: 'm', type: 'mountain', x: 415, y: 335, w: 30, h: 30 }]).blocker.type, 'mountain');
    // A friend in loose formation doesn't (a move may pass through it).
    assert.ok(reach([U('a', 'p1', 400, 400), ahead(5), U('f', 'p1', 420, 340, { w: 20, h: 10, defenceStar: true })]).ok);
    // Something off the line doesn't, even if it is in the lane.
    assert.ok(reach([U('a', 'p1', 400, 400), ahead(5), U('f', 'p1', 445, 340, { w: 10, h: 10 })]).ok);
});

test('V5.3 Straight Charge: nothing behind the charger’s front can be charged (the line would cross the charger)', () => {
    const reach = e => { const s = battle([U('a', 'p1', 400, 400), e]); return E.chargeReach(s, unit(s, 'a'), null, unit(s, 'e')); };
    assert.equal(reach(U('e', 'p2', 400, 480)).blocker, 'self', 'behind');
    assert.equal(reach(U('e', 'p2', 480, 400, { angle: 270 })).blocker, 'self', 'level with its flank');
    assert.ok(reach(U('e', 'p2', 480, 330, { angle: 270 })).ok, 'ahead of its front, off to the side');
    // And the reason is shown when the unit turns to face it.
    const s = run(battle([U('a', 'p1', 400, 400, { mobility: 2 }), U('e', 'p2', 400, 480)]), activate('a'), { type: 'pivot', degrees: 90 }, { type: 'pivot', degrees: 90 });
    assert.ok(!E.unitOptions(s, 'a').forward.charge);
});

test('V5.3 Straight Charge: one pivot at most before a charge, and none with Mobility 0', () => {
    const units = mob => [U('a', 'p1', 400, 400, { mobility: mob }), U('e', 'p2', 490, 285, { angle: 90 })];
    // Mobility 2: one 60° pivot and the charge is on; the same facing reached in two pivots is not.
    let s = run(battle(units(2)), activate('a'), { type: 'pivot', degrees: 60 });
    assert.ok(E.unitOptions(s, 'a').forward.charge);
    s = run(battle(units(2)), activate('a'), { type: 'pivot', degrees: 30 }, { type: 'pivot', degrees: 30 });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(!lim.charge);
    // Mobility 0: the extra pivot for not moving is allowed, but then it can't move at all, let alone charge.
    s = run(battle([U('a', 'p1', 400, 400, { mobility: 0 }), ahead(5)]), activate('a'));
    assert.ok(E.unitOptions(s, 'a').forward.charge, 'straight ahead needs no pivot');
});

test('V5.3 Straight Charge: range is measured where the charge began, before pivots', () => {
    const units = [U('a', 'p1', 400, 400), U('e', 'p2', 490, 285, { angle: 90 })];
    const start = run(battle(units), activate('a'));
    const s = E.apply(start, { type: 'pivot', degrees: 60 });
    assert.deepEqual(s.activation.startPose, { x: 400, y: 400, angle: 0 });
    const before = E.chargeReach(start, unit(start, 'a'), start.activation, unit(start, 'e'));
    const after = E.chargeReach(s, unit(s, 'a'), s.activation, unit(s, 'e'));
    assert.ok(Math.abs(before.gap - after.gap) < 1e-9);
});
