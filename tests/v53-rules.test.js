// V5.3 (experimental, designer 2026-11-29; internal name 'v53'): V5.2 with two changes.
// - Charge: the charger just ends its move where it first touches the target. No hinge, no slide, no pivot afterwards.
// - Withdraw: an engaged unit of the Master Tactician (or, since 2026-12-05, any unit not touching an enemy's front)
//   simply Marches out of contact, any way it likes (moves and pivots
//   as usual, touching nothing new); the activation can't end while it still touches an enemy.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, rules = 'v53', master = 'p1') {
    let s = E.createGame({ units, seed: 1, rules, terrain: [] });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = master; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    return s;
}
const activate = id => ({ type: 'activate', unitId: id });
const unit = (s, id) => s.units.find(u => u.id === id);
const touching = (s, a, b) => E.geometry.polyDist(E.geometry.rect(unit(s, a)), E.geometry.rect(unit(s, b))) <= 0.5;

test('V5.3: is its own rule set, built on V5.2', () => {
    assert.equal(E.normalizeRules('v53'), 'v53');
    assert.equal(E.rulesName('v53'), 'V5.3');
    const s = battle([U('a', 'p1', 400, 400), U('e', 'p2', 800, 40)]);
    assert.ok(E.v53Rules(s) && E.v5Rules(s) && E.v4Rules(s) && !E.v4Only(s) && E.hillsSlow(s));
    assert.ok(!E.v53Rules(battle([U('a', 'p1', 400, 400), U('e', 'p2', 800, 40)], 'v5')));
});

test('V5.3: a charge stops where it first touches, at its own angle, with no hinge or slide', () => {
    const units = [U('a', 'p1', 400, 400, { angle: 20 }), U('e', 'p2', 430, 280, { angle: 180 })];
    const start = run(battle(units), activate('a'));
    const lim = E.unitOptions(start, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    const s = E.apply(start, { type: 'move', inches: lim.max });
    const a = unit(s, 'a'), f = E.geometry.forwardOf(unit(start, 'a'));
    assert.equal(a.angle, 20, 'no hinge: still at its own angle');
    assert.ok(Math.abs(a.x - (400 + f.x * lim.max * E.PX)) < 1e-6 && Math.abs(a.y - (400 + f.y * lim.max * E.PX)) < 1e-6, 'no slide: straight along its line');
    assert.ok(touching(s, 'a', 'e'));
    assert.ok(s.activation.charged && s.activation.freeStrike);
    // V5.2, same position: it hinges flush.
    const old = run(battle(units, 'v5'), activate('a'));
    const v5 = E.apply(old, { type: 'move', inches: E.unitOptions(old, 'a').forward.max });
    assert.equal(((unit(v5, 'a').angle % 360) + 360) % 360, 0, 'V5.2 lines up flush');
});

test('V5.3: no pivot after a charge', () => {
    const start = run(battle([U('a', 'p1', 400, 400, { angle: 20, mobility: 2 }), U('e', 'p2', 430, 280, { angle: 180 })]), activate('a'));
    const s = E.apply(start, { type: 'move', inches: E.unitOptions(start, 'a').forward.max });
    assert.equal(E.unitOptions(s, 'a').pivot.remaining, 0);
    assert.throws(() => E.apply(s, { type: 'pivot', degrees: -20 }), /charged/);
});

test('V5.3: the Master Tactician’s engaged unit withdraws by marching out of contact, then may carry on its March', () => {
    // e is flush against a's front.
    const start = run(battle([U('a', 'p1', 400, 400), U('e', 'p2', 400, 360, { angle: 180 })]), activate('a'));
    const o = E.unitOptions(start, 'a');
    assert.deepEqual(o.withdraw, [], 'no Withdraw order');
    assert.equal(o.withdrawFree, true);
    assert.equal(o.strike.length, 1, 'it may still Strike instead');
    assert.ok(Math.abs(o.backward.max - 3) < 1e-6, `back up to half Pace (${o.backward.max})`);
    assert.equal(o.forward.max, 0, 'not forwards into the enemy');
    assert.throws(() => E.apply(start, { type: 'withdraw', targetId: 'e' }), /a Withdraw is a March/);
    let s = E.apply(start, { type: 'move', inches: 1, backwards: true });
    assert.ok(s.activation.withdraw);
    assert.equal(E.unitOptions(s, 'a').strike.length, 0, 'no strike once it has started to withdraw');
    s = E.apply(s, { type: 'pivot', degrees: 90 });
    assert.equal(unit(s, 'a').angle, 90, 'pivots as in any March');
    s = E.apply(s, { type: 'move', inches: 1, backwards: true });
    assert.throws(() => E.apply(s, { type: 'move', inches: 0.5 }), /forwards and backwards|can’t move/);
    s = E.apply(s, { type: 'endActivation' });
    assert.equal(s.activation, null);
});

test('V5.3: a Withdraw can’t end in contact, and only the Master Tactician may Withdraw', () => {
    // e (turned to face left) touches a's right flank; backing 0.5″ leaves them touching.
    const units = [U('a', 'p1', 400, 400), U('e', 'p2', 450, 400, { angle: 270 })];
    let s = run(battle(units), activate('a'));
    assert.ok(touching(s, 'a', 'e'));
    s = E.apply(s, { type: 'move', inches: 0.5, backwards: true });
    assert.ok(E.withdrawUnfinished(s));
    assert.throws(() => E.apply(s, { type: 'endActivation' }), /march out of contact/);
    assert.ok(!E.legalActions(s).some(a => a.type === 'endActivation'));
    s = E.apply(s, { type: 'move', inches: 2.5, backwards: true });
    assert.ok(!touching(s, 'a', 'e'));
    s = E.apply(s, { type: 'endActivation' });
    assert.equal(s.activation, null);
    // Not the Master Tactician: engaged, so it can only Strike.
    const other = battle(units, 'v53', 'p2'); other.turnStep = 1;
    const theirs = run(other, activate('a'));
    const o = E.unitOptions(theirs, 'a');
    assert.equal(o.backward.max, 0); assert.equal(o.pivot.remaining, 0); assert.ok(!o.withdrawFree);
});

test('V5.3: a withdrawing unit can’t charge or shoot, and may withdraw from more than one enemy', () => {
    // e touches a's right flank, h its left; x is ahead within charge reach.
    const units = [U('a', 'p1', 400, 400, { shoot: 3, range: 20 }), U('e', 'p2', 450, 400, { angle: 270 }), U('h', 'p2', 350, 400, { angle: 90 }),
        U('x', 'p2', 400, 300, { angle: 180 })];
    let s = run(battle(units), activate('a'));
    assert.ok(touching(s, 'a', 'e') && touching(s, 'a', 'h'), 'touching two enemies');
    let o = E.unitOptions(s, 'a');
    assert.ok(o.withdrawFree && o.forward.max > 0, 'it may still Withdraw');
    assert.equal(o.forward.charge, null, 'no charge while withdrawing');
    assert.match(o.forward.reason, /Withdraw can’t touch an enemy/);
    assert.throws(() => E.apply(s, { type: 'move', inches: o.forward.max + 0.5 }));
    s = E.apply(s, { type: 'move', inches: 2.8 });
    assert.ok(!touching(s, 'a', 'e') && !touching(s, 'a', 'h'), 'out of contact with both');
    o = E.unitOptions(s, 'a');
    assert.deepEqual(o.shoot, [], 'no Shoot after a Withdraw');
    assert.throws(() => E.apply(s, { type: 'shoot', targetId: 'x' }));
});

test('V5.3: an engaged unit may start its Withdraw with a pivot where it has room', () => {
    // Front corner contact: e's corner touches a's front edge near its right end, so a can pivot anticlockwise away.
    const start = run(battle([U('a', 'p1', 400, 400, { mobility: 1 }), U('e', 'p2', 450, 360, { angle: 180 })]), activate('a'));
    assert.ok(touching(start, 'a', 'e'));
    const lim = E.unitOptions(start, 'a').pivot;
    assert.ok(lim.remaining > 0, lim.reason);
});

test('V5.3 (2026-12-05): only touching an enemy’s front traps a unit; touching just its flank doesn’t', () => {
    // a's front lies along e's lower flank (e faces right); e's front touches nothing.
    const units = [U('a', 'p1', 400, 400), U('e', 'p2', 420, 350, { angle: 90 })];
    const notMT = battle(units, 'v53', 'p2'); notMT.turnStep = 1;   // p1 acts, but p2 is Master Tactician
    let s = run(notMT, activate('a'));
    assert.ok(touching(s, 'a', 'e'), 'setup: in contact');
    assert.ok(!E.frontHeld(s, unit(s, 'a')), 'setup: a touches only e’s flank');
    const o = E.unitOptions(s, 'a');
    assert.ok(o.withdrawFree && o.backward.max > 0, 'a may March away though not the Master Tactician');
    assert.equal(o.strike.length, 1, 'or Strike');
    s = E.apply(s, { type: 'move', inches: 3, backwards: true });
    assert.ok(!touching(s, 'a', 'e'));
    // e, whose flank a's front touches, is trapped unless its side is Master Tactician.
    const eTurn = battle(units, 'v53', 'p1'); eTurn.turnStep = 1;
    const held = E.unitOptions(run(eTurn, activate('e')), 'e');
    assert.ok(!held.withdrawFree && held.backward.max === 0 && held.pivot.remaining === 0);
    assert.match(held.backward.reason, /enemy’s front/);
});
