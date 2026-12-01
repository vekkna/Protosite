{
const MT1 = [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 }];   // with firstPick p2, p1 wins the tie
Object.assign(window.SCENES, {
    'charge-front': {
        firstPick: 'p2',
        units: [{ id: 'c', name: 'Cavalry', owner: 'p1', cx: 19.5, cy: 27 }, { id: 't', name: 'Infantry', owner: 'p2', cx: 23, cy: 16 }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'pivot', degrees: 20 }, { type: 'move', inches: 'max' }],
        crop: [14, 12.5, 30, 29.5],
        annot: (g, h, h0) => {
            const a = h0.mid('c', 0), b = h0.c('t'), [e1, e2] = h0.edge('t', 0);
            return [h0.poly('c'), h.seg(a, b, 'line dash'), h.dot(a, 0.16), h.dot(b, 0.16),
                h.seg(e1, e2, 'line', 'style="stroke-width:0.24"'),
                h.badge(h.off(h0.c('c'), -2.4, 0), 1), h.text(h.off(h0.c('c'), -2.4, 1.15), 'Start', ''),
                h.text(h.off(b, 2.4, -0.4), 'The line crosses the', 'small', 'start'), h.text(h.off(b, 2.4, 0.3), 'target’s front edge:', 'small', 'start'),
                h.text(h.off(b, 2.4, 1.05), 'only the front may', 'call', 'start'), h.text(h.off(b, 2.4, 1.8), 'be charged', 'call', 'start'),
                h.badge(h.off(h.c('c'), 2.4, 1.0), 2), h.text(h.off(h.c('c'), 3.1, 1.25), 'Pivot, march in, hinge', 'small', 'start'),
                h.text(h.off(h.c('c'), 3.1, 1.95), 'flush, slide to centre', 'small', 'start')].join('');
        }
    },
    'charge-flank': {
        firstPick: 'p2',
        units: [{ id: 'c', name: 'Cavalry', owner: 'p1', cx: 11, cy: 16.4, angle: 90 }, { id: 't', name: 'Infantry', owner: 'p2', cx: 22, cy: 14 }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 'max' }],
        crop: [7, 9, 28, 21],
        annot: (g, h, h0) => {
            const a = h0.mid('c', 0), b = h0.c('t'), [e1, e2] = h0.edge('t', 1);
            return [h0.poly('c'), h.seg(a, b, 'line dash'), h.dot(a, 0.16), h.dot(b, 0.16),
                h.seg(e1, e2, 'line', 'style="stroke:#7dff9a;stroke-width:0.24"'),
                h.text(h.off(h0.c('c'), 0, 2.0), 'Start', ''),
                h.text(h.off(b, 0, -2.2), 'Line crosses a flank:', 'small'), h.text(h.off(b, 0, -1.55), 'any reachable edge', 'call'),
                h.text(h.off(h.c('c'), -0.3, 3.0), 'Charges the flank, slides to its centre', 'small'),
                h.text(h.off(h.c('c'), -0.3, 3.8), 'Free strike: misses are rerolled', 'call')].join('');
        }
    },
    'withdraw': {
        firstPick: 'p2',
        units: [{ id: 'i', name: 'Infantry', owner: 'p1', cx: 20, cy: 20 }, { id: 'x', name: 'Archers', owner: 'p1', cx: 9, cy: 30 },
            { id: 's', name: 'Spears', owner: 'p2', cx: 27, cy: 19.3, angle: 270 }, { id: 'y', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
        actions: [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'pass' },
            { type: 'activate', unitId: 's' }, { type: 'move', inches: 'max' }, { type: 'endActivation' }, { type: 'pass' },
            { type: 'activate', unitId: 'i' }],
        crop: [10, 14, 30, 25],
        annot: (g, h) => {
            const [e1, e2] = h.edge('i', 1);
            return [h.seg(e1, e2, 'rline', 'style="stroke-width:0.22"'),
                h.text(h.off(h.c('i'), 0, -2.0), 'Engaged with one enemy only', 'small'),
                h.text(h.off(h.c('i'), 0, 2.4), 'Master Tactician’s unit', 'call'),
                h.text(h.off(h.c('s'), 0.2, -2.6), 'Charged its flank', 'small')].join('');
        }
    },
    'withdraw-after': {
        firstPick: 'p2',
        units: [{ id: 'i', name: 'Infantry', owner: 'p1', cx: 20, cy: 20 }, { id: 'x', name: 'Archers', owner: 'p1', cx: 9, cy: 30 },
            { id: 's', name: 'Spears', owner: 'p2', cx: 27, cy: 19.3, angle: 270 }, { id: 'y', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
        actions: [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'pass' },
            { type: 'activate', unitId: 's' }, { type: 'move', inches: 'max' }, { type: 'endActivation' }, { type: 'pass' },
            { type: 'activate', unitId: 'i' }, { type: 'withdraw', targetId: 's' }],
        crop: [10, 14, 30, 25],
        annot: (g, h, h0) => {
            const c = h.c('i'), f = h.fwd('i'), back = 3;
            const lined = h.off(c, f.x * back, f.y * back);
            return [
                `<rect class="ghost" style="stroke:#ffd23f" x="${lined.x - 1.73}" y="${lined.y - 1.24}" width="3.46" height="2.48" transform="rotate(90 ${lined.x} ${lined.y})"/>`,
                h.arrow(h.off(lined, -1.4, 0), h.off(c, 1.3, 0), 'line'),
                h.badge(h.off(lined, 0, -2.5), 1), h.text(h.off(lined, 0.7, -3.4), 'Turn to face it,', 'small', 'start'), h.text(h.off(lined, 0.7, -2.75), 'flush and centred', 'small', 'start'),
                h.badge(h.off(c, 0, 2.5), 2), h.text(h.off(c, 0, 3.75), 'March back ½ Pace (3″)', 'call')].join('');
        }
    }
});
}
'ok';
