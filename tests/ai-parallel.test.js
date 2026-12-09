// The hard AI's play-outs can run on several workers (SeizeAI.chooseParallel + runTask, used by ai-worker.js).
// The values, and so the choice, must be exactly those of SeizeAI.choose.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');
const AI = require('../ai');
const { sceneState } = require('../tools/scenes');

// Each task is serialised as a worker would receive it, then valued with runTask.
const inProcess = (state, player, options) => async (tasks) => tasks.map(task => AI.runTask(state, player, options, JSON.parse(JSON.stringify(task)), 'test'));

test('parallel play-outs choose exactly what choose() does', async () => {
    let { s, ai } = sceneState('round2', { bids: { p1: 3, p2: 5 } });
    s = E.apply(s, { type: 'pass' });
    const options = { level: 'hard', weights: { thinkMs: 0, probe: 3, lookWidth: 0 } };
    const a = AI.choose(s, ai, { ...options, random: () => 0.5 });
    const b = await AI.chooseParallel(s, ai, { ...options, random: () => 0.5 }, inProcess(s, ai, options));
    assert.equal(b.note, a.note);
    assert.deepEqual(b.actions, a.actions);
});

test('parallel choice falls back to thinking alone when a worker fails', async () => {
    let { s, ai } = sceneState('round2', { bids: { p1: 3, p2: 5 } });
    s = E.apply(s, { type: 'pass' });
    const options = { level: 'hard', weights: { thinkMs: 0, probe: 2, lookWidth: 0 }, random: () => 0.5 };
    const a = AI.choose(s, ai, options);
    const b = await AI.chooseParallel(s, ai, options, async tasks => tasks.map(() => undefined));
    assert.deepEqual(b.actions, a.actions);
});
