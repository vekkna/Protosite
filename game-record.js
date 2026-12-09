/*
 * Game records: a log of one game that replays it exactly.
 * The engine is deterministic from its state (the dice seed lives in it), so the state the game started from plus
 * every engine action applied, in order, rebuilds every position. Each entry also carries who acted, the round and
 * turn, the engine's log lines, a checksum of the state after it (to prove a replay matches), the AI's reasoning for
 * its own decisions, and the player's notes.
 * Used by guided-play.js in the browser (recording, notes, download) and by tools/replay.js in Node (replay).
 *
 * Log format (format 'seize-the-day-log', version 1):
 *   { format, version, id, started, updated, meta: { ai, aiLevel, rules, bidCap, tileSize, armySize },
 *     create: createGame options incl. seed (null when recording began mid-game), initial: the starting state,
 *     initialCheck, notes: [{ text, t }] (about the whole game), undone: [entries taken back with Undo],
 *     entries: [{ i, a: action, by: 'p1'|'p2', actor: 'human'|'ai', phase, round, turnStep, review?, lines: [engine log],
 *                 check, t, ai?: { note, top, level }, notes?: [{ text, t }] }] }
 */
const GameRecord = (() => {
    const FORMAT = 'seize-the-day-log', VERSION = 1;
    const copy = x => JSON.parse(JSON.stringify(x));

    /** FNV-1a over the state's JSON: equal states give equal checksums (key order is fixed by the engine). */
    function checksum(state) {
        const text = JSON.stringify(state);
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
        return (h >>> 0).toString(16).padStart(8, '0');
    }

    function start(initial, { create = null, meta = {}, id } = {}) {
        const now = new Date().toISOString();
        return { format: FORMAT, version: VERSION, id: id || `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
            started: now, updated: now, meta: { ...meta }, create: create && copy(create), initial: copy(initial),
            initialCheck: checksum(initial), notes: [], undone: [], entries: [] };
    }

    /** The player an action belongs to, read from the state before it. */
    function actor(prev, a, E) {
        if (a.player) return a.player;
        if (prev.phase === 'draft') return prev.draft?.picker || null;
        if (prev.phase === 'command') return E.activePlayer(prev);
        return null;
    }
    /** Engine log lines the action added (the engine keeps the newest first, at most 60). */
    function newLines(prev, next) {
        const before = prev.log || [], after = next.log || [];
        if (!before.length) return after.slice().reverse();
        for (let k = 0; k <= after.length; k++) {
            if (after[k] === before[0] && (before.length < 2 || after[k + 1] === before[1])) return after.slice(0, k).reverse();
        }
        return after.slice().reverse();
    }

    /** Append one applied action. `extra`: { actor: 'ai'|'human', ai: { note, top, level }, review }. */
    function record(rec, prev, a, next, E, extra = {}) {
        const entry = { i: rec.entries.length, a: copy(a), by: actor(prev, a, E), actor: extra.actor || 'human',
            phase: prev.phase, round: prev.round, turnStep: prev.turnStep };
        if (extra.review && (extra.review.reviewRoundEnd || extra.review.reviewTurnEnd)) entry.review = { ...extra.review };
        entry.lines = newLines(prev, next);
        entry.check = checksum(next);
        entry.t = new Date().toISOString();
        if (extra.ai) entry.ai = copy(extra.ai);
        rec.entries.push(entry);
        rec.updated = entry.t;
        return entry;
    }

    /** Undo: drop the entries past `length`, keeping them (and any notes on them) under `undone`. */
    function truncate(rec, length) {
        if (!rec || length >= rec.entries.length) return;
        for (const e of rec.entries.splice(length)) rec.undone.push({ ...e, undoneAt: new Date().toISOString() });
    }

    function addNote(rec, index, text) {
        text = String(text || '').trim();
        if (!text) return null;
        const note = { text, t: new Date().toISOString() };
        if (index === null || index === undefined || index < 0) rec.notes.push(note);
        else { const e = rec.entries[index]; if (!e) return null; (e.notes ||= []).push(note); }
        rec.updated = note.t;
        return note;
    }

    /** Entries grouped into turns: one draft pick (with its terrain and deployment), a round's bids, an activation, a pass. */
    function turns(rec) {
        const out = [];
        let cur = null;
        for (const e of rec.entries) {
            const t = e.a.type;
            const fresh = !cur || e.phase !== cur.phase || e.round !== cur.round
                || (e.phase === 'draft' && (t === 'pick' || t === 'autoDraft' || e.by !== cur.by))
                || (e.phase === 'command' && (t === 'activate' || t === 'pass' || e.by !== cur.by || cur.closed));
            if (fresh) out.push(cur = { first: e.i, last: e.i, phase: e.phase, round: e.round, turnStep: e.turnStep, by: e.by, actor: e.actor, entries: [] });
            cur.entries.push(e); cur.last = e.i;
            if (e.actor === 'ai') cur.actor = 'ai';
            cur.closed = t === 'pass' || t === 'endActivation';
        }
        return out;
    }

    // ---------- replay ----------
    /** The state the log starts from: createGame(create) when it reproduces the recorded start, else the recorded start. */
    function initialState(log, E) {
        if (log.create) {
            try { const s = E.createGame(log.create); if (checksum(s) === log.initialCheck) return s; } catch (e) { /* fall back */ }
        }
        return copy(log.initial);
    }
    /**
     * The state after the first `index` entries (index 0 = the start, entries.length or undefined = the end).
     * Throws if an action no longer applies. `onEntry(entry, prev, next, ok)` sees each step; ok = checksum matches.
     */
    function stateAt(log, index, E, onEntry) {
        let s = initialState(log, E);
        const n = index === undefined || index === null ? log.entries.length : Math.max(0, Math.min(index, log.entries.length));
        for (let i = 0; i < n; i++) {
            const e = log.entries[i], prev = s;
            s = E.apply(s, e.a, e.review || {});
            if (onEntry) onEntry(e, prev, s, !e.check || checksum(s) === e.check);
        }
        return s;
    }
    /** Replays the whole log: { state, mismatches: [entry indices whose checksum differs], error }. */
    function verify(log, E) {
        const mismatches = [];
        let state = null, error = null;
        try { state = stateAt(log, undefined, E, (e, prev, next, ok) => { if (!ok) mismatches.push(e.i); }); } catch (err) { error = err.message; }
        return { state, mismatches, error, startsFromCreate: Boolean(log.create) && (() => { try { return checksum(E.createGame(log.create)) === log.initialCheck; } catch (e) { return false; } })() };
    }

    return { FORMAT, VERSION, checksum, start, record, truncate, addNote, turns, initialState, stateAt, verify, newLines };
})();
if (typeof module !== 'undefined') module.exports = GameRecord;
