// V5.3+ terrain and Shaken rules (designer, 2026-12-03), for V5.3, V5.3 Camps, V5.4 and V5.5:
//  - a unit is only slowed by slowing terrain the activation it enters it;
//  - any attack on a Shaken unit rerolls misses (replacing the flank reroll);
//  - a unit not on high terrain counts as Shaken when struck by a unit on high terrain, or charged by one that started
//    its activation there;
//  - a unit in rough (slowing) terrain is Shaken, unless its Pace has an asterisk.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: owner === 'p1' ? 0 : 180, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const T = (id, type, cx, cy, d = 80) => ({ id, type, x: cx - d / 2, y: cy - d / 2, w: d, h: d });
function battle(units, terrain = [], rules = 'v53') {
    let s = E.createGame({ units, terrain, seed: 1, rules });
    s = E.apply(s, { type: 'bid', player: 'p1', value: 1 });
    s = E.apply(s, { type: 'bid', player: 'p2', value: 1 });
    s = JSON.parse(JSON.stringify(s)); s.master = 'p1'; s.commands = { p1: 5, p2: 5 }; s.turnStep = 0;
    s.hypothetical = true;
    return s;
}
const far = () => U('z', 'p2', 800, 20);   // a distant enemy so the battle isn't over
const preview = (s, a, b, kind = 'strike', startHigh = null) => E.attackPreview(s, a, b, kind, startHigh);

test('V5.3+: a unit that starts in slowing terrain isn’t slowed by it', () => {
    const units = [U('a', 'p1', 370, 380), far()], field = [T('f', 'field', 400, 400)];
    const opts = s => E.unitOptions(s, 'a');
    assert.ok(opts(battle(units, field)).forward.max > 5.9, 'V5.3: full Pace out of the field it started in');
    assert.ok(opts(battle(units, field, 'v55')).forward.max > 5.9, 'V5.5 too');
    assert.ok(Math.abs(opts(battle(units, field, 'v5')).forward.max - 4) < 1e-6, 'V5.2 unchanged: capped at 4″');
});

test('V5.3+: a unit entering slowing terrain is still slowed', () => {
    const s = battle([U('a', 'p1', 370, 500), far()], [T('f', 'field', 400, 400)]);
    assert.ok(Math.abs(E.unitOptions(s, 'a').forward.max - 4) < 1e-6);
});

test('V5.3+: a unit in rough terrain is Shaken and can’t strike, unless its Pace has an asterisk', () => {
    const forest = [T('f', 'forest', 400, 420)];
    const units = star => [U('a', 'p1', 370, 400, { paceStar: star }), U('b', 'p2', 370, 360), far()];
    const s = battle(units(false), forest);
    assert.ok(E.roughShaken(s, s.units.find(u => u.id === 'a')));
    assert.ok(E.shaken(s, s.units.find(u => u.id === 'a')));
    const o = E.unitOptions(s, 'a');
    assert.equal(o.strike.length, 0);
    assert.ok(o.shaken && /rough terrain/.test(o.shakenReason));
    assert.throws(() => E.apply(E.apply(s, { type: 'activate', unitId: 'a' }), { type: 'strike', targetId: 'b' }), /rough terrain/);
    const star = battle(units(true), forest);
    assert.ok(!E.shaken(star, star.units.find(u => u.id === 'a')), 'Pace* is not Shaken');
    assert.equal(E.unitOptions(star, 'a').strike.length, 1, 'Pace* can strike from the forest');
    const v5 = battle(units(false), forest, 'v5');
    assert.ok(!E.shaken(v5, v5.units.find(u => u.id === 'a')), 'V5.2 unchanged');
});

test('V5.3+: any attack on a Shaken unit rerolls misses, shots included', () => {
    const s = battle([U('a', 'p1', 370, 600, { shoot: 2, range: 20 }), U('b', 'p2', 370, 380), far()], [T('f', 'field', 400, 400)]);
    const p = preview(s, 'a', 'b', 'shoot');
    assert.ok(p.reroll && /Shaken/.test(p.rerollNote));
    const open = battle([U('a', 'p1', 370, 600, { shoot: 2, range: 20 }), U('b', 'p2', 370, 380), far()]);
    assert.ok(!preview(open, 'a', 'b', 'shoot').reroll);
});

test('V5.3+: striking a flank no longer rerolls by itself (V5.2 still does)', () => {
    // a's front touches b's flank; d (b's side) touches a, so b isn't Shaken.
    const units = [U('a', 'p1', 300, 400), U('b', 'p2', 330, 350, { angle: 90 }), U('d', 'p2', 240, 400, { angle: 0 }), far()];
    const v53 = battle(units), v5 = battle(units, [], 'v5');
    assert.ok(E.touchesFlank(v53.units.find(u => u.id === 'b'), v53.units.find(u => u.id === 'a')), 'setup: a is on b’s flank');
    assert.ok(!E.shaken(v53, v53.units.find(u => u.id === 'b')), 'setup: b isn’t Shaken');
    assert.ok(!preview(v53, 'a', 'b').reroll);
    assert.ok(preview(v5, 'a', 'b').reroll);
});

test('V5.3+: a unit off the hill counts as Shaken when struck from a hill', () => {
    const hill = [T('h', 'hills', 400, 440)];
    const s = battle([U('a', 'p1', 370, 400), U('b', 'p2', 370, 360), far()], hill);
    // a stands on the hill; b, just above it, is off it (the hill disc spans y 400-480).
    const p = preview(s, 'a', 'b');
    assert.ok(p.reroll && /high ground/.test(p.rerollNote));
    assert.ok(!preview(s, 'b', 'a').reroll, 'striking up the hill gets nothing');
    const both = battle([U('a', 'p1', 370, 400), U('b', 'p2', 370, 360), far()], [T('h', 'hills', 400, 400, 160)]);
    assert.ok(!preview(both, 'a', 'b').reroll, 'both on the hill: no reroll');
});

test('V5.3+: a charger that started its activation on a hill makes its target count as Shaken', () => {
    const s = battle([U('a', 'p1', 370, 440), U('b', 'p2', 370, 300), far()], [T('h', 'hills', 400, 460)]);
    const act = E.apply(s, { type: 'activate', unitId: 'a' });
    assert.equal(act.activation.startHigh, true);
    assert.ok(preview(s, 'a', 'b', 'strike', true).reroll, 'the free strike of a charge from the hill');
    const moved = battle([U('a', 'p1', 370, 340), U('b', 'p2', 370, 300), far()], [T('h', 'hills', 400, 460)]);
    assert.ok(!preview(moved, 'a', 'b', 'strike', false).reroll, 'a strike from off the hill, not after a charge from it');
});
