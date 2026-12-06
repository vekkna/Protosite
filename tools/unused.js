#!/usr/bin/env node
/*
 * How many commands does each side leave unused at the end of a round?
 *   node tools/unused.js [games=20] [A=normal] [B=normal] [--rules=v53] [--jobs=18]
 * Uses the home-page set-up unless SEIZE_BIDCAP / SEIZE_TILE say otherwise (bids 1-6, 1.5x terrain, 16 units).
 * Prints, per spec: rounds, average bid, average unused commands, share of rounds with any unused, and win tally.
 */
const { execFile } = require('child_process');
const flag = (n, d) => { const f = process.argv.find(a => a.startsWith(`--${n}=`)); return f ? f.slice(n.length + 3) : d; };
process.env.SEIZE_BIDCAP = process.env.SEIZE_BIDCAP || '6';
process.env.SEIZE_TILE = process.env.SEIZE_TILE || '1.5';

if (process.argv[2] === '--one') {
    const [seed, p1, p2, rules] = process.argv.slice(3);
    const E = require('../engine'), { newGame, loadRoster, makePlayer, toMove } = require('./selfplay');
    let s = newGame(Number(seed), loadRoster(), rules, 16), n = 0;
    const players = { p1: makePlayer(p1, Number(seed) + 11), p2: makePlayer(p2, Number(seed) + 23) }, rounds = [];
    let bids = null;
    while (s.phase !== 'finished' && s.round <= 30 && n++ < 4000) {
        const before = s, p = toMove(s);
        s = players[p](s, p);
        if (before.phase === 'bidding' && s.phase === 'command') bids = { ...s.bids, master: s.master, units: { p1: E.army ? 0 : 0 } };
        if (before.phase === 'command' && (s.phase !== 'command' || s.round !== before.round)) {
            const left = { ...before.commands };
            // the last action of the round spent nothing more: count what was left before it, minus an activation it began
            rounds.push({ round: before.round, bids, left, master: before.master,
                alive: { p1: before.units.filter(u => u.owner === 'p1' && !(before.routedIds || []).includes(u.id) && !u.routed).length, p2: before.units.filter(u => u.owner === 'p2' && !u.routed).length } });
        }
    }
    process.stdout.write(JSON.stringify({ winner: s.winner || null, rounds }));
    process.exit(0);
}
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const games = Number(args[0]) || 20, A = args[1] || 'normal', B = args[2] || 'normal', rules = flag('rules', 'v53'), jobs = Number(flag('jobs', 18));
const queue = [];
for (let g = 0; g < games; g++) { const seed = Math.floor(g / 2) + 1 + Number(flag('offset', 0)), aIs = g % 2 ? 'p2' : 'p1'; queue.push({ seed, aIs, p1: aIs === 'p1' ? A : B, p2: aIs === 'p1' ? B : A }); }
const results = []; let next = 0, running = 0;
const stat = () => ({ rounds: 0, bid: 0, unused: 0, any: 0, mt: 0, unusedMT: 0, unusedNot: 0, roundsMT: 0, wins: 0, byBid: {} });
function launch() {
    while (running < jobs && next < queue.length) {
        const job = queue[next++]; running++;
        execFile(process.execPath, [__filename, '--one', job.seed, job.p1, job.p2, rules], { maxBuffer: 1 << 24 }, (err, out, errOut) => {
            running--;
            try { results.push({ ...job, ...JSON.parse(out) }); } catch (e) { console.error('fail', job.seed, (errOut || '').slice(-300)); results.push({ ...job, error: true }); }
            if (results.length === queue.length) report(); else launch();
        });
    }
}
function report() {
    const S = { A: stat(), B: stat() };
    for (const r of results) {
        if (r.error) continue;
        const side = { [r.aIs]: 'A', [r.aIs === 'p1' ? 'p2' : 'p1']: 'B' };
        if (r.winner) S[side[r.winner]].wins++;
        for (const x of r.rounds) for (const p of ['p1', 'p2']) {
            const t = S[side[p]], bid = x.bids ? x.bids[p] : 0, left = x.left[p];
            t.rounds++; t.bid += bid; t.unused += left; if (left > 0) t.any++;
            if (x.master === p) { t.roundsMT++; t.unusedMT += left; } else t.unusedNot += left;
            const k = t.byBid[bid] || (t.byBid[bid] = [0, 0]); k[0]++; k[1] += left;
        }
    }
    for (const [k, t] of Object.entries(S)) {
        const spec = k === 'A' ? A : B;
        console.log(`${k} ${spec}: wins ${t.wins}, rounds ${t.rounds}, avg bid ${(t.bid / t.rounds).toFixed(2)}, unused/round ${(t.unused / t.rounds).toFixed(2)} (as MT ${(t.unusedMT / Math.max(1, t.roundsMT)).toFixed(2)}, not MT ${(t.unusedNot / Math.max(1, t.rounds - t.roundsMT)).toFixed(2)}), rounds with any unused ${(100 * t.any / t.rounds).toFixed(0)}%`);
        console.log('   by bid: ' + Object.entries(t.byBid).map(([b, [n, l]]) => `${b}: ${n} rounds, ${(l / n).toFixed(2)} unused`).join(' | '));
    }
}
launch();
