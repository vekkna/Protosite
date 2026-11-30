{
Object.assign(window.SCENES, {
    'charge-lines': {
        units: [{ id: 't', name: 'Infantry', owner: 'p2', cx: 24, cy: 15 },
            { id: 'a', name: 'Cavalry', owner: 'p1', cx: 21, cy: 24 },
            { id: 'b', name: 'Cavalry', owner: 'p1', cx: 13.5, cy: 14, angle: 90 }],
        crop: [9, 9.5, 32, 27],
        annot: (g, h) => {
            const c = h.c('t'), fa = h.mid('a', 0), fb = h.mid('b', 0);
            const [f1, f2] = h.edge('t', 0), sides = [1, 2, 3].map(i => h.edge('t', i));
            return [
                ...sides.map(([p, q]) => h.seg(p, q, 'line', 'style="stroke:#7dff9a;stroke-width:0.16"')),
                h.seg(f1, f2, 'line', 'style="stroke-width:0.24"'),
                h.seg(fa, c, 'line dash'), h.seg(fb, c, 'line dash', 'style="stroke:#7dff9a"'),
                h.dot(fa, 0.15), h.dot(fb, 0.15, '#7dff9a'), h.dot(c, 0.17, '#fff'),
                h.text(h.off(c, 0, -2.0), 'Target’s centre', 'small'),
                h.text(h.off(h.c('a'), 2.3, -0.4), 'Line crosses the', 'small', 'start'),
                h.text(h.off(h.c('a'), 2.3, 0.35), 'front edge:', 'small', 'start'),
                h.text(h.off(h.c('a'), 2.3, 1.15), 'front only', 'call', 'start'),
                h.text(h.off(h.c('b'), 0, 2.3), 'Line crosses a flank:', 'small'),
                h.text(h.off(h.c('b'), 0, 3.1), 'any edge it can reach', 'call', 'middle', 0).replace('class="call"', 'class="call" style="fill:#7dff9a"')
            ].join('');
        }
    }
});
}
'ok';
