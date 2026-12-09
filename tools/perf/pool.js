/*
 * A worker_threads pool that runs SeizeAI.runTask, for chooseParallel in Node (the browser's equivalent is in
 * ai-worker.js). makePool(n) -> { runTasks(state, player, options) -> (tasks, deadline) => Promise<values>, close() }.
 * Tasks are handed out best-first; none is started after the deadline except tasks 0 and 1 (the leading option and
 * passing), which always run.
 */
const { Worker, isMainThread, parentPort } = require('worker_threads');
if (!isMainThread) {
    const AI = require('../../ai');
    parentPort.on('message', m => {
        let value;
        try { value = AI.runTask(m.state, m.player, m.options, m.task, m.key); } catch (e) { value = undefined; }
        parentPort.postMessage({ id: m.id, value });
    });
} else module.exports = { makePool, dispatch };

function makePool(n) {
    const workers = Array.from({ length: n }, () => new Worker(__filename));
    let key = 0;
    return {
        size: n,
        runTasks: (state, player, options) => (tasks, deadline) => dispatch(workers, tasks, deadline, { state, player, options: { ...options, random: undefined }, key: `${Date.now()}-${key++}` }),
        close: () => Promise.all(workers.map(w => w.terminate()))
    };
}
/** Send tasks to idle workers best-first until the deadline; resolve with their values. */
function dispatch(workers, tasks, deadline, base) {
    return new Promise(resolve => {
        const values = Array(tasks.length).fill(undefined), clock = () => performance.now();   // the deadline is on chooseParallel's clock
        let next = 0, busy = 0, done = 0, spent = 0;
        const give = w => {
            const now = clock(), est = done ? spent / done : 0;   // as ai-worker.js: don't start one that won't finish in time
            if (next < tasks.length && (next < 2 || now + est < deadline)) {
                const id = next++, t0 = now; busy++;
                w.once('message', m => { values[m.id] = m.value; busy--; done++; spent += clock() - t0; give(w); });
                w.postMessage({ ...base, task: tasks[id], id });
            } else if (!busy) resolve(values);
        };
        workers.forEach(give);
        if (!tasks.length) resolve(values);
    });
}
