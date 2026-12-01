{
const MT1 = [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 }];
// Outline (board inches) of a unit card of `name` centred at cx, cy with the given angle.
const ghostAt = (name, cx, cy, angle, style = '') => {
    const z = getUnitSizePx(unitStatsDB[name]);
    const pts = SeizeEngine.geometry.rect({ x: cx * 20 - z.width / 2, y: cy * 20 - z.height / 2, w: z.width, h: z.height, angle }).map(p => (p.x / 20) + ',' + (p.y / 20));
    return `<polygon class="ghost" style="${style}" points="${pts.join(' ')}"/>`;
};
const H0 = { start: [22.5, 22, 20], contact: [22.5 + 0.34202 * 5.323, 22 - 0.93969 * 5.323, 20] };
const S0 = { start: [27.1, 20, 0], contact: [27.1, 20 - 3.5197, 0] };
Object.assign(window.SCENES, {
    'hinge-1': {
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 24, cy: 14 }, { id: 'c', name: 'Infantry', owner: 'p1', cx: H0.contact[0], cy: H0.contact[1], angle: 20 }],
        crop: [15, 9.5, 33, 25.5],
        annot: (g, h) => {
            const P = h.corners('c')[0];
            return [ghostAt('Infantry', ...H0.start), h.arrow({ x: H0.start[0] + 0.34202 * 1.4, y: H0.start[1] - 0.93969 * 1.4 }, { x: h.c('c').x - 0.34202 * 1.5, y: h.c('c').y + 0.93969 * 1.5 }, 'line'),
                h.text({ x: H0.start[0], y: H0.start[1] + 2.2 }, 'Start', 'small'),
                h.dot(P, 0.2, '#ff5a5a'),
                h.badge(h.off(P, -1.3, 1.0), 1), h.text(h.off(P, -2.0, 1.25), 'Its front corner', 'call', 'end'), h.text(h.off(P, -2.0, 2.05), 'touches first', 'call', 'end')].join('');
        }
    },
    'hinge-2': {
        firstPick: 'p2',
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 24, cy: 14 }, { id: 'c', name: 'Infantry', owner: 'p1', cx: H0.start[0], cy: H0.start[1], angle: 20 }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 'max' }],
        crop: [15, 9.5, 33, 25.5],
        annot: (g, h) => {
            const P = h.corners('c')[0], r = 4.3, arc = d => ({ x: P.x + r * Math.cos(d * Math.PI / 180), y: P.y + r * Math.sin(d * Math.PI / 180) });
            const s = arc(34), e = arc(4);
            return [ghostAt('Infantry', ...H0.contact, 'stroke:#ffd23f'),
                `<path class="line" d="M${s.x},${s.y} A${r},${r} 0 0 0 ${e.x},${e.y}" marker-end="url(#rb-ah)"/>`,
                h.dot(P, 0.2, '#ff5a5a'),
                h.badge(h.off(h.c('c'), 0, 2.9), 2), h.text(h.off(h.c('c'), 0, 4.1), 'Hinge on that point', 'call'), h.text(h.off(h.c('c'), 0, 4.9), 'until flush', 'call')].join('');
        }
    },
    'slide-1': {
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 24, cy: 14 }, { id: 'c', name: 'Infantry', owner: 'p1', cx: S0.contact[0], cy: S0.contact[1] }],
        crop: [17.5, 9.5, 35, 23.5],
        annot: (g, h) => {
            const m = h.mid('t', 0);
            return [ghostAt('Infantry', ...S0.start), h.arrow({ x: S0.start[0], y: S0.start[1] - 1.3 }, h.off(h.c('c'), 0, 1.4), 'line'),
                h.text({ x: S0.start[0] + 2.2, y: S0.start[1] + 0.3 }, 'Start', 'small', 'start'),
                h.dot(m, 0.2, '#fff'), h.text(h.off(m, -0.5, 0.95), 'Centre of', 'small', 'end'), h.text(h.off(m, -0.5, 1.65), 'the edge', 'small', 'end'),
                h.badge(h.off(h.c('c'), 2.4, -0.6), 1), h.text(h.off(h.c('c'), 3.1, -0.35), 'Flush, but', 'call', 'start'), h.text(h.off(h.c('c'), 3.1, 0.45), 'not at the centre', 'call', 'start')].join('');
        }
    },
    'slide-2': {
        firstPick: 'p2',
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 24, cy: 14 }, { id: 'c', name: 'Infantry', owner: 'p1', cx: S0.start[0], cy: S0.start[1] }],
        actions: [...MT1, { type: 'activate', unitId: 'c' }, { type: 'move', inches: 'max' }],
        crop: [17.5, 9.5, 35, 23.5],
        annot: (g, h) => {
            const m = h.mid('t', 0), c = h.c('c');
            return [ghostAt('Infantry', ...S0.contact, 'stroke:#ffd23f'),
                h.arrow({ x: S0.contact[0] + 1.4, y: c.y + 2.0 }, { x: c.x - 1.0, y: c.y + 2.0 }, 'line'),
                h.dot(m, 0.2, '#fff'),
                h.badge(h.off(c, -3.4, 0.6), 2), h.text(h.off(c, 0.3, 3.3), 'Slide sideways (free)', 'call'), h.text(h.off(c, 0.3, 4.1), 'until it touches the centre', 'call')].join('');
        }
    }
});
}
'ok';
