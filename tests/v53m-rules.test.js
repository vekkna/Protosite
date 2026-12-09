// V5.3 Multi-Edge (experimental, designer 2026-12-08; internal name 'v53m'): V5.3 with flanks replaced.
// - Shaken: the fronts of two or more enemies touch the unit on different edges. An enemy that another unit of the
//   Shaken unit's side touches with its front is ignored.
// - Charge: an ordinary forward March ending on contact, on any edge (the front-to-centre line no longer restricts it).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

// 60 x 40 cards; angle 0 faces up the board (towards y = 0).
const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, rules = 'v53m', master = 'p1') {
    let s = E.createGame({ units, seed: 1, rules, terrain: [] });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = master; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    return s;
}
const unit = (s, id) => s.units.find(u => u.id === id);
// Target t at (400, 400) facing up: its front edge is y = 400, rear y = 440, left x = 400, right x = 460.
const T = () => U('t', 'p2', 400, 400);
const onFront = () => U('f', 'p1', 400, 360, { angle: 180 });        // faces down onto t's front
const onRear = () => U('r', 'p1', 400, 440, { angle: 0 });           // faces up onto t's rear
const onRight = () => U('s', 'p1', 450, 400, { angle: 270 });        // 60 x 40 turned (x 460-500): faces left onto t's right flank

test('V5.3 Multi-Edge: is its own rule set, built on V5.3', () => {
    assert.equal(E.normalizeRules('v53m'), 'v53m');
    assert.equal(E.rulesName('v53m'), 'V5.3 Multi-Edge');
    const s = battle([T(), onFront()]);
    assert.ok(E.multiEdge(s) && E.v53Rules(s) && E.v5Rules(s));
});

test('V5.3 Multi-Edge: one enemy on a flank does not Shake (V5.3 does)', () => {
    const units = [T(), onRight()];
    assert.equal(E.frontContactEdge(unit(battle(units), 's'), unit(battle(units), 't')), 1, 'right flank is edge 1');
    assert.equal(E.shaken(battle(units), unit(battle(units), 't')), false);
    assert.equal(E.shaken(battle(units, 'v53'), unit(battle(units, 'v53'), 't')), true);
});

test('V5.3 Multi-Edge: fronts on two different edges Shake, front and rear included', () => {
    for (const pair of [[onFront(), onRight()], [onFront(), onRear()], [onRight(), onRear()]]) {
        const s = battle([T(), ...pair]);
        assert.equal(E.shaken(s, unit(s, 't')), true, pair.map(u => u.id).join('+'));
    }
});

test('V5.3 Multi-Edge: two fronts on the same edge do not Shake', () => {
    const s = battle([U('t', 'p2', 400, 400, { w: 120 }), U('a', 'p1', 400, 360, { angle: 180 }), U('b', 'p1', 460, 360, { angle: 180 })]);
    assert.equal(E.shaken(s, unit(s, 't')), false);
});

test('V5.3 Multi-Edge: an enemy touching with its flank or rear does not count', () => {
    // r touches t's rear with r's own rear (it faces away).
    const s = battle([T(), onFront(), U('r', 'p1', 400, 440, { angle: 180 })]);
    assert.equal(E.shaken(s, unit(s, 't')), false);
});

test('V5.3 Multi-Edge: an enemy that a friend touches with its front is ignored; touching it otherwise is not enough', () => {
    // f on t's front, s on t's right flank (x 460-500, facing left). Friend g of t stands against s's rear (x 500).
    const onS = angle => battle([T(), onFront(), onRight(), U('g', 'p2', 490, 400, { angle })]);
    const facing = onS(270), away = onS(90);
    assert.ok(E.touchesFront(unit(facing, 'g'), unit(facing, 's')), 'set-up: g front on s');
    assert.equal(E.shaken(facing, unit(facing, 't')), false, 'g holds s with its front: s is ignored');
    assert.ok(!E.touchesFront(unit(away, 'g'), unit(away, 's')) && E.touchesFlank(unit(away, 's'), unit(away, 'g')) === true, 'set-up: g rear on s');
    assert.equal(E.shaken(away, unit(away, 't')), true, 'g only backs onto s: s still counts');
    assert.equal(E.shaken(battle([T(), onFront(), onRight(), U('g', 'p2', 490, 400, { angle: 90 })], 'v53'), unit(away, 't')), false, 'V5.3 ignores s for any contact');
});

test('V5.3 Multi-Edge: a charge may meet the front-only edges of V5.3', () => {
    // a stands in front of e, offset, angled so its run meets e's right flank while the front-to-centre line crosses e's front.
    const units = [U('a', 'p1', 490, 310, { angle: 200 }), U('e', 'p2', 400, 400)];
    const lineFront = E.lineThroughFront(units[0], units[1]);
    const ok = s => { s = run(s, { type: 'activate', unitId: 'a' }); return E.unitOptions(s, 'a').forward; };
    const m = ok(battle(units)), v = ok(battle(units, 'v53'));
    assert.ok(lineFront, 'set-up: the line crosses the front');
    assert.ok(m.charge, `v53m charges: ${m.reason}`);
    assert.equal(m.charge.edge, 1, 'onto the right flank');
    assert.ok(!v.charge, 'v53 refuses');
    assert.deepEqual(E.chargeEdges(units[0], units[1], battle(units)), [0, 1, 2, 3]);
});

// An enemy whose front-edge centre sits on point P, facing along forward vector f = (sin a, -cos a).
const facingAt = (id, P, angle) => {
    const a = angle * Math.PI / 180, f = { x: Math.sin(a), y: -Math.cos(a) }, cx = P.x - f.x * 20, cy = P.y - f.y * 20;
    return U(id, 'p1', cx - 30, cy - 20, { angle });
};
test('V5.3 Multi-Edge: a front touching only a corner counts on both edges that meet there; a shared stretch on its edge', () => {
    const at = enemy => { const s = battle([T(), enemy]); return E.frontContactEdges(unit(s, enemy.id), unit(s, 't')).slice().sort(); };
    assert.deepEqual(at(facingAt('c', { x: 460, y: 400 }, 225)), [0, 1], 'front-right corner: front and right flank');
    assert.deepEqual(at(facingAt('c', { x: 400, y: 400 }, 135)), [0, 3], 'front-left corner');
    assert.deepEqual(at(facingAt('c', { x: 460, y: 440 }, 315)), [1, 2], 'rear-right corner');
    assert.deepEqual(at(facingAt('c', { x: 400, y: 440 }, 45)), [2, 3], 'rear-left corner');
    // The enemy's front corner poking into the middle of t's right flank, at an angle: the flank only.
    const poke = U('c', 'p1', 0, 0, { angle: 300 }), corner = E.geometry.rect(poke)[0];
    assert.deepEqual(at({ ...poke, x: 460 - corner.x, y: 420 - corner.y }), [1]);
    // Flush along the flank, overlapping both of t's corners: the flank only.
    assert.deepEqual(at(onRight()), [1]);
});

test('V5.3 Multi-Edge, option 1 (cornerRule anyEdges): fronts touching two edges between them Shake, corners included', () => {
    const opt1 = units => { const s = battle(units); s.cornerRule = 'anyEdges'; return E.shaken(s, unit(s, 't')); };
    assert.equal(opt1([T(), onFront(), facingAt('c', { x: 460, y: 400 }, 225)]), true, 'front + front corner');
    assert.equal(opt1([T(), onFront(), facingAt('c', { x: 460, y: 440 }, 315)]), true, 'front + rear corner');
});

test('V5.3 Multi-Edge, option 2 (cornerRule frontRear): front corners are the front, rear corners the rear', () => {
    const opt2 = units => { const s = battle(units); s.cornerRule = 'frontRear'; return s; };
    const frontCorner = opt2([T(), onFront(), facingAt('c', { x: 460, y: 400 }, 225)]);
    const rearCorner = opt2([T(), onFront(), facingAt('c', { x: 460, y: 440 }, 315)]);
    assert.equal(E.shaken(frontCorner, unit(frontCorner, 't')), false);
    assert.equal(E.shaken(rearCorner, unit(rearCorner, 't')), true);
    assert.equal(E.frontContactEdge(unit(frontCorner, 'c'), unit(frontCorner, 't')), 0);
});

test('V5.3 Multi-Edge: Shaken unless one edge (corners included) is touched by every counted front', () => {
    const shared = units => { const s = battle(units); return E.shaken(s, unit(s, 't')); };
    const frontRightCorner = () => facingAt('c', { x: 460, y: 400 }, 225), rearRightCorner = () => facingAt('c', { x: 460, y: 440 }, 315);
    assert.equal(shared([T(), onFront(), frontRightCorner()]), false, 'front + front corner: share the front');
    assert.equal(shared([T(), onRight(), frontRightCorner()]), false, 'flank + front-right corner: share the flank');
    assert.equal(shared([T(), onFront(), rearRightCorner()]), true, 'front + rear-right corner: nothing shared');
    assert.equal(shared([T(), onFront(), onRight()]), true, 'front + flank');
    assert.equal(shared([T(), onFront(), onRear()]), true, 'front + rear');
    assert.equal(shared([T(), frontRightCorner(), rearRightCorner()]), false, 'two corners of the same flank: share the flank');
    assert.equal(shared([T(), onFront(), frontRightCorner(), onRight()]), true, 'front, front corner and flank: no edge touched by all three');
});

// Designer, 2026-12-09: no declared charge target, and slowing terrain only slows a unit that enters it.
test('V5.3 Multi-Edge: a charge may end touching two enemies, and its free strike may be against either', () => {
    // Two enemies side by side, rears at y = 440; the charger's front (x 400-460) meets both rears at once.
    const units = [U('a', 'p1', 400, 500), U('e1', 'p2', 345, 400), U('e2', 'p2', 405, 400), U('z', 'p2', 800, 20)];
    const go = rules => {
        let s = run(battle(units, rules), { type: 'activate', unitId: 'a' });
        const lim = E.unitOptions(s, 'a').forward;
        return { s, lim };
    };
    const old = go('v53');
    assert.ok(!old.lim.charge, 'V5.3: the charge would touch a second enemy, so it is refused');
    const { s, lim } = go('v53m');
    assert.ok(lim.charge, `v53m charges: ${lim.reason}`);
    const after = E.apply(s, { type: 'move', inches: lim.max });
    assert.deepEqual(E.unitOptions(after, 'a').strike.map(t => t.id).sort(), ['e1', 'e2']);
    E.apply(after, { type: 'strike', targetId: lim.charge.targets[0] === 'e1' ? 'e2' : 'e1' });   // the other one: allowed
});

test('V5.3 Multi-Edge: slowing terrain slows a unit entering it, not one that starts in it', () => {
    const field = [{ id: 'f', type: 'field', x: 360, y: 360, w: 80, h: 80 }], forest = [{ id: 'w', type: 'forest', x: 360, y: 360, w: 80, h: 80 }];
    const fwd = (units, terrain, rules = 'v53m') => {
        let s = E.createGame({ units, terrain, seed: 1, rules });
        s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
        s = JSON.parse(JSON.stringify(s)); s.master = 'p1'; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0; s.hypothetical = true;
        return E.unitOptions(s, 'a').forward.max;
    };
    const far = U('z', 'p2', 800, 20);
    for (const t of [field, forest]) {
        assert.ok(fwd([U('a', 'p1', 370, 380), far], t) > 5.9, `${t[0].type}: starts in it, full Pace`);
        assert.ok(Math.abs(fwd([U('a', 'p1', 370, 380), far], t, 'v53') - 4) < 1e-6, `${t[0].type}: V5.3 still slows it`);
        assert.ok(Math.abs(fwd([U('a', 'p1', 370, 500), far], t) - 4) < 1e-6, `${t[0].type}: entering it, 4″`);
    }
    // Starting in one field doesn't spare the unit another one it enters.
    const two = [{ id: 'f', type: 'field', x: 360, y: 360, w: 80, h: 80 }, { id: 'g', type: 'field', x: 360, y: 200, w: 80, h: 80 }];
    assert.ok(fwd([U('a', 'p1', 370, 380), far], two) < 5.9, 'a second field it enters still slows it');
});
