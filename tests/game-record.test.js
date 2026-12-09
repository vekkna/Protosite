// Game records (game-record.js) and tools/replay.js: a game recorded action by action replays to the same states.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');
const AI = require('../ai');
const R = require('../game-record');
const { newGame, loadRoster } = require('../tools/selfplay');
const { stateAt, findIndex, replay } = require('../tools/replay');

function seeded(a) { return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; }

/**
 * An easy-v-easy game on the home-page set-up (V5.3, 8 units, bids 1-6), recorded the way guided-play.js records it:
 * every engine action applied, one at a time, with the AI's reasons on the first action of each choice.
 * Stops after `maxRounds` rounds so the test stays quick. Returns the live final state and the record.
 */
function playRecorded(seed, maxRounds = 2) {
    const random = seeded(seed);
    let s = newGame(seed, loadRoster(), 'v53', 8);
    const rec = R.start(s, { meta: { ai: 'both', aiLevel: 'easy', rules: s.rules } });
    const step = (a, ai) => {
        const prev = s;
        s = E.apply(s, a);
        R.record(rec, prev, a, s, E, { actor: 'ai', ai });
    };
    for (let guard = 0; guard < 2000 && s.phase !== 'finished' && s.round <= maxRounds; guard++) {
        if (s.phase === 'bidding') {
            const bids = ['p1', 'p2'].map(p => ({ p, c: AI.choose(s, p, { level: 'easy', random }) }));
            for (const { c } of bids) step(c.actions[0], { note: c.note });
            continue;
        }
        const p = s.phase === 'draft' ? s.draft.picker : E.activePlayer(s);
        const c = AI.choose(s, p, { level: 'easy', random });
        let reasons = { note: c.note, ...(c.top ? { top: c.top } : {}) };
        const before = rec.entries.length;
        for (const a of c.actions) {
            if (s.phase === 'finished') break;
            if (a.type === 'endActivation' && !s.activation) continue;
            try { step(a, reasons); } catch (e) { break; }
            reasons = undefined;
        }
        if (rec.entries.length === before) step({ type: s.activation ? 'endActivation' : 'pass' });
    }
    return { s, rec };
}

test('a recorded AI-v-AI game replays to the same state, action by action', () => {
    const { s, rec } = playRecorded(11);
    assert.ok(rec.entries.length > 30, `only ${rec.entries.length} actions recorded`);
    assert.ok(rec.entries.some(e => e.phase === 'command'), 'the game reached the orders phase');
    const log = JSON.parse(JSON.stringify(rec));   // as downloaded
    const final = stateAt(log);
    assert.deepEqual(final, JSON.parse(JSON.stringify(s)));
    const v = R.verify(log, E);
    assert.equal(v.error, null);
    assert.deepEqual(v.mismatches, []);
    // Every intermediate state is reachable and matches its recorded checksum.
    const mid = Math.floor(log.entries.length / 2);
    assert.equal(R.checksum(stateAt(log, mid + 1)), log.entries[mid].check);
    assert.deepEqual(stateAt(log, 0), log.initial);
});

test('entries carry who acted, the round and window, engine log lines and the AI reasons', () => {
    const { rec } = playRecorded(5, 1);
    const bids = rec.entries.filter(e => e.a.type === 'bid');
    assert.deepEqual(bids.slice(0, 2).map(e => e.by), ['p1', 'p2']);
    const firstOrder = rec.entries.find(e => e.phase === 'command');
    assert.equal(firstOrder.round, 1);
    assert.equal(firstOrder.turnStep, 0);
    assert.ok(rec.entries.some(e => e.lines.length), 'engine log lines are kept');
    assert.ok(rec.entries.some(e => e.ai?.top?.options?.length), 'the AI returns its top options with scores');
    const top = rec.entries.find(e => e.ai?.top).ai.top;
    assert.equal(typeof top.pass, 'number');
    assert.equal(typeof top.options[0].value, 'number');
    assert.equal(typeof top.options[0].plan, 'string');
    const turns = R.turns(rec);
    assert.ok(turns.some(t => t.phase === 'command' && t.entries[0].a.type === 'activate'));
    assert.ok(turns.every(t => t.entries.length));
});

test('notes stay beside their actions; undo moves taken-back actions aside', () => {
    const { rec } = playRecorded(7, 1);
    const turn = R.turns(rec).find(t => t.phase === 'command');
    assert.ok(R.addNote(rec, turn.first, 'Why did it charge there?'));
    assert.ok(R.addNote(rec, -1, 'AI too passive in round 2'));
    assert.equal(R.addNote(rec, turn.first, '   '), null);
    const log = JSON.parse(JSON.stringify(rec));
    assert.deepEqual(log.entries[turn.first].notes.map(n => n.text), ['Why did it charge there?']);
    assert.deepEqual(log.notes.map(n => n.text), ['AI too passive in round 2']);
    const n = log.entries.length;
    R.truncate(log, n - 3);
    assert.equal(log.entries.length, n - 3);
    assert.equal(log.undone.length, 3);
    assert.deepEqual(R.verify(log, E).mismatches, []);
});

test('replay finds stopping points by action number, round:window and round, and prints notes', () => {
    const { rec } = playRecorded(9, 2);
    const log = JSON.parse(JSON.stringify(rec));
    const r2 = findIndex(log, 'r2');
    assert.equal(log.entries[r2].round, 2);
    assert.equal(log.entries[r2].phase, 'command');
    assert.equal(findIndex(log, '2:0'), r2);
    assert.equal(findIndex(log, '5'), 5);
    assert.equal(findIndex(log, 'end'), log.entries.length);
    R.addNote(log, r2, 'Look here');
    const out = [];
    const { state, index, mismatches } = replay(log, { to: 'r2', print: l => out.push(l) });
    assert.equal(index, r2);
    assert.deepEqual(mismatches, []);
    assert.equal(state.round, 2);
    assert.equal(state.phase, 'command');
    assert.ok(!out.some(l => l.includes('Look here')), 'stops before the noted action');
    const all = [];
    replay(log, { print: l => all.push(l) });
    assert.ok(all.some(l => l.includes('NOTE: Look here')));
    assert.ok(all.some(l => l.includes('Every recorded checksum matched')));
});

test('a changed action is caught by the checksums', () => {
    const { rec } = playRecorded(11, 1);
    const log = JSON.parse(JSON.stringify(rec));
    const i = log.entries.findIndex(e => e.a.type === 'bid');
    log.entries[i].a.value = log.entries[i].a.value === 1 ? 2 : 1;
    const v = R.verify(log, E);
    assert.ok(v.error || v.mismatches.includes(i), 'the replay no longer matches at the changed bid');
});

test('createGame options with a seed rebuild the recorded start', () => {
    const create = { units: [{ id: 'a', name: 'A', x: 100, y: 300, w: 69, h: 50, stats: { Speed: '6', Drill: '2', Melee: '3', Ranged: '0', Def: '4' } },
        { id: 'b', name: 'B', x: 300, y: 300, w: 69, h: 50, stats: { Speed: '6', Drill: '2', Melee: '3', Ranged: '0', Def: '4' } }],
    terrainDeck: ['forest', 'x'], rules: 'v53', bidCap: 6, seed: 1234 };
    const s = E.createGame(create);
    const log = JSON.parse(JSON.stringify(R.start(s, { create })));
    assert.deepEqual(R.initialState(log, E), JSON.parse(JSON.stringify(s)));
    log.create.seed = 99;   // options that no longer match fall back to the recorded start
    assert.deepEqual(R.initialState(log, E), log.initial);
});
