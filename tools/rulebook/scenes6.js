// V5.3 rulebook pictures (rulebook/index-v5.3.html): charges that stop where they touch, and a free Withdraw.
{
const MT1 = [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 }];
const ghostAt = (name, cx, cy, angle, style = '') => {
    const z = getUnitSizePx(unitStatsDB[name]);
    const pts = SeizeEngine.geometry.rect({ x: cx * 20 - z.width / 2, y: cy * 20 - z.height / 2, w: z.width, h: z.height, angle }).map(p => (p.x / 20) + ',' + (p.y / 20));
    return `<polygon class="ghost" style="${style}" points="${pts.join(' ')}"/>`;
};
const WD = {
    rules: 'v53', firstPick: 'p2',
    units: [{ id: 'i', name: 'Infantry', owner: 'p1', cx: 20, cy: 20 }, { id: 'x', name: 'Archers', owner: 'p1', cx: 9, cy: 30 },
        { id: 's', name: 'Spears', owner: 'p2', cx: 27, cy: 19.3, angle: 270 }, { id: 'y', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
    pre: [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'pass' },
        { type: 'activate', unitId: 's' }, { type: 'move', inches: 'max' }, { type: 'endActivation' }, { type: 'pass' },
        { type: 'activate', unitId: 'i' }],
    crop: [10, 10.5, 32, 25], hideOverlay: true
};
Object.assign(window.SCENES, {
    'v53-charge-angle': {
        // A whole Charge: March 3″, pivot 45° to clear the swamp, then on until the corner first touches.
        rules: 'v53', firstPick: 'p2',
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 19, cy: 18 }, { id: 'c', name: 'Cavalry', owner: 'p1', cx: 13, cy: 30 }],
        terrain: [{ type: 'swamp', cx: 13, cy: 21.5 }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 3 }, { type: 'pivot', degrees: 45 }, { type: 'move', inches: 'max' }],
        crop: [6, 14.2, 29, 32.6],
        annot: (g, h, h0) => {
            const s0 = h0.c('c'), p1 = { x: s0.x, y: s0.y - 3 }, e = h.c('c'), P = h.corners('c')[0];
            return [h0.poly('c'),
                `<polyline class="line" points="${s0.x},${s0.y} ${p1.x},${p1.y} ${e.x},${e.y}" marker-end="url(#rb-ah)"/>`,
                h.text(h.off(s0, 2.0, 0.6), 'Start', 'small', 'start'),
                h.badge(h.off(s0, -2.3, -1.4), 1), h.text(h.off(s0, -3.0, -1.2), 'March 3″', 'call', 'end'),
                h.badge(h.off(p1, 1.9, 0.1), 2), h.text(h.off(p1, 2.6, 0.3), 'Pivot 45°', 'call', 'start'),
                h.dot(P, 0.2, '#ff5a5a'),
                h.badge(h.off(e, 2.6, 0.2), 3), h.text(h.off(e, 3.3, 0.4), 'Charge 8″ more:', 'call', 'start'),
                h.text(h.off(e, 3.3, 1.2), 'stops where its', 'call', 'start'), h.text(h.off(e, 3.3, 2.0), 'corner touches', 'call', 'start'),
                h.text(h.off(e, 3.3, 2.75), 'still at its angle', 'small', 'start')].join('');
        }
    },
    'v53-withdraw': {
        ...WD, actions: WD.pre,
        annot: (g, h) => {
            const [e1, e2] = h.edge('i', 1);
            return [h.seg(e1, e2, 'rline', 'style="stroke-width:0.22"'),
                h.text(h.off(h.c('i'), 0, -2.0), 'Engaged', 'small'),
                h.text(h.off(h.c('i'), 0, 2.4), 'Master Tactician’s unit', 'call'),
                h.text(h.off(h.c('s'), 0.2, -2.6), 'Charged its flank', 'small')].join('');
        }
    },
    'v53-withdraw-after': {
        ...WD, actions: [...WD.pre, { type: 'move', inches: 4 }, { type: 'pivot', degrees: 90 }, { type: 'pivot', degrees: 45 }],
        annot: (g, h) => {
            const c = h.c('i');
            return [ghostAt('Infantry', 20, 20, 0),
                h.arrow({ x: 20, y: 18.4 }, { x: 20, y: c.y + 1.6 }, 'line'),
                h.badge({ x: 17.6, y: 18.2 }, 1), h.text({ x: 16.9, y: 18.0 }, 'March 4″ forwards,', 'small', 'end'), h.text({ x: 16.9, y: 18.7 }, 'out of contact', 'small', 'end'),
                h.badge(h.off(c, 0.4, -3.5), 2), h.text(h.off(c, 1.1, -3.3), 'Pivot 90°, then 45° more:', 'call', 'start'), h.text(h.off(c, 1.1, -2.55), 'both pivots of its Drill 2', 'small', 'start')].join('');
        }
    }
});
}
'ok';
