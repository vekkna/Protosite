// V5.3 rulebook pictures (rulebook/index-v5.3.html): charges that stop where they touch, and a free Withdraw.
{
const MT1 = [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 }];
const ghostAt = (name, cx, cy, angle, style = '') => {
    const z = getUnitSizePx(unitStatsDB[name]);
    const pts = SeizeEngine.geometry.rect({ x: cx * 20 - z.width / 2, y: cy * 20 - z.height / 2, w: z.width, h: z.height, angle }).map(p => (p.x / 20) + ',' + (p.y / 20));
    return `<polygon class="ghost" style="${style}" points="${pts.join(' ')}"/>`;
};
// Withdraw (designer 2026-12-06): only the Master Tactician's units can Withdraw. The Spears charge the Infantry's
// flank at an angle; the Infantry marches 3" back out of contact and pivots 45°, so the line from the Spears' front to
// its centre now crosses its front edge: they can't charge its flank again (backing off alone wouldn't do that).
// No selection or strike-target outlines: the annotations mark what matters.
const plainCards = () => document.querySelectorAll('#game-table .unit').forEach(e => e.classList.remove('gp-target', 'guided-active', 'gp-can-pivot'));
const WD = {
    rules: 'v53', firstPick: 'p2',
    units: [{ id: 'i', name: 'Infantry', owner: 'p1', cx: 20, cy: 20 }, { id: 'x', name: 'Archers', owner: 'p1', cx: 9, cy: 32 },
        { id: 's', name: 'Spears', owner: 'p2', cx: 26.5, cy: 20, angle: 250 }, { id: 'y', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
    pre: [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'pass' },
        { type: 'activate', unitId: 's' }, { type: 'move', inches: 'max' }, { type: 'endActivation' }, { type: 'pass' },
        { type: 'activate', unitId: 'i' }],
    crop: [8.5, 14, 30.5, 28.5], hideOverlay: true
};
const HC = {
    rules: 'v53', firstPick: 'p1',
    units: [{ id: 'i', name: 'Infantry', owner: 'p1', cx: 20, cy: 17, angle: 180 }, { id: 'c', name: 'Cavalry', owner: 'p2', cx: 20, cy: 25, angle: 0 },
        { id: 'x', name: 'Archers', owner: 'p1', cx: 8, cy: 32 }, { id: 'y', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
    terrain: [{ type: 'hills', cx: 20, cy: 17 }],
    pre: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 1 }, { type: 'activate', unitId: 'c' }],
    crop: [9, 12.5, 32, 27.7], hideOverlay: true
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
            const ci = h.c('i'), cs = h.c('s');
            plainCards();
            return [h.text(h.off(cs, 0.6, -3.1), 'Not the Master Tactician’s:', 'small'),
                h.text(h.off(cs, 0.6, -2.4), 'can only Strike', 'small'),
                h.text(h.off(ci, 0, 2.6), 'Master Tactician’s:', 'call'),
                h.text(h.off(ci, 0, 3.35), 'can Strike or Withdraw', 'call')].join('');
        }
    },
    'v53-withdraw-after': {
        ...WD, actions: [...WD.pre, { type: 'move', inches: 3, backwards: true }, { type: 'pivot', degrees: 45 }],
        annot: (g, h, h0) => {
            const c0 = h0.c('i'), c = h.c('i'), mid = (c0.y + c.y) / 2, [f1, f2] = h.edge('i', 0), sf = h.mid('s', 0);
            plainCards();
            return [ghostAt('Infantry', c0.x, c0.y, 0),
                h.arrow({ x: c0.x - 3.2, y: c0.y }, { x: c.x - 3.2, y: c.y }, 'line'),
                h.badge({ x: c.x - 4.1, y: mid - 0.3 }, 1),
                h.text({ x: c.x - 4.8, y: mid - 0.4 }, 'March 3″ backwards,', 'call', 'end'),
                h.text({ x: c.x - 4.8, y: mid + 0.35 }, 'out of contact', 'call', 'end'),
                h.badge({ x: c.x - 0.2, y: c.y + 3.0 }, 2),
                h.text({ x: c.x + 0.5, y: c.y + 3.2 }, 'Pivot 45°', 'call', 'start'),
                h.seg(f1, f2, 'line', 'style="stroke-width:0.22"'),
                h.seg(sf, c, 'wline dash'),
                h.text(h.off(h.c('s'), 0.6, -3.1), 'The Spears’ line now crosses', 'small'),
                h.text(h.off(h.c('s'), 0.6, -2.4), 'its front: no flank charge', 'small')].join('');
        }
    },
    // Hills (designer 2026-12-06): a hill slows a unit entering it, not one that starts on it. The Cavalry, 5″ away, can't
    // charge the Infantry on the hill (entering it caps the move at 4″); the Infantry, starting on the hill, can charge it.
    'v53-hill-charge': {
        ...HC, actions: HC.pre,
        annot: (g, h) => {
            const cc = h.c('c'), ci = h.c('i'), stop = { x: cc.x, y: cc.y - 4 };
            plainCards();
            return [ghostAt('Cavalry', stop.x, stop.y, 0).replace('class="ghost"', 'class="rline dash"').replace('style=""', 'style="fill:rgba(255,90,90,0.15)"'),
                h.arrow(h.off(cc, -2.0, -1.0), h.off(stop, -2.0, 0.2), 'rline', 'rb-ahr'),
                h.text(h.off(stop, 1.9, -0.1), 'Entering the hill:', 'small', 'start'),
                h.text(h.off(stop, 1.9, 0.6), 'no more than 4″', 'small', 'start'),
                h.text(h.off(cc, 1.9, 0.2), 'Cavalry, 5″ away:', 'call', 'start'),
                h.text(h.off(cc, 1.9, 0.95), 'can’t charge', 'call', 'start'),
                h.text(h.off(ci, 0, -2.0), 'On the hill', 'small')].join('');
        }
    },
    'v53-hill-charge-after': {
        ...HC, actions: [...HC.pre, { type: 'endActivation' }, { type: 'activate', unitId: 'i' }, { type: 'move', inches: 'max' }],
        annot: (g, h, h0) => {
            const c0 = h0.c('i'), c = h.c('i');
            plainCards();
            return [ghostAt('Infantry', c0.x, c0.y, 180),
                h.arrow(h.off(c0, -2.3, 0), h.off(c, -2.3, 0), 'line'),
                h.text(h.off(c, 2.4, -1.1), 'Starts on the hill,', 'call', 'start'),
                h.text(h.off(c, 2.4, -0.35), 'so isn’t slowed:', 'call', 'start'),
                h.text(h.off(c, 2.4, 0.4), 'charges 5″', 'call', 'start')].join('');
        }
    }
});
}
'ok';
