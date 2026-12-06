// V5.3+ terrain and Shaken rules (designer, 2026-12-03), for V5.3, V5.3 Camps, V5.4 and V5.5:
//  - (until 2026-12-06) a unit was only slowed by slowing terrain the activation it entered it; reverted by the designer,
//    so a unit starting in slowing terrain is slowed again (hills still spare a unit that starts on one);
//  - any attack on a Shaken unit rerolls misses (replacing the flank reroll).
// Two more from that day (rough terrain makes a unit Shaken; high ground makes the target count as Shaken) were
// withdrawn by the designer on 2026-12-05; the tests below check they are gone.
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

test('V5.3+ (designer, 2026-12-06): a unit that starts in slowing terrain is slowed by it', () => {
    const units = [U('a', 'p1', 370, 380), far()], field = [T('f', 'field', 400, 400)];
    const opts = s => E.unitOptions(s, 'a');
    for (const rules of ['v53', 'v55', 'v5']) assert.ok(Math.abs(opts(battle(units, field, rules)).forward.max - 4) < 1e-6, `${rules}: capped at 4″`);
});

test('V5.3+: a unit that starts on a hill isn’t slowed by it; one entering it is', () => {
    const hill = [T('h', 'hills', 400, 400)];
    assert.ok(E.unitOptions(battle([U('a', 'p1', 370, 380), far()], hill), 'a').forward.max > 5.9, 'starts on it: full Pace');
    assert.ok(Math.abs(E.unitOptions(battle([U('a', 'p1', 370, 500), far()], hill), 'a').forward.max - 4) < 1e-6, 'enters it: 4″');
});

test('V5.3+: a unit entering slowing terrain is still slowed', () => {
    const s = battle([U('a', 'p1', 370, 500), far()], [T('f', 'field', 400, 400)]);
    assert.ok(Math.abs(E.unitOptions(s, 'a').forward.max - 4) < 1e-6);
});

test('V5.3+: a unit in rough terrain isn’t Shaken and can strike (rule withdrawn 2026-12-05)', () => {
    const s = battle([U('a', 'p1', 370, 400), U('b', 'p2', 370, 360), far()], [T('f', 'forest', 400, 420)]);
    assert.ok(!E.shaken(s, s.units.find(u => u.id === 'a')));
    assert.equal(E.unitOptions(s, 'a').strike.length, 1);
    assert.ok(!preview(s, 'b', 'a').reroll, 'no reroll against a unit just for being in a forest');
});

test('V5.3+: any attack on a Shaken unit rerolls misses', () => {
    // a's front touches b's flank and nothing of b's side touches a, so b is Shaken.
    const s = battle([U('a', 'p1', 300, 400), U('b', 'p2', 330, 350, { angle: 90 }), far()]);
    assert.ok(E.shaken(s, s.units.find(u => u.id === 'b')), 'setup: b is Shaken');
    const p = preview(s, 'a', 'b');
    assert.ok(p.reroll && /Shaken/.test(p.rerollNote));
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

test('V5.3+: high ground doesn’t make the target count as Shaken (rule withdrawn 2026-12-05)', () => {
    const s = battle([U('a', 'p1', 370, 400), U('b', 'p2', 370, 360), far()], [T('h', 'hills', 400, 440)]);
    assert.ok(!preview(s, 'a', 'b').reroll, 'struck from the hill');
    assert.ok(!preview(s, 'a', 'b', 'strike', true).reroll, 'free strike of a charge from the hill');
});
