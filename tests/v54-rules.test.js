// V5.4 rules (experimental, designer 2026-12-02; internal name 'v54'): V5.3 plus knockback. A unit that takes strain
// from shooting moves that many inches directly away from the shooter, without changing its facing, stopping before it
// hits any obstacle (a unit of either side, impassable terrain, the battlefield's edge).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: 0, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const run = (s, ...actions) => { for (const a of actions) s = E.apply(s, a); return s; };
function battle(units, rules = 'v54', terrain = []) {
    let s = E.createGame({ units, seed: 1, rules, terrain });
    s = run(s, { type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = 'p1'; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    s.hypothetical = true;   // lets a test fix the strain with forcedStrain
    return s;
}
const unit = (s, id) => s.units.find(u => u.id === id);
const gap = (s, a, b) => E.geometry.polyDist(E.geometry.rect(unit(s, a)), E.geometry.rect(unit(s, b)));
const archer = (o = {}) => U('a', 'p1', 400, 400, { shoot: 2, range: 20, ...o });
const target = (x = 400, y = 200, o = {}) => U('t', 'p2', x, y, { angle: 180, ...o });
const shoot = (s, strain) => run(s, { type: 'activate', unitId: 'a' }, { type: 'shoot', targetId: 't', forcedStrain: strain });
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);

test('V5.4: is its own rule set, called V5.4, built on V5.3', () => {
    assert.equal(E.normalizeRules('v54'), 'v54');
    assert.equal(E.rulesName('v54'), 'V5.4');
    const s = battle([archer(), target()]);
    assert.ok(E.v54Rules(s) && E.v53Rules(s) && E.v5Rules(s) && !E.campRules(s));
    assert.ok(!E.v54Rules(battle([archer(), target()], 'v53')));
});

test('V5.4: a unit that takes strain from a shot is driven straight back that many inches, keeping its facing', () => {
    const s = shoot(battle([archer(), target()]), 2);
    const t = unit(s, 't');
    close(t.x, 400, 'no sideways drift');
    close(t.y, 200 - 2 * E.PX, 'two inches straight away from the shooter');
    assert.equal(t.angle, 180, 'facing unchanged');
    const e = s.events.find(x => x.type === 'knockback');
    assert.ok(e && Math.abs(e.inches - 2) < 1e-6 && e.wanted === 2);
    assert.match(s.log.join('\n'), /driven back 2\.00″/);
});

test('V5.4: the direction is centre to centre, at any angle', () => {
    const s = shoot(battle([archer(), target(560, 280)]), 3);
    const t = unit(s, 't'), dx = 560 - 400, dy = 280 - 400, len = Math.hypot(dx, dy);
    close(t.x, 560 + dx / len * 3 * E.PX, 'x');
    close(t.y, 280 + dy / len * 3 * E.PX, 'y');
});

test('V5.4: no strain, no knockback; a strike causes none; V5.3 has none', () => {
    let s = shoot(battle([archer(), target()]), 0);
    assert.equal(unit(s, 't').y, 200);
    assert.ok(!s.events.some(e => e.type === 'knockback'));
    s = shoot(battle([archer(), target()], 'v53'), 3);
    assert.equal(unit(s, 't').y, 200, 'V5.3 is unchanged');
    // A strike: two units already in contact.
    s = battle([U('a', 'p1', 400, 240), target(400, 200)]);
    s = run(s, { type: 'activate', unitId: 'a' }, { type: 'strike', targetId: 't', forcedStrain: 2 });
    assert.equal(unit(s, 't').y, 200, 'struck, not shot: it stays put');
});

test('V5.4: knockback stops before another unit, of either side', () => {
    // A friend of the target 1" behind it (its bottom edge 20 px above the target's top edge).
    for (const owner of ['p2', 'p1']) {
        const s = shoot(battle([archer(), target(), U('f', owner, 400, 140)]), 3);
        const g = gap(s, 't', 'f');
        assert.ok(g > 0 && g < 0.1 * E.PX, `stops just short of the ${owner === 'p2' ? 'friend' : 'enemy'} (gap ${g} px)`);
        const e = s.events.find(x => x.type === 'knockback');
        assert.ok(e.inches < 1 && e.inches > 0.9, `moved ${e.inches}″ of 3`);
        assert.match(s.log.join('\n'), /blocked after/);
    }
});

test('V5.4: a unit already flush against a friend can still be driven along it', () => {
    // Friend flush on the target's side: the push runs parallel to the shared edge, so nothing is hit.
    const s = shoot(battle([archer(), target(), U('f', 'p2', 460, 200)]), 2);
    close(unit(s, 't').y, 200 - 2 * E.PX, 'slid the full two inches');
});

test('V5.4: knockback stops before impassable terrain and the battlefield edge', () => {
    // A swamp disc (impassable) centred 3" above the target's top edge.
    const swamp = { id: 'sw', type: 'swamp', x: 430 - 30, y: 200 - 3 * E.PX - 60, w: 60, h: 60 };
    let s = shoot(battle([archer(), target()], 'v54', [swamp]), 5);
    const e = s.events.find(x => x.type === 'knockback');
    assert.ok(e.inches > 2.8 && e.inches < 3, `stopped short of the swamp after ${e.inches}″`);
    // The board's top edge 1" behind the target.
    s = shoot(battle([archer(), target(400, 20)]), 4);
    const t = unit(s, 't');
    assert.ok(t.y > 0 && t.y < 0.1 * E.PX, `stops at the edge (y ${t.y})`);
});

test('V5.4: a unit routed by the shot is removed, not moved', () => {
    const s = shoot(battle([archer(), target(400, 200, { strain: 5 })]), 3);
    assert.equal(unit(s, 't'), undefined);
    assert.ok(!s.events.some(e => e.type === 'knockback'));
});
