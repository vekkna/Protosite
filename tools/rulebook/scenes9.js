// V5.3 No-Pivot Charge rulebook pictures (rulebook/index-v5.3n.html): a charge goes straight ahead, into any edge.
// Every distance and verdict drawn comes from the engine; window.__np<Name> records it.
{
const E = SeizeEngine, PX = 20;
const MT1 = [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 }];
const rad = d => d * Math.PI / 180, fwd = a => ({ x: Math.sin(rad(a)), y: -Math.cos(rad(a)) });
const plainCards = () => document.querySelectorAll('#game-table .unit').forEach(e => e.classList.remove('gp-target', 'guided-active', 'guided-ready', 'gp-can-pivot'));
const limit = (g, id) => E.moveLimit(g, g.units.find(u => u.id === id), { moved: 0, pivots: 0 }, false);
const poly = (pts, cls, style = '') => `<polygon class="${cls}" style="${style}" points="${pts.map(p => p.x + ',' + p.y).join(' ')}"/>`;
const ghostAt = (name, cx, cy, angle) => {
    const z = getUnitSizePx(unitStatsDB[name]);
    return poly(E.geometry.rect({ x: cx * PX - z.width / 2, y: cy * PX - z.height / 2, w: z.width, h: z.height, angle }).map(p => ({ x: p.x / PX, y: p.y / PX })), 'ghost');
};
// The strip a unit's front sweeps over when it goes `d` inches straight ahead.
const lane = (h, id, d, colour) => {
    const [a, b] = h.edge(id, 0), f = h.fwd(id), go = p => ({ x: p.x + f.x * d, y: p.y + f.y * d });
    return poly([a, b, go(b), go(a)], '', `fill:${colour};fill-opacity:0.3;stroke:${colour};stroke-width:0.08`);
};
const inches = d => { const q = Math.round(d * 4) / 4, w = Math.floor(q); return w + ({ 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' })[q - w] + '″'; };

Object.assign(window.SCENES, {
    // Who can charge: one straight into the side, one straight into the front, one that isn't facing the enemy.
    'v53n-charge': {
        rules: 'v53n', firstPick: 'p2', hideOverlay: true,
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 25, cy: 14.5, angle: 180 },
            { id: 'a', name: 'Cavalry', owner: 'p1', cx: 13.5, cy: 12.9, angle: 100 },
            { id: 'b', name: 'Spears', owner: 'p1', cx: 25.8, cy: 22.2, angle: 0 },
            { id: 'c', name: 'Light Cavalry', owner: 'p1', cx: 17.5, cy: 23.5, angle: 0 }],
        actions: [{ type: 'bid', player: 'p1', value: 3 }, { type: 'bid', player: 'p2', value: 1 }],
        crop: [9, 9.2, 33.5, 26.3],
        annot: (g, h) => {
            plainCards();
            const A = limit(g, 'a'), B = limit(g, 'b'), C = limit(g, 'c');
            window.__npCharge = { a: [A.max, A.charge], b: [B.max, B.charge], c: [C.max, C.charge] };
            const ma = h.mid('a', 0), fa = h.fwd('a'), mb = h.mid('b', 0), mc = h.mid('c', 0), along = (m, f, d) => ({ x: m.x + f.x * d, y: m.y + f.y * d });
            const la = h.lerp(ma, along(ma, fa, A.max), 0.5);
            return [lane(h, 'a', A.max, '#ffd23f'), lane(h, 'b', B.max, '#ffd23f'), lane(h, 'c', 6, '#ff5a5a'),
                h.arrow(ma, along(ma, fa, A.max - 0.1)), h.arrow(mb, along(mb, { x: 0, y: -1 }, B.max - 0.1)),
                h.arrow(mc, along(mc, { x: 0, y: -1 }, 5.8), 'rline', 'rb-ahr'),
                h.badge(h.off(la, -1.6, -2.2), 1), h.text(h.off(la, -0.9, -2.0), 'Charges the side', 'call', 'start'),
                h.badge({ x: 28.7, y: 18.6 }, 2), h.text({ x: 29.4, y: 18.8 }, 'Charges', 'call', 'start'), h.text({ x: 29.4, y: 19.6 }, 'the front', 'call', 'start'),
                h.badge({ x: 15.2, y: 20.2 }, 3), h.text({ x: 14.5, y: 20.0 }, 'Needs to pivot:', '', 'end'), h.text({ x: 14.5, y: 20.8 }, 'can’t charge', '', 'end')].join('');
        }
    },
    // Lining up: march and turn this round, charge the next.
    'v53n-line-up': {
        rules: 'v53n', firstPick: 'p2', hideOverlay: true,
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 19, cy: 18 }, { id: 'c', name: 'Cavalry', owner: 'p1', cx: 13, cy: 30 }],
        terrain: [{ type: 'swamp', cx: 13, cy: 21.5 }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 3 }, { type: 'pivot', degrees: 45 }, { type: 'endActivation' }, { type: 'pass' },
            ...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 'max' }],
        crop: [5, 14.2, 29.5, 32.6],
        annot: (g, h, h0) => {
            plainCards();
            const s0 = h0.c('c'), p1 = { x: s0.x, y: s0.y - 3 }, e = h.c('c');
            window.__npLine = { charged: g.activation?.charged, round: g.round, d: h.dist(p1, e) };
            return [h0.poly('c'), ghostAt('Cavalry', p1.x, p1.y, 45), h.arrow(s0, p1, 'wline', 'rb-ahw'), h.arrow(p1, e),
                h.badge({ x: 10.2, y: 28.0 }, 1), h.text({ x: 9.5, y: 27.4 }, 'This round:', '', 'end'), h.text({ x: 9.5, y: 28.2 }, 'march 3″,', '', 'end'), h.text({ x: 9.5, y: 29.0 }, 'pivot 45°', '', 'end'),
                h.dot(h.corners('c')[0], 0.2, '#ff5a5a'),
                h.badge(h.off(e, 2.8, 0.4), 2), h.text(h.off(e, 3.5, 0.2), 'Next round:', 'call', 'start'),
                h.text(h.off(e, 3.5, 1.0), `charge ${inches(h.dist(p1, e))}`, 'call', 'start'), h.text(h.off(e, 3.5, 1.8), 'straight ahead', 'call', 'start')].join('');
        }
    },
    // Two enemies level with each other: the charge ends touching both.
    'v53n-two': {
        rules: 'v53n', firstPick: 'p2', hideOverlay: true,
        units: [{ id: 'e', name: 'Infantry', owner: 'p2', cx: 18, cy: 14, angle: 180 }, { id: 'f', name: 'Spears', owner: 'p2', cx: 21.9, cy: 14, angle: 180 },
            { id: 'c', name: 'Cavalry', owner: 'p1', cx: 20, cy: 24.5, angle: 0 }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 'max' }],
        crop: [10.5, 11, 30, 26.8],
        annot: (g, h, h0) => {
            plainCards();
            const s0 = h0.c('c'), e = h.c('c');
            window.__npTwo = { charged: g.activation?.charged, strike: E.unitOptions(g, 'c').strike.filter(t => t.ok).map(t => t.id) };
            const [l, r] = h.edge('c', 0);
            return [h0.poly('c'), h.arrow({ x: e.x, y: s0.y }, { x: e.x, y: e.y + 2.2 }),
                h.seg(l, r, 'line', 'style="stroke-width:0.22"'),
                h.text(h.off(e, 2.0, 0.2), 'Touches both:', 'call', 'start'), h.text(h.off(e, 2.0, 0.95), 'strikes either one', 'call', 'start')].join('');
        }
    }
});
}
'ok';
