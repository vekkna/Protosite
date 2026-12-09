#!/usr/bin/env node
/*
 * Replays a game log downloaded from the browser game (Notes → Download log), or written by tests.
 *   node tools/replay.js <log.json | game name> [--to=N | --to=R:T | --to=rR | --to=end] [--ask[=p1|p2]] [--level=hard] [--quiet] [--state=out.json]
 * A game name finds logs/<name>.json, which the game writes after every move when run from tools/serve.py
 * (Start Seize the Day.bat); node tools/replay.js --list lists those games.
 * Prints every action with who made it, the engine's log lines, the AI's reasons for its own moves and the player's
 * notes, and checks each step against the checksum recorded in the browser.
 * --to stops early: N = before action #N (0 = the start); R:T = before the first action of round R in command window T
 * (0 first, 1 middle, 2 final); rR (e.g. r2) = before round R's first order; end (the default) = after the last action.
 * --ask (the default when --to stops early; --no-ask skips it) runs the current AI (SeizeAI.choose, level hard, AIDEBUG=1) at the stopping point for the side to act (or the one
 * named) and prints what it would do now and its top options.
 * --state writes the state at the stopping point as JSON (load it with stateAt in other tools, e.g. tools/scenes.js).
 * In code: const { loadLog, stateAt, findIndex } = require('./tools/replay');  stateAt(log, index) → engine state.
 */
const fs = require('fs');
const E = require('../engine');
const R = require('../game-record');

const path = require('path');
const LOGS = path.join(__dirname, '..', 'logs');
/** A log file path, or a game's name: logs/<name>.json, saved by the game when run from tools/serve.py. */
function logPath(file) {
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    for (const p of [path.join(LOGS, file), path.join(LOGS, `${file}.json`)]) if (fs.existsSync(p)) return p;
    throw new Error(`No log file or game named "${file}" (games saved in the project are in logs/; --list shows them)`);
}
/** The games saved in logs/, newest first: { name, file, updated, actions, round, phase, notes }. */
function listLogs() {
    if (!fs.existsSync(LOGS)) return [];
    return fs.readdirSync(LOGS).filter(f => f.endsWith('.json')).map(f => {
        try {
            const log = JSON.parse(fs.readFileSync(path.join(LOGS, f), 'utf8')), last = log.entries[log.entries.length - 1];
            const notes = log.notes.length + log.entries.reduce((n, e) => n + (e.notes?.length || 0), 0);
            return { name: f.replace(/\.json$/, ''), file: path.join(LOGS, f), updated: log.updated, actions: log.entries.length, round: last?.round ?? 0, phase: last?.phase || 'start', notes, ai: log.meta?.aiLevel };
        } catch (e) { return null; }
    }).filter(Boolean).sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}
const loadLog = name => {
    const file = logPath(name);
    const log = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (log.format !== R.FORMAT) throw new Error(`${file} is not a Seize the Day game log`);
    return log;
};
/** State after the first `index` actions of the log (index 0 = the start; omitted = the end). */
const stateAt = (log, index) => R.stateAt(log, index, E);

/** The action index a --to value names (see the header). */
function findIndex(log, to) {
    const n = log.entries.length;
    if (to === undefined || to === null || to === '' || to === 'end') return n;
    if (/^\d+$/.test(String(to))) return Math.min(Number(to), n);
    const m = String(to).match(/^r?(\d+)(?::(\d))?$/i);
    if (!m) throw new Error(`--to=${to}: use an action number, round:window (e.g. 2:1) or a round`);
    const round = Number(m[1]), step = m[2] === undefined ? null : Number(m[2]);
    const e = log.entries.find(x => x.phase === 'command' && x.round === round && (step === null || x.turnStep === step));
    if (!e) throw new Error(`--to=${to}: no orders were given in round ${round}${step === null ? '' : `, window ${step}`}`);
    return e.i;
}

const WINDOW = ['first', 'middle', 'final'];
const short = a => {
    const { type, player, ...rest } = a;
    const bits = Object.entries(rest).map(([k, v]) => `${k}=${typeof v === 'number' ? Math.round(v * 100) / 100 : v}`);
    return [type, ...bits].join(' ');
};
/** Unit ids → names in text (a name shared by two units gets the end of its id), so AI lines read easily. */
function namer(units) {
    const count = {};
    for (const u of units) if (u.name) count[u.name] = (count[u.name] || 0) + 1;
    const pairs = units.filter(u => u.name && u.id).map(u => [u.id, count[u.name] > 1 ? `${u.name}~${u.id.slice(-3)}` : u.name]).sort((a, b) => b[0].length - a[0].length);
    return text => pairs.reduce((t, [id, name]) => t.split(id).join(name), String(text));
}
function describe(log, e, named = x => x) {
    const who = e.by ? `${e.by}${e.actor === 'ai' ? '(AI)' : ''}` : '-';
    const when = e.phase === 'draft' ? 'draft' : e.phase === 'bidding' ? `R${e.round} bid` : `R${e.round} ${WINDOW[e.turnStep] || e.turnStep}`;
    return `#${String(e.i).padStart(3)} ${when.padEnd(10)} ${who.padEnd(7)} ${named(short(e.a))}`;
}
function summary(s) {
    const out = [`phase ${s.phase}, round ${s.round}`];
    if (s.phase === 'command') out.push(`window ${WINDOW[s.turnStep]}, ${E.activePlayer(s)} to act, master ${s.master}, bids p1 ${s.bids.p1} p2 ${s.bids.p2}, commands p1 ${s.commands.p1} p2 ${s.commands.p2}${s.activation ? `, ${s.activation.unitId} activated` : ''}`);
    if (s.phase === 'finished') out.push(`winner ${s.winner}`);
    out.push(`routed p1 ${s.routed.p1} p2 ${s.routed.p2}`);
    const lines = [out.join('; ')];
    for (const u of s.units.filter(x => x.owner).sort((a, b) => a.owner.localeCompare(b.owner)))
        lines.push(`  ${u.owner} ${u.id.padEnd(10)} ${String(u.name).padEnd(16)} x ${u.x.toFixed(1).padStart(6)} y ${u.y.toFixed(1).padStart(6)} angle ${String(Math.round(u.angle)).padStart(4)} strain ${u.strain}${u.activated ? ' activated' : ''}${u.routed ? ' ROUTED' : ''}`);
    return lines.join('\n');
}
/** Who decides next in state s. */
function toAct(s) {
    if (s.phase === 'draft') return s.draft.picker;
    if (s.phase === 'bidding') return ['p1', 'p2'].find(p => s.bids[p] === null);
    if (s.phase === 'command') return E.activePlayer(s);
    return null;
}

/** Replays to `to`, printing as it goes. Returns { state, index, mismatches }. */
function replay(log, { to, quiet = false, print = console.log } = {}) {
    const index = findIndex(log, to), mismatches = [];
    const fromCreate = (() => { try { return Boolean(log.create) && R.checksum(E.createGame(log.create)) === log.initialCheck; } catch (e) { return false; } })();
    print(`Game ${log.id}, started ${log.started}; ${log.entries.length} actions; rules ${log.meta?.rules}, AI ${log.meta?.ai || 'none'} (${log.meta?.aiLevel || '-'})`);
    print(fromCreate ? 'Start: rebuilt from the recorded createGame options (seed ' + log.create.seed + ').'
        : log.create ? 'Start: the createGame options no longer reproduce the recorded start; using the recorded start state.' : 'Start: recorded mid-game; using the recorded start state.');
    for (const n of log.notes || []) print(`  NOTE (game): ${n.text}`);
    let s = R.initialState(log, E);
    const named = namer(s.units);
    for (let i = 0; i < index; i++) {
        const e = log.entries[i];
        s = E.apply(s, e.a, e.review || {});
        const ok = !e.check || R.checksum(s) === e.check;
        if (!ok) mismatches.push(e.i);
        if (quiet && !e.notes && ok) continue;
        print(describe(log, e, named) + (ok ? '' : '   << CHECKSUM MISMATCH: the replay differs from the game here'));
        if (!quiet) for (const l of e.lines || []) print(`        ${l}`);
        if (e.ai && !quiet) print(named(`        AI: ${e.ai.note}${e.ai.top ? `  [pass ${e.ai.top.pass}; ${e.ai.top.options.slice(0, 3).map(o => `${o.value} ${o.plan}`).join(' | ')}]` : ''}`));
        for (const n of e.notes || []) print(`        NOTE: ${n.text}`);
    }
    const state = s;
    print(index < log.entries.length ? `\nStopped before action #${index}:` : `\nEnd of log:`);
    print(summary(state));
    if (index === log.entries.length && log.result?.check) {
        const ok = R.checksum(state) === log.result.check;
        if (!ok) mismatches.push('final');
        print(ok ? 'Final state matches the game.' : 'FINAL STATE DIFFERS from the game.');
    }
    print(mismatches.length ? `${mismatches.length} checksum mismatch(es), first at #${mismatches[0]}.` : 'Every recorded checksum matched.');
    return { state, index, mismatches };
}

/** Runs the current AI at state s for `player` with AIDEBUG on; returns its choice. */
function ask(s, player, { level = 'hard', print = console.log } = {}) {
    const AI = require('../ai');
    const was = process.env.AIDEBUG;
    process.env.AIDEBUG = '1';
    try {
        print(`\nAI (${level}) for ${player}, as it plays now:`);
        const t0 = Date.now(), choice = AI.choose(s, player, { level });
        const named = namer(s.units);
        print(`${Date.now() - t0} ms  ${named(choice.note)}`);
        for (const a of choice.actions) print(`    ${named(short(a))}`);
        if (choice.top) { print(`  pass ${choice.top.pass}; best options:`); for (const o of choice.top.options) print(`    ${o.value.toFixed(3)}  ${named(o.plan)}`); }
        return choice;
    } finally { if (was === undefined) delete process.env.AIDEBUG; else process.env.AIDEBUG = was; }
}

module.exports = { loadLog, listLogs, logPath, stateAt, findIndex, replay, ask, summary, toAct, namer };

if (require.main === module) {
    const args = process.argv.slice(2), flag = k => { const f = args.find(a => a === `--${k}` || a.startsWith(`--${k}=`)); return f === undefined ? undefined : f.includes('=') ? f.slice(f.indexOf('=') + 1) : true; };
    const file = args.find(a => !a.startsWith('--'));
    if (flag('list')) {
        const games = listLogs();
        if (!games.length) console.log('No games in logs/ yet (they are saved there when the game runs from tools/serve.py).');
        for (const g of games) console.log(`${g.name.padEnd(24)} ${String(g.updated).slice(0, 16).replace('T', ' ')}  round ${g.round} (${g.phase}), ${g.actions} actions, ${g.notes} note(s), AI ${g.ai || '-'}`);
        process.exit(0);
    }
    if (!file) {
        const lines = fs.readFileSync(__filename, 'utf8').split(/\r?\n/);
        console.log(lines.slice(2, lines.findIndex(l => l.startsWith(' */'))).map(l => l.replace(/^ \* ?/, '')).join('\n'));
        process.exit(1);
    }
    const log = loadLog(file);
    const { state, mismatches } = replay(log, { to: flag('to'), quiet: Boolean(flag('quiet')) });
    if (flag('state')) { fs.writeFileSync(flag('state'), JSON.stringify(state, null, 1)); console.log(`State written to ${flag('state')}.`); }
    // Stopping early asks the AI what it would do there, unless --no-ask.
    const to = flag('to'), asked = flag('ask') ?? (to && to !== true && to !== 'end' && !flag('no-ask') ? true : undefined);
    if (asked) {
        const player = asked === true ? toAct(state) : asked;
        if (!player || state.phase === 'finished') console.log('\nNobody is to act here.');
        else ask(state, player, { level: flag('level') || 'hard' });
    }
    process.exitCode = mismatches.length ? 2 : 0;
}
