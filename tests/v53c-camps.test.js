// V5.3 Camps (rulebook rulebook/index-v5.3.html, designer 2026-11-30; internal name 'v53c'): V5.3 where you win by
// destroying the enemy camp.
// - Each camp is a card like a unit's (landscape), placed before drafting, centred against the back edge of its
//   deployment zone (6" back from the deployment line). Defence 4* (Loose Formation).
// - Units can't touch a camp except by charging it (it is the declared target). A unit touching an enemy camp is engaged.
// - Camps can be charged, shot and struck. At 7 strain a camp is destroyed and its owner loses at once.
// - App's reading: routs don't end the battle, except that a side with no units left loses.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: owner === 'p2' ? 180 : 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
const H = 720, W = 960, PX = E.PX;
function battle(units) {
    let s = E.createGame({ units, seed: 1, rules: 'v53c', terrain: [], firstPick: 'p2' });   // tied bids: Player 1 is Master Tactician
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s.hypothetical = true;   // lets a test fix the dice
    return s;
}
const unit = (s, id) => s.units.find(u => u.id === id);
const campAt = p => E.campOf(E.createGame({ rules: 'v53c' }), p);

test('V5.3 Camps: its own rule set, built on V5.3', () => {
    assert.equal(E.normalizeRules('v53c'), 'v53c');
    assert.equal(E.rulesName('v53c'), 'V5.3 Camps');
    const s = battle([U('a', 'p1', 100, 500), U('e', 'p2', 800, 100)]);
    assert.ok(E.campRules(s) && E.v53Rules(s) && E.v5Rules(s));
    assert.ok(!E.createGame({ rules: 'v53' }).units.some(u => u.camp));
});

test('V5.3 Camps: each camp is a landscape card centred against the back edge of its zone, facing the enemy, Defence 4*', () => {
    const s = E.createGame({ units: [U('a', null, 100, 300), U('b', null, 300, 300)], rules: 'v53c', terrain: [] });
    const c1 = E.campOf(s, 'p1'), c2 = E.campOf(s, 'p2');
    assert.equal(s.phase, 'draft', 'placed before drafting');
    for (const c of [c1, c2]) {
        assert.ok(c.w > c.h, 'landscape');
        assert.ok(Math.abs(c.x + c.w / 2 - W / 2) < 1e-9, 'centred');
        assert.equal(c.defence, 4); assert.equal(c.defenceStar, true);
    }
    assert.ok(Math.abs(c1.y + c1.h - H) < 1e-9 && c1.angle === 0, 'p1: against the bottom edge, facing up');
    assert.ok(c2.y === 0 && c2.angle === 180, 'p2: against the top edge, facing down');
    const s1 = { ...s, draft: { ...s.draft, picker: 'p1' } };
    assert.match(E.deployError(s1, unit(s, 'a'), { x: c1.x, y: c1.y - 40, angle: 0 }), /touch/, 'units deploy clear of it');
});

test('V5.3 Camps: a camp is not part of the army and can’t act', () => {
    const s = battle([U('a', 'p1', 100, 500), U('b', 'p1', 300, 500), U('e', 'p2', 800, 100)]);
    assert.deepEqual(s.starting, { p1: 2, p2: 1 });
    assert.ok(!E.legalActions(s).some(a => a.unitId === 'camp-p1'));
    assert.throws(() => E.apply(s, { type: 'activate', unitId: 'camp-p1' }), /camp/);
});

test('V5.3 Camps: a unit may charge the enemy camp, strike it for free, and is then engaged', () => {
    const c = campAt('p2');
    let s = run(battle([U('a', 'p1', c.x + 5, c.y + c.h + 4 * PX), U('e', 'p2', 800, 300)]), { type: 'activate', unitId: 'a' });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge && lim.charge.targets.includes('camp-p2'), lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(s.activation.freeStrike);
    assert.ok(E.enemiesTouching(s, unit(s, 'a')).some(v => v.camp), 'engaged with the camp');
    s = E.apply(s, { type: 'strike', targetId: 'camp-p2', forcedStrain: 2 });
    assert.equal(E.campOf(s, 'p2').strain, 2);
});

test('V5.3 Camps: a unit that has shot can’t march into contact with the camp', () => {
    const c = campAt('p2');
    const s = run(battle([U('a', 'p1', c.x + 5, c.y + c.h + 4 * PX, { shoot: 2, range: 12 }), U('e', 'p2', 800, 300)]), { type: 'activate', unitId: 'a' });
    const shot = E.apply(s, { type: 'shoot', targetId: 'camp-p2', forcedStrain: 0 });
    assert.ok(E.unitOptions(shot, 'a').forward.max < 4, 'stops short of the camp');
});

test('V5.3 Camps: shooting a camp always needs 6s (Loose Formation)', () => {
    const c = campAt('p2');
    const s = run(battle([U('a', 'p1', c.x + 5, c.y + c.h + 6 * PX, { shoot: 3, range: 12 }), U('e', 'p2', 800, 300)]), { type: 'activate', unitId: 'a' });
    const t = E.unitOptions(s, 'a').shoot.find(x => x.id === 'camp-p2');
    assert.ok(t && t.ok, t && t.reason);
    assert.equal(t.preview.tn, 6);
});

test('V5.3 Camps: a friendly unit may march through its own camp (Loose Formation)', () => {
    const c = campAt('p1');
    // a stands in front of its own camp, facing it, and marches back through it towards... the edge has no room, so
    // check the March may cross the camp's card at all.
    const s = run(battle([U('a', 'p1', c.x + 5, c.y - 50, { angle: 180, pace: 8 }), U('e', 'p2', 800, 100)]), { type: 'activate', unitId: 'a' });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.max > 0.4, `it isn't stopped at the camp's edge (${lim.max})`);
});

test('V5.3 Camps: destroying the enemy camp wins at once', () => {
    const c = campAt('p2');
    let s = run(battle([U('a', 'p1', c.x + 5, c.y + c.h + 4 * PX), U('e', 'p2', 800, 300)]), { type: 'activate', unitId: 'a' });
    s = E.apply(s, { type: 'move', inches: E.unitOptions(s, 'a').forward.max });
    s = E.apply(s, { type: 'strike', targetId: 'camp-p2', forcedStrain: 7 });
    assert.equal(s.phase, 'finished');
    assert.equal(s.winner, 'p1');
    assert.equal(s.winBy, 'camp');
});

test('V5.3 Camps: routs don’t end the battle until a side has no units left', () => {
    const s = battle([U('a', 'p1', 100, 500), U('b', 'p1', 300, 500), U('c', 'p1', 500, 500), U('e', 'p2', 800, 100)]);
    assert.equal(E.routsToLose(s, 'p1'), 3);
    assert.equal(E.routsToLose(s, 'p2'), 1);
});
