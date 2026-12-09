// V5.3 No-Pivot Charge (experimental, designer 2026-12-09; internal name 'v53n'): V5.3 with only the Charge changed.
// - A charging unit can't pivot at all, not even at the start: a unit that has pivoted this activation can't charge.
// - It may make contact with whichever edge it touches, wherever it started.
// - It may end touching more than one enemy; the free strike is against any one of them.
// - There is no Withdraw: an engaged unit can only Strike, even the Master Tactician's.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');
const AI = require('../ai');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 2, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, rules = 'v53n') {
    let s = E.createGame({ units, seed: 1, rules, terrain: [] });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = 'p1'; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    return s;
}
const activate = id => ({ type: 'activate', unitId: id });
const pivot = degrees => ({ type: 'pivot', degrees });
const unit = (s, id) => s.units.find(u => u.id === id);
const forward = s => E.unitOptions(s, 'a').forward;
// e faces north (front edge y = 400, x 400-460); a faces south, 2" above it, square on.
const ahead = (o = {}) => [U('a', 'p1', 400, 320, { angle: 180, ...o }), U('e', 'p2', 400, 400)];

test('V5.3 No-Pivot Charge: its own rule set, built on V5.3', () => {
    assert.equal(E.normalizeRules('v53n'), 'v53n');
    assert.equal(E.rulesName('v53n'), 'V5.3 No-Pivot Charge');
    const s = battle(ahead());
    assert.ok(E.noPivotCharge(s) && E.v53Rules(s) && E.v5Rules(s) && !E.straightCharge(s) && !E.placedCharge(s) && !E.multiEdge(s) && !E.v54Rules(s) && !E.v55Rules(s) && !E.campRules(s));
    assert.ok(!E.noPivotCharge(battle(ahead(), 'v53')));
});

test('V5.3 No-Pivot Charge: straight ahead, it charges, ends where it touched and strikes free', () => {
    let s = run(battle(ahead()), activate('a'));
    const lim = forward(s);
    assert.ok(lim.charge && Math.abs(lim.max - 2) < 0.01, lim.reason);
    s = run(s, { type: 'move', inches: lim.max });
    assert.ok(s.activation.charged && s.activation.freeStrike);
    assert.equal(unit(s, 'a').angle, 180);
    assert.ok(E.unitOptions(s, 'a').strike.some(t => t.id === 'e'));
});

test('V5.3 No-Pivot Charge: a pivot before moving rules the charge out; V5.3 allows it', () => {
    for (const [rules, can] of [['v53n', false], ['v53', true]]) {
        const s = run(battle(ahead(), rules), activate('a'), pivot(5)), lim = forward(s);
        assert.equal(Boolean(lim.charge), can, rules);
        if (!can) {
            assert.match(lim.reason, /pivoted/);
            assert.ok(lim.max > 1.5 && lim.max < 2, `marches up to it: ${lim.max}`);
            const after = run(s, { type: 'move', inches: lim.max });
            assert.ok(!after.activation?.charged && E.enemiesTouching(after, unit(after, 'a')).length === 0);
        }
    }
});

test('V5.3 No-Pivot Charge: pivoting there and back still rules it out, and so does a pivot part-way', () => {
    assert.ok(!forward(run(battle(ahead()), activate('a'), pivot(10), pivot(-10))).charge);
    const part = run(battle(ahead()), activate('a'), { type: 'move', inches: 0.5 });
    assert.ok(forward(part).charge, 'straight on after stopping part-way is the same straight run');
    assert.ok(!forward(run(part, pivot(5))).charge);
});

test('V5.3 No-Pivot Charge: a pivot in an earlier activation doesn’t matter', () => {
    let s = run(battle([U('a', 'p1', 400, 320, { angle: 90 }), U('e', 'p2', 400, 400)]), activate('a'), pivot(90), { type: 'endActivation' });
    s = JSON.parse(JSON.stringify(s)); s.turnStep = 0; s.activation = null; unit(s, 'a').activated = false;
    assert.ok(forward(run(s, activate('a'))).charge);
});

test('V5.3 No-Pivot Charge: any edge, wherever it started', () => {
    // The line from a's front to e's centre crosses e's front, but a's run meets e's left flank: V5.3 refuses, this allows.
    const units = [U('a', 'p1', 340, 360, { angle: 90 }), U('e', 'p2', 400, 400)];
    assert.ok(E.lineThroughFront(units[0], units[1]), 'setup');
    assert.ok(!forward(run(battle(units, 'v53'), activate('a'))).charge);
    let s = run(battle(units), activate('a'));
    const lim = forward(s);
    assert.ok(lim.charge, lim.reason);
    s = run(s, { type: 'move', inches: lim.max });
    assert.ok(s.activation.charged && E.shaken(s, unit(s, 'e')), 'on its flank: e is Shaken');
    // Rear too.
    const rear = battle([U('a', 'p1', 400, 480), U('e', 'p2', 400, 400)]);
    assert.equal(forward(run(rear, activate('a'))).charge.edge, 2);
});

test('V5.3 No-Pivot Charge: everything else is V5.3 (range, shooting first)', () => {
    assert.ok(!forward(run(battle(ahead({ pace: 1 })), activate('a'))).charge, 'out of Pace');
    const shot = run(battle(ahead({ shoot: 2, range: 10 })), activate('a'), { type: 'shoot', targetId: 'e' });
    assert.ok(!shot.activation || !forward(shot).charge);
});

test('V5.3 No-Pivot Charge: it may end touching two enemies, and strikes either; V5.3 refuses', () => {
    const two = (o = {}) => [U('a', 'p1', 432, 320, { angle: 180 }), U('e', 'p2', 400, 400), U('g', 'p2', 464, 400, o)];
    assert.match(forward(run(battle(two(), 'v53'), activate('a'))).reason, /it would touch/);
    let s = run(battle(two()), activate('a'));
    const lim = forward(s);
    assert.deepEqual([...lim.charge.targets].sort(), ['e', 'g']);
    assert.deepEqual(lim.charge.edges, { e: 0, g: 0 });
    s = run(s, { type: 'move', inches: lim.max });
    assert.deepEqual(E.unitOptions(s, 'a').strike.filter(t => t.ok).map(t => t.id).sort(), ['e', 'g']);
    for (const id of ['e', 'g']) {
        const after = run(s, { type: 'strike', targetId: id });
        assert.ok(!after.activation?.freeStrike, 'one free strike only');
        assert.throws(() => run(after, { type: 'strike', targetId: id === 'e' ? 'g' : 'e' }));
    }
    // Each enemy's own edge counts: g has its back to a, e its front.
    assert.deepEqual(forward(run(battle(two({ angle: 180 })), activate('a'))).charge.edges, { e: 0, g: 2 });
    // A friend in the way still stops it.
    const friend = two(); friend[2].owner = 'p1';
    assert.ok(!forward(run(battle(friend), activate('a'))).charge);
});

test('V5.3 No-Pivot Charge: no Withdraw, even for the Master Tactician; V5.3 allows it', () => {
    const touching = [U('a', 'p1', 400, 360, { angle: 180 }), U('e', 'p2', 400, 400)];
    for (const [rules, can] of [['v53n', false], ['v53', true]]) {
        const s = run(battle(touching, rules), activate('a')), o = E.unitOptions(s, 'a');
        assert.equal(s.master, 'p1');
        assert.equal(Boolean(o.withdrawFree), can, rules);
        assert.equal(o.backward.max > 0, can, rules);
        const back = { type: 'move', inches: 2, backwards: true };
        if (can) run(s, back);
        assert.ok(o.strike.some(t => t.id === 'e' && t.ok));
        if (!can) {
            for (const action of [back, pivot(20)]) assert.throws(() => run(s, action), /only Strike/);
            assert.throws(() => run(s, { type: 'withdraw', targetId: 'e' }), /no Withdraw/);
            const acts = E.legalActions(s).map(x => x.type);
            assert.ok(!acts.includes('move') && !acts.includes('pivot') && !acts.includes('withdraw'), acts.join());
        }
    }
});

test('V5.3 No-Pivot Charge: the AI plays it legally, and charges what is straight ahead', () => {
    const s = battle([U('a', 'p1', 400, 320, { angle: 180, melee: 6 }), U('e', 'p2', 400, 400, { strain: 5, melee: 1 })]);
    unit(s, 'e').strain = 5;
    const { actions } = AI.choose(s, 'p1', { level: 'normal', random: () => 0.5 });
    assert.ok(actions.some(a => a.type === 'strike'), JSON.stringify(actions));
    run(s, ...actions.filter(a => a.type !== 'endActivation'));
});
