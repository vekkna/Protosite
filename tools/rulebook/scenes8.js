// V5.3 Multi-Edge rulebook pictures (rulebook/index-v5.3m.html): Shaken when two edges are attacked at once.
{
const E = SeizeEngine;
const rad = d => d * Math.PI / 180;
const fwd = a => ({ x: Math.sin(rad(a)), y: -Math.cos(rad(a)) });
const L = { w: 69.29133858267717 / 20, h: 49.60629921259843 / 20 };   // Infantry, Halberds: 3.46" front x 2.48" deep
const P = { w: L.h, h: L.w };                                          // Cavalry: 2.48" front x 3.46" deep
const plainCards = () => document.querySelectorAll('#game-table .unit').forEach(e => e.classList.remove('gp-target', 'guided-active', 'gp-can-pivot'));
const readable = () => document.querySelectorAll('#game-table .unit').forEach(el => el.classList.remove('reverse-label'));
const ghostAt = (name, cx, cy, angle) => {
    const z = getUnitSizePx(unitStatsDB[name]);
    const pts = E.geometry.rect({ x: cx * 20 - z.width / 2, y: cy * 20 - z.height / 2, w: z.width, h: z.height, angle }).map(p => (p.x / 20) + ',' + (p.y / 20));
    return `<polygon class="ghost" points="${pts.join(' ')}"/>`;
};
const shakenOf = (g, id) => E.shaken(g, g.units.find(u => u.id === id));

// Three Infantry, each fighting Halberds to its front (flush, a little to the left). Cavalry adds a second front:
// a) flush on the right flank; b) touching only the front-right corner; c) touching only the rear-right corner.
const XS = [10, 22.5, 35], Y = 18, hal = X => ({ cx: X - 1.2, cy: Y - L.h });
// Centre of a Cavalry whose front-edge centre sits on point p, facing angle a.
const cavOn = (p, a) => { const f = fwd(a); return { cx: p.x - f.x * P.h / 2, cy: p.y - f.y * P.h / 2 }; };
const cav = [
    { cx: XS[0] + L.w / 2 + P.h / 2, cy: Y, angle: 270 },
    { ...cavOn({ x: XS[1] + L.w / 2, y: Y - L.h / 2 }, 225), angle: 225 },
    { ...cavOn({ x: XS[2] + L.w / 2, y: Y + L.h / 2 }, 315), angle: 315 }
];
const edgesUnits = [];
XS.forEach((X, i) => {
    edgesUnits.push({ id: 'i' + i, name: 'Infantry', owner: 'p1', cx: X, cy: Y, angle: 0 });
    edgesUnits.push({ id: 'h' + i, name: 'Halberds', owner: 'p2', ...hal(X), angle: 180 });
    edgesUnits.push({ id: 'c' + i, name: 'Cavalry', owner: 'p2', ...cav[i] });
});

Object.assign(window.SCENES, {
    // Unit basics: four edges; the front (gold) includes both front corners.
    'v53m-front': {
        rules: 'v53m',
        units: [{ id: 'a', name: 'Infantry', owner: 'p1', cx: 24, cy: 18 }],
        crop: [18, 14, 30, 22.5],
        annot: (g, h) => {
            const [fl, fr, rr, rl] = h.corners('a');
            return [
                h.seg(fr, rr, 'wline'), h.seg(rr, rl, 'wline'), h.seg(rl, fl, 'wline'),
                h.seg(fl, fr, 'line', 'style="stroke-width:0.2"'),
                h.dot(fl), h.dot(fr), h.dot(rr, undefined, '#ffffff'), h.dot(rl, undefined, '#ffffff'),
                h.text(h.off(h.mid('a', 0), 0, -0.55), 'FRONT: front edge + both front corners', 'call')
            ].join('');
        }
    },
    // Strike: when two edges are attacked at once, and how corners count.
    'v53m-edges': {
        rules: 'v53m', firstPick: 'p2', k: 0.75,
        units: edgesUnits,
        actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 2 }],
        crop: [5.5, 11.5, 41.5, 25.2],
        annot: (g, h) => {
            readable(); plainCards();
            const got = XS.map((X, i) => shakenOf(g, 'i' + i));
            window.__edges = got;
            const lab = [['Front and side:', 'shaken'], ['Corner counted as front:', 'not shaken'], ['Two edges either way:', 'shaken']];
            const out = [];
            XS.forEach((X, i) => {
                const [fl, fr] = h.edge('i' + i, 0);
                out.push(h.text({ x: X + 0.6, y: 22.9 }, lab[i][0], 'call'));
                out.push(h.text({ x: X + 0.6, y: 23.9 }, got[i] ? 'Shaken' : 'Not shaken', 'big'));
                if (i === 1) out.push(h.seg(fl, fr, 'line', 'style="stroke-width:0.2"'), h.dot(fr, 0.2, '#ff5a5a'));
                if (i === 2) out.push(h.dot(h.corners('i2')[2], 0.2, '#ff5a5a'));
            });
            return out.join('');
        }
    },
    // The Strike picture of V5.3, under Multi-Edge: Halberds on the front and Cavalry on the flank attack two edges at
    // once; the Spears' front on the Cavalry means it is ignored, so the Infantry isn't shaken.
    'v53m-flank-cancel': {
        ...window.SCENES['flank-cancel'], rules: 'v53m',
        annot: (g, h, h0) => {
            const without = JSON.parse(JSON.stringify(g));
            without.units = without.units.filter(u => u.id !== 'C');
            window.__cancelM = { shaken: shakenOf(g, 'A'), withoutSpears: shakenOf(without, 'A'),
                spearsFront: E.touchesFront(g.units.find(u => u.id === 'C'), g.units.find(u => u.id === 'B')) };
            return window.SCENES['flank-cancel'].annot(g, h, h0);
        }
    },
    // Strike, the rescue with a corner recast (designer 2026-12-09): Infantry A has Halberds D on its front, Cavalry B on
    // its left side and Light Cavalry X touching only its front-left corner: shaken whichever edge X counts as. The Spears
    // C charge B with their front, so B is ignored; the Infantry's player now counts X as touching the front, the same
    // edge as D: one edge, not shaken. Layout from an engine search for nothing overlapping (2026-12-09).
    'v53m-recast': (() => {
        const right = a => ({ x: Math.cos(rad(a)), y: Math.sin(rad(a)) }), add = (p, v, k) => ({ x: p.x + v.x * k, y: p.y + v.y * k });
        const dot = (a, b) => a.x * b.x + a.y * b.y;
        const corners = (s, a) => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, j]) => add(add({ x: 0, y: 0 }, right(a), i * s.w / 2), fwd(a), j * s.h / 2));
        const touchAt = (s, a, p, n) => { const k = corners(s, a).sort((u, v) => dot(u, n) - dot(v, n))[0]; return { x: p.x - k.x, y: p.y - k.y }; };
        const aA = 15, A0 = { x: 22, y: 20.5 }, fA = fwd(aA), rA = right(aA);
        const aD = aA + 180 - 10, D = touchAt(L, aD, add(add(A0, fA, L.h / 2), rA, 1.2), fA);
        const aB = aA + 90 + 8, B = touchAt(P, aB, add(add(A0, rA, -L.w / 2), fA, -1.1), { x: -rA.x, y: -rA.y });
        const nB = right(aB), aC = aB - 90 + 22, C = touchAt(L, aC, add(add(B, nB, P.w / 2), fwd(aB), -1.35), nB), C0 = add(C, fwd(aC), -4.2);
        const FL = add(add(A0, fA, L.h / 2), rA, -L.w / 2), n = { x: (fA.x - rA.x) / Math.SQRT2, y: (fA.y - rA.y) / Math.SQRT2 };
        const aX = Math.atan2(-n.x, n.y) * 180 / Math.PI + 15, fX = fwd(aX), X = { x: FL.x - fX.x * P.h / 2, y: FL.y - fX.y * P.h / 2 };
        return {
            rules: 'v53m', firstPick: 'p2',
            units: [
                { id: 'A', name: 'Infantry', owner: 'p1', cx: A0.x, cy: A0.y, angle: aA },
                { id: 'D', name: 'Halberds', owner: 'p2', cx: D.x, cy: D.y, angle: aD },
                { id: 'B', name: 'Cavalry', owner: 'p2', cx: B.x, cy: B.y, angle: aB },
                { id: 'X', name: 'Light Cavalry', owner: 'p2', cx: X.x, cy: X.y, angle: aX },
                { id: 'C', name: 'Spears', owner: 'p1', cx: C.x, cy: C.y, angle: aC }
            ],
            actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 2 }],
            crop: [10.8, 14.4, 27.9, 30.1],
            annot: (g, h) => {
                const without = JSON.parse(JSON.stringify(g));
                without.units = without.units.filter(u => u.id !== 'C');
                const Aw = without.units.find(u => u.id === 'A');
                window.__recast = { shaken: shakenOf(g, 'A'), withoutSpears: shakenOf(without, 'A'),
                    holders: E.multiEdgeHolders(without, Aw).map(x => x.id + ':' + x.edges.join('')).join(' '),
                    spearsFront: E.touchesFront(g.units.find(u => u.id === 'C'), g.units.find(u => u.id === 'B')) };
                readable(); plainCards();
                const [f1, f2] = h.edge('A', 0), fC = fwd(aC), rC = right(aC);
                const ghost = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => add(add(C0, rC, a * L.w / 2), fC, b * L.h / 2));
                return [`<polygon class="ghost" points="${ghost.map(p => p.x + ',' + p.y).join(' ')}"/>`,
                    h.arrow(add(C0, fC, L.h / 2 + 0.3), add(C, fC, -L.h / 2 - 0.3), 'line'),
                    h.seg(f1, f2, 'line', 'style="stroke-width:0.22"'), h.dot(h.corners('A')[0], undefined, '#ff5a5a')].join('');
            }
        };
    })(),
    // Withdraw, after: as V5.3's picture, without the V5.3 line rule.
    'v53m-withdraw-after': {
        ...window.SCENES['v53-withdraw-after'], rules: 'v53m',
        annot: (g, h, h0) => {
            const c0 = h0.c('i'), c = h.c('i'), mid = (c0.y + c.y) / 2;
            plainCards();
            return [ghostAt('Infantry', c0.x, c0.y, 0),
                h.arrow({ x: c0.x - 3.2, y: c0.y }, { x: c.x - 3.2, y: c.y }, 'line'),
                h.badge({ x: c.x - 4.1, y: mid - 0.3 }, 1),
                h.text({ x: c.x - 4.8, y: mid - 0.4 }, 'March 3″ backwards,', 'call', 'end'),
                h.text({ x: c.x - 4.8, y: mid + 0.35 }, 'out of contact', 'call', 'end'),
                h.badge({ x: c.x - 0.2, y: c.y + 3.0 }, 2),
                h.text({ x: c.x + 0.5, y: c.y + 3.2 }, 'Pivot 45°', 'call', 'start')].join('');
        }
    }
});
}
'ok';
