// V5.3 Placed Charge (experimental, designer 2026-12-09; internal name 'v53h'): V5.3 with only the Charge changed.
// - Legal edges as in V5.3: if the line from the centre of the charger's front edge to the target's centre (where the
//   Manoeuvre began) crosses the target's front, only the front; otherwise any edge.
// - The charge must end its move touching a legal edge, or one of its corners. It may touch other parts too.
// - Then place the charger flush against that edge, with the two points that first touched as close together as
//   possible (two legal edges at a corner: the one needing the smaller turn, or the other if that has no room). If
//   there's no room, or only corner-to-corner contact is possible, the charge is not allowed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, rules = 'v53h') {
    let s = E.createGame({ units, seed: 1, rules });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = 'p1'; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    return s;
}
const activate = id => ({ type: 'activate', unitId: id });
const unit = (s, id) => s.units.find(u => u.id === id);
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
// Length (px) of the stretch where a's front edge lies along e's front edge (both straight lines y = const here).
function sharedFront(s, a, e) {
    const [f0, f1] = E.geometry.rect(unit(s, a)), [t0, t1] = E.geometry.rect(unit(s, e));
    if (!near(f0.y, t0.y, 0.05) || !near(f1.y, t0.y, 0.05)) return 0;
    return Math.max(0, Math.min(Math.max(f0.x, f1.x), Math.max(t0.x, t1.x)) - Math.max(Math.min(f0.x, f1.x), Math.min(t0.x, t1.x)));
}
// Target e faces north (front edge y = 400, x 400-460). Charger a faces east, front-edge centre 20 px (1") north of
// e's front line and 10 px (0.5") west of its flank (its front edge spans y 350-410), so the line to e's centre crosses e's front: only the front is legal. A
// straight move runs flush into e's left flank, touching the front's corner (400, 400) on the way.
const flankSquare = (o = {}) => [U('a', 'p1', 340, 360, { angle: 90, ...o }), U('e', 'p2', 400, 400)];

test('V5.3 Placed Charge: its own rule set, built on V5.3', () => {
    assert.equal(E.normalizeRules('v53h'), 'v53h');
    assert.equal(E.rulesName('v53h'), 'V5.3 Placed Charge');
    const s = battle(flankSquare());
    assert.ok(E.placedCharge(s) && E.v53Rules(s) && E.v5Rules(s) && !E.straightCharge(s) && !E.multiEdge(s) && !E.v54Rules(s) && !E.campRules(s));
    assert.ok(!E.placedCharge(battle(flankSquare(), 'v53')));
});

test('V5.3 Placed Charge: legal edges as in V5.3', () => {
    const e = U('e', 'p2', 400, 400);
    for (const [x, y, angle] of [[340, 360, 90], [300, 420, 90], [400, 500, 0], [320, 360, 90]]) {
        const a = U('a', 'p1', x, y, { angle }), s = battle([a, e]), plain = battle([a, e], 'v53');
        assert.deepEqual(E.chargeEdges(unit(s, 'a'), unit(s, 'e'), s), E.chargeEdges(unit(plain, 'a'), unit(plain, 'e'), plain), `${x},${y}`);
    }
    const s = battle([U('a', 'p1', 340, 360, { angle: 90 }), e]);
    assert.deepEqual(E.chargeEdges(unit(s, 'a'), unit(s, 'e'), s), [0]);
    assert.deepEqual(E.chargeEdges(U('a', 'p1', 300, 420, { angle: 90 }), unit(s, 'e'), s), [0, 1, 2, 3]);
});

test('V5.3 Placed Charge: Mobility 0 meeting the flank but touching the front’s corner is placed on the front', () => {
    const units = flankSquare({ mobility: 0 });
    // Plain V5.3: front only, and the move meets the flank, so no charge.
    let s = run(battle(units, 'v53'), activate('a'));
    assert.deepEqual(E.chargeEdges(unit(s, 'a'), unit(s, 'e')), [0]);
    assert.ok(!E.unitOptions(s, 'a').forward.charge);
    // Placed Charge: turned about e's front-left corner, which stays 50 px along a's front edge: flush on e's front,
    // covering 50 px of it, not slid.
    s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    assert.equal(lim.charge.edge, 0);
    assert.ok(near(lim.max, 0.5));
    s = E.apply(s, { type: 'move', inches: lim.max });
    const a = unit(s, 'a');
    assert.ok(s.activation.charged && s.activation.chargeTarget === 'e');
    assert.ok(near(((a.angle % 360) + 360) % 360, 180), `angle ${a.angle}`);
    assert.ok(near(a.x, 390) && near(a.y, 360), `at ${a.x}, ${a.y}`);
    assert.ok(near(sharedFront(s, 'a', 'e'), 50, 0.05), `shared ${sharedFront(s, 'a', 'e')}`);
    assert.ok(!E.geometry.overlapping(E.geometry.rect(a), E.geometry.rect(unit(s, 'e'))));
});

test('V5.3 Placed Charge: nothing is checked on the way to the place', () => {
    // This friend is where a hinge's swing would pass (a's rear corner, halfway round, is near (407, 336)), not where a ends.
    const units = [...flankSquare({ mobility: 0 }), U('f', 'p1', 400, 325, { w: 15, h: 20 })];
    let s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(near(unit(s, 'a').x, 390) && near(sharedFront(s, 'a', 'e'), 50, 0.05));
});

test('V5.3 Placed Charge: an angled charge ends flush where it touched, not slid to cover more', () => {
    // a faces south-ish (angle 160) above e's front, off to the east; it meets the front with a corner.
    let s = run(battle([U('a', 'p1', 440, 330, { angle: 160 }), U('e', 'p2', 400, 400)]), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    assert.equal(lim.charge.edge, 0);
    s = E.apply(s, { type: 'move', inches: lim.max });
    const a = unit(s, 'a'), c = E.geometry.centre(a);
    assert.ok(near(a.angle, 180), `angle ${a.angle}`);
    assert.ok(sharedFront(s, 'a', 'e') > 0.5 && sharedFront(s, 'a', 'e') < 60);
    assert.ok(c.x > 460, `centre x ${c.x}`);
});

test('V5.3 Placed Charge: square-on and offset, it stays where it touched', () => {
    let s = run(battle([U('a', 'p1', 430, 340, { angle: 180 }), U('e', 'p2', 400, 400)]), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge && near(lim.max, 1), lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    const a = unit(s, 'a');
    assert.ok(near(a.angle, 180) && near(a.x, 430) && near(a.y, 360));
    assert.ok(near(sharedFront(s, 'a', 'e'), 30, 0.05));
});

test('V5.3 Placed Charge: short of room, it slides the least that gives room', () => {
    // A friend stands above the right of e's front (x 405-465, y 320-360): the placed charger (y 360-400) may not touch
    // it, so it slides west until clear, covering only x 400-405 of the front.
    const units = [...flankSquare({ mobility: 0 }), U('f', 'p1', 405, 320)];
    let s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    s = E.apply(s, { type: 'move', inches: lim.max });
    const shared = sharedFront(s, 'a', 'e');
    assert.ok(shared > 4.9 && shared < 5, `shared ${shared}`);
    assert.ok(E.geometry.polyDist(E.geometry.rect(unit(s, 'a')), E.geometry.rect(unit(s, 'f'))) > 0.02);
});

test('V5.3 Placed Charge: no room, or only corner-to-corner contact, means no charge', () => {
    // Another enemy fills the space in front of e's front (x 400.3-470, y 362-398): only 0.3 px of the front is free.
    const units = [...flankSquare({ mobility: 0 }), U('g', 'p2', 400.3, 362, { w: 69.7, h: 36 })];
    const s = run(battle(units), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(!lim.charge);
    assert.ok(lim.max < 0.5, `stops short: ${lim.max}`);
    assert.match(lim.reason, /No room to place/);
});

test('V5.3 Placed Charge: where the line misses the front, any edge, placed where it touched', () => {
    // The line from a's front crosses e's left flank; after a 30-degree pivot a's run meets e's rear: charged, flush on
    // the rear (no slide: its contact stays together).
    const units = [U('a', 'p1', 348, 450, { angle: 320 }), U('e', 'p2', 400, 400)];
    let s = E.apply(run(battle(units), activate('a')), { type: 'pivot', degrees: 30 });
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    assert.equal(lim.charge.edge, 2);
    s = E.apply(s, { type: 'move', inches: lim.max });
    assert.ok(near(((unit(s, 'a').angle % 360) + 360) % 360, 0), `angle ${unit(s, 'a').angle}`);
});

test('V5.3 Placed Charge: touching more than one legal edge, the charger chooses (default: the smaller turn)', () => {
    // a faces east level with e's flank (the line meets the flank, so any edge is legal). Its front edge spans y 390-450,
    // touching e's whole left flank and the front-left and rear-left corners: flank, front and rear may all be chosen.
    const start = run(battle([U('a', 'p1', 340, 400, { angle: 90, mobility: 0 }), U('e', 'p2', 400, 400)]), activate('a'));
    const lim = E.unitOptions(start, 'a').forward;
    assert.ok(lim.charge, lim.reason);
    assert.equal(lim.charge.edge, 3);
    assert.deepEqual(lim.charge.options.map(o => o.edge), [3, 0, 2]);
    // Default (no chargeEdge): the flank, no turn, where it touched.
    let s = E.apply(start, { type: 'move', inches: lim.max });
    assert.ok(near(unit(s, 'a').angle, 90) && near(unit(s, 'a').x, 350) && near(unit(s, 'a').y, 400));
    // Chosen: the rear, turned about e's rear-left corner, facing north.
    s = E.apply(start, { type: 'move', inches: lim.max, chargeEdge: 2 });
    const a = unit(s, 'a');
    assert.ok(near(((a.angle % 360) + 360) % 360, 0), `angle ${a.angle}`);
    assert.ok(s.activation.charged && s.log.some(l => /charges .*’s rear/.test(typeof l === 'string' ? l : l.text || '')));
    assert.ok(!E.geometry.overlapping(E.geometry.rect(a), E.geometry.rect(unit(s, 'e'))));
    // An edge it doesn't touch, or a choice on a move that isn't the charge, is refused.
    assert.throws(() => E.apply(start, { type: 'move', inches: lim.max, chargeEdge: 1 }), /can’t be placed/);
    assert.throws(() => E.apply(start, { type: 'move', inches: lim.max / 2, chargeEdge: 0 }), /Only a charge/);
    // legalActions offers each choice.
    const moves = E.legalActions(start).filter(x => x.type === 'move' && !x.backwards && Math.abs(x.inches - lim.max) < 1e-6);
    assert.deepEqual(moves.map(x => x.chargeEdge).filter(x => x !== undefined).sort(), [0, 2]);
});

test('V5.3 Placed Charge: front only means no choice, even touching the flank too', () => {
    const s = run(battle(flankSquare({ mobility: 0 })), activate('a'));
    const lim = E.unitOptions(s, 'a').forward;
    assert.ok(lim.charge && lim.charge.edge === 0 && !lim.charge.options);
    assert.throws(() => E.apply(s, { type: 'move', inches: lim.max, chargeEdge: 3 }), /can’t be placed/);
});
