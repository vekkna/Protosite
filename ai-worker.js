/*
 * Runs the AI off the main thread so the board stays responsive while it thinks.
 * The same file is also a helper: the AI worker starts one helper per spare core and hands each a hard-level
 * play-out (SeizeAI.runTask) at a time, so more options are played out in the same time (SeizeAI.chooseParallel).
 * The values, and so the choice, are the same as with one worker; only how many options fit in the time changes.
 */
importScripts('engine.js', 'ai.js');

let helpers = null, decision = 0;
function startHelpers() {
    if (helpers) return helpers;
    const cores = (self.navigator && navigator.hardwareConcurrency) || 2;
    const n = Math.max(0, Math.min(8, cores - 1));
    helpers = [];
    try { for (let i = 0; i < n; i++) helpers.push(new Worker('ai-worker.js')); } catch (e) { helpers = []; }
    return helpers;
}
/**
 * Hand tasks to idle helpers best-first; none starts after `deadline` (performance.now()) except tasks 0 and 1, nor
 * one that the tasks so far say won't finish by then (2026-12-07: a started play-out runs on, so the AI overran).
 */
function runTasks(base) {
    return (tasks, deadline) => new Promise(resolve => {
        const values = Array(tasks.length).fill(undefined);
        let next = 0, busy = 0, failed = false, done = 0, spent = 0;
        const give = w => {
            const now = performance.now(), est = done ? spent / done : 0;
            if (!failed && next < tasks.length && (next < 2 || now + est < deadline)) {
                const id = next++, t0 = now; busy++;
                w.onmessage = e => { values[e.data.id] = e.data.value; busy--; done++; spent += performance.now() - t0; give(w); };
                w.onerror = () => { failed = true; busy--; if (!busy) resolve(values); };
                w.postMessage({ ...base, task: tasks[id], id });
            } else if (!busy) resolve(values);
        };
        helpers.forEach(give);
    });
}

onmessage = async e => {
    const d = e.data;
    if (d.task) {   // a helper: one play-out
        let value;
        try { value = SeizeAI.runTask(d.state, d.player, d.options, d.task, d.key); } catch (err) { value = undefined; }
        postMessage({ id: d.id, value });
        return;
    }
    const pool = d.options && d.options.level === 'hard' ? startHelpers() : [];
    if (!pool.length) { postMessage(SeizeAI.choose(d.state, d.player, d.options)); return; }
    const base = { state: d.state, player: d.player, options: d.options, key: `d${++decision}` };
    const choice = await SeizeAI.chooseParallel(d.state, d.player, d.options, runTasks(base));
    postMessage({ ...choice, workers: pool.length });
};
