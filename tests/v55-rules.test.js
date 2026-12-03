// V5.5 rules (experimental, designer 2026-12-03; internal name 'v55'): V5.3 with two changes. Bids come from a hand of
// bid cards 1-5: bid one, then discard it; when only one card is left in hand, the discards return to it. And a side
// loses when it is down to 4 units.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');
const AI = require('../ai');

const U = (id, owner, x, y, o = {}) => ({ id, owner, x, y, w: 60, h: 40, angle: owner === 'p1' ? 0 : 180, pace: 6, mobility: 1, melee: 3, shoot: 0, range: 0, defence: 4, ...o });
const army = n => [...Array.from({ length: n }, (_, i) => U(`a${i}`, 'p1', 20 + i * 70, 650)), ...Array.from({ length: n }, (_, i) => U(`b${i}`, 'p2', 20 + i * 70, 30))];
const game = (rules = 'v55', n = 8, extra = {}) => E.createGame({ units: army(n), seed: 1, rules, ...extra });
/** Both players bid, then go straight back to bidding (as if the round had been played). */
function round(s, p1, p2) {
    s = E.apply(s, { type: 'bid', player: 'p1', value: p1 });
    s = E.apply(s, { type: 'bid', player: 'p2', value: p2 });
    s = JSON.parse(JSON.stringify(s)); s.phase = 'bidding'; s.bids = { p1: null, p2: null }; s.round += 1;
    return s;
}

test('V5.5: is its own rule set, called V5.5, built on V5.3 without knockback', () => {
    assert.equal(E.normalizeRules('v55'), 'v55');
    assert.equal(E.rulesName('v55'), 'V5.5');
    const s = game();
    assert.ok(E.v55Rules(s) && E.v53Rules(s) && E.v5Rules(s) && !E.v54Rules(s) && !E.campRules(s));
    assert.ok(!E.v55Rules(game('v53')) && !game('v53').hands);
});

test('V5.5: each player starts with bid cards 1-5, whatever the army size or bid cap', () => {
    const s = game('v55', 8, { bidCap: 4 });
    assert.deepEqual(s.hands, { p1: [1, 2, 3, 4, 5], p2: [1, 2, 3, 4, 5] });
    assert.deepEqual(E.bidOptions(s, 'p1'), [1, 2, 3, 4, 5]);
    assert.deepEqual(E.legalActions(s).filter(a => a.player === 'p1').map(a => a.value), [1, 2, 3, 4, 5]);
    assert.deepEqual(E.bidOptions(game('v55', 3), 'p1'), [1, 2, 3, 4, 5], 'a bid may exceed the units left');
});

test('V5.5: a played card is discarded and can’t be bid again until the hand refills', () => {
    let s = round(game(), 5, 2);
    assert.deepEqual(s.hands, { p1: [1, 2, 3, 4], p2: [1, 3, 4, 5] });
    assert.throws(() => E.apply(s, { type: 'bid', player: 'p1', value: 5 }), /cards in hand/);
    assert.throws(() => E.apply(s, { type: 'bid', player: 'p1', value: 6 }), /cards in hand/);
    s = round(s, 4, 1);
    s = round(s, 3, 3);
    assert.deepEqual(s.hands, { p1: [1, 2], p2: [4, 5] });
});

test('V5.5: with one card left in hand, the discards return to it', () => {
    let s = game();
    for (const [a, b] of [[5, 1], [4, 2], [3, 3]]) s = round(s, a, b);
    s = round(s, 2, 4);   // p1 is left with 1, p2 with 5: both take their discards back
    assert.deepEqual(s.hands, { p1: [1, 2, 3, 4, 5], p2: [1, 2, 3, 4, 5] });
    assert.match(s.log.join('\n'), /Player 1 takes the discarded bid cards back/);
});

test('V5.5: commands equal the card played, and the lower card is Master Tactician', () => {
    let s = game();
    s = E.apply(s, { type: 'bid', player: 'p1', value: 2 });
    s = E.apply(s, { type: 'bid', player: 'p2', value: 4 });
    assert.equal(s.master, 'p1');
    assert.deepEqual(s.commands, { p1: 2, p2: 4 });
});

test('V5.5: a side loses when it is down to 4 units', () => {
    assert.equal(E.routsToLose(game('v55', 8), 'p1'), 4);
    assert.equal(E.routsToLose(game('v55', 16), 'p1'), 12);
    assert.equal(E.routsToLose(game('v53', 16), 'p1'), 13, 'V5.3 unchanged: down to 3');
});

test('V5.5: the AI bids only cards it holds', () => {
    let s = round(round(game(), 5, 1), 4, 2);
    for (let i = 0; i < 5; i++) {
        const r = AI.choose(s, 'p1', { level: 'normal', random: () => i / 5 });
        assert.ok(s.hands.p1.includes(r.actions[0].value), `bid ${r.actions[0].value} from ${s.hands.p1}`);
    }
});
