{
const MT1 = [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 }];
const nearestEdge = (h, from, id) => [0, 1, 2, 3].map(i => h.mid(id, i)).sort((a, b) => h.dist(a, from) - h.dist(b, from))[0];
Object.assign(window.SCENES, {
    'shoot': {
        firstPick: 'p2',
        units: [{ id: 'a', name: 'Archers', owner: 'p1', cx: 16, cy: 28 }, { id: 'f', name: 'Infantry', owner: 'p1', cx: 20.5, cy: 22 },
            { id: 't1', name: 'Infantry', owner: 'p2', cx: 17, cy: 15.5 }, { id: 't2', name: 'Crossbows', owner: 'p2', cx: 8.5, cy: 14 },
            { id: 't3', name: 'Spears', owner: 'p2', cx: 28.5, cy: 12 }, { id: 't4', name: 'Light Cavalry', owner: 'p2', cx: 24.3, cy: 18.8 }],
        terrain: [{ type: 'forest', cx: 12.1, cy: 20.4 }],
        actions: [...MT1, { type: 'activate', unitId: 'a' }],
        crop: [4, 8, 36, 31], hideOverlay: true,
        annot: (g, h) => {
            const o = h.opts('a'), from = h.mid('a', 0), verdict = Object.fromEntries(o.shoot.map(t => [t.id, t]));
            window.__shoot = o.shoot.map(t => ({ id: t.id, ok: t.ok, reason: t.reason }));
            const label = { t1: ['Visible, in range', 'Shoot!'], t2: ['Forest blocks', 'both near edges'], t3: ['Out of range', '(over 14″)'], t4: ['Unit in the way', 'of both near edges'] };
            const pos = { t1: [0, -2.2], t2: [0, -2.4], t3: [0, -2.4], t4: [2.0, -0.2] };
            return [h.dot(from, 0.16), ...['t1', 't2', 't3', 't4'].map(id => {
                const ok = verdict[id]?.ok, to = id === 't1' ? h.mid(id, 0) : nearestEdge(h, from, id), c = h.c(id), [dx, dy] = pos[id];
                const extra = id === 't2' || id === 't4' ? (() => { const side = [1, 3].map(i => h.mid(id, i)).sort((a, b) => id === 't2' ? b.x - a.x : a.x - b.x)[0]; return h.seg(from, side, 'rline dash') + h.dot(side, 0.13, '#ff5a5a'); })() : '';
                return extra + h.seg(from, to, ok ? 'line' : 'rline dash') + h.dot(to, 0.13, ok ? '#ffd23f' : '#ff5a5a')
                    + h.text(h.off(c, dx, dy), label[id][0], ok ? 'call' : '', dx ? 'start' : 'middle') + h.text(h.off(c, dx, dy + 0.75), label[id][1], 'small', dx ? 'start' : 'middle');
            }), h.text(h.off(h.c('a'), 0, 2.2), 'Archers · Range 14″', 'call')].join('');
        }
    },
    'shaken': {
        units: [{ id: 'A', name: 'Infantry', owner: 'p1', cx: 20, cy: 20 }, { id: 'B', name: 'Cavalry', owner: 'p2', cx: 16.53, cy: 20, angle: 90 },
            { id: 'C', name: 'Spears', owner: 'p1', cx: 16.53, cy: 26.5 }, { id: 'D', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
        crop: [11, 15, 26, 29],
        annot: (g, h) => {
            const [e1, e2] = h.edge('A', 3);
            return [h.seg(e1, e2, 'rline', 'style="stroke-width:0.22"'),
                h.text(h.off(h.c('A'), 0, -1.9), 'A: Shaken, can’t strike', 'call'),
                h.text(h.off(h.c('B'), 0, -2.4), 'B’s front touches A’s flank', 'small'),
                h.text(h.off(h.c('A'), -0.4, 1.95), 'A', 'big'), h.text(h.off(h.c('B'), 0.0, 2.2), 'B', 'big'), h.text(h.off(h.c('C'), 2.4, 0.3), 'C', 'big')].join('');
        }
    },
    'shaken-2': {
        firstPick: 'p2',
        units: [{ id: 'A', name: 'Infantry', owner: 'p1', cx: 20, cy: 20 }, { id: 'B', name: 'Cavalry', owner: 'p2', cx: 16.53, cy: 20, angle: 90 },
            { id: 'C', name: 'Spears', owner: 'p1', cx: 16.53, cy: 26.5 }, { id: 'D', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
        actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'activate', unitId: 'C' }, { type: 'move', inches: 'max' }, { type: 'endActivation' }],
        crop: [11, 15, 26, 29],
        annot: (g, h, h0) => {
            window.__shakenA = h.opts('A').shaken;
            const [e1, e2] = h.edge('A', 3);
            return [h0.poly('C'), h.arrow(h.off(h0.c('C'), 0, -1.0), h.off(h.c('C'), 0, 1.0), 'line'),
                h.seg(e1, e2, 'line', 'style="stroke:#7dff9a;stroke-width:0.22"'),
                h.text(h.off(h.c('A'), 0, -1.9), 'A can strike again', 'call'),
                h.text(h.off(h.c('C'), 3.3, 0.6), 'C charges B:', 'small', 'start'), h.text(h.off(h.c('C'), 3.3, 1.3), 'B now touches', 'small', 'start'), h.text(h.off(h.c('C'), 3.3, 2.0), 'another of A’s side', 'small', 'start'),
                h.text(h.off(h.c('A'), -0.4, 1.95), 'A', 'big'), h.text(h.off(h.c('B'), 0, -2.2), 'B', 'big'), h.text(h.off(h.c('C'), -2.3, 0.3), 'C', 'big')].join('');
        }
    },
    'loose': {
        firstPick: 'p2',
        units: [{ id: 'l', name: 'Light Infantry', owner: 'p1', cx: 20, cy: 27 }, { id: 's', name: 'Spears', owner: 'p1', cx: 20, cy: 23 }, { id: 'x', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
        actions: [...MT1, { type: 'activate', unitId: 'l' }, { type: 'move', inches: 7 }],
        crop: [12.5, 16, 31.5, 30],
        annot: (g, h, h0) => [h0.poly('l'), h.arrow(h.off(h0.c('l'), 0, -1.3), h.off(h.c('l'), 0, 1.3), 'line'),
            h.text(h.off(h0.c('l'), 2.4, 0.3), 'Defence 4*: Loose Formation', 'small', 'start'),
            h.text(h.off(h.c('s'), 2.4, 0.3), 'Marches straight through', 'call', 'start'),
            h.text(h.off(h.c('s'), 2.4, 1.05), 'a friendly unit…', 'call', 'start'),
            h.text(h.off(h.c('l'), 2.4, 0.3), '…but must not end touching it', 'small', 'start')].join('')
    },
    'slowing': {
        firstPick: 'p2',
        units: [{ id: 'i', name: 'Infantry', owner: 'p1', cx: 14, cy: 27 }, { id: 'l', name: 'Light Infantry', owner: 'p1', cx: 26, cy: 27 }, { id: 'x', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4 }],
        terrain: [{ type: 'field', cx: 14, cy: 21.5 }, { type: 'field', cx: 26, cy: 21.5 }],
        actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 1 }, { type: 'pass' },
            { type: 'activate', unitId: 'i' }, { type: 'move', inches: 'max' }, { type: 'endActivation' },
            { type: 'activate', unitId: 'l' }, { type: 'move', inches: 'max' }],
        crop: [7, 15, 36, 30],
        annot: (g, h, h0) => {
            const full = h0.off(h0.c('i'), 0, -6);
            return [h0.poly('i'), h0.poly('l'),
                `<rect class="ghost" style="stroke:#ff5a5a" x="${full.x - 1.73}" y="${full.y - 1.24}" width="3.46" height="2.48"/>`,
                h.arrow(h.off(h0.c('i'), 0, -1.3), h.off(h.c('i'), 0, 1.3), 'line'), h.arrow(h.off(h0.c('l'), 0, -1.3), h.off(h.c('l'), 0, 1.3), 'line'),
                h.text(h.off(full, 0, -1.6), 'Pace 6 would reach here', 'small'),
                h.text(h.off(h.c('i'), -2.2, 0.0), 'Stops at', 'call', 'end'), h.text(h.off(h.c('i'), -2.2, 0.75), '4″', 'call', 'end'),
                h.text(h.off(h.c('l'), 2.2, 0.0), 'Pace 7*: ignores', 'call', 'start'), h.text(h.off(h.c('l'), 2.2, 0.75), 'slowing, full 7″', 'call', 'start')].join('');
        }
    },
    'forest-shoot': {
        firstPick: 'p2',
        units: [{ id: 'a', name: 'Archers', owner: 'p1', cx: 14.4, cy: 24.4 }, { id: 'b', name: 'Archers', owner: 'p1', cx: 25.8, cy: 23.6 },
            { id: 't', name: 'Infantry', owner: 'p2', cx: 14.5, cy: 13 }, { id: 'u', name: 'Spears', owner: 'p2', cx: 26, cy: 13 }],
        terrain: [{ type: 'forest', cx: 14.4, cy: 26 }, { type: 'forest', cx: 25.8, cy: 23.6 }],
        actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'activate', unitId: 'a' }],
        crop: [7, 9.5, 33, 30], hideOverlay: true,
        annot: (g, h) => {
            const A = h.opts('a').shoot, fa = h.mid('a', 0), fb = h.mid('b', 0);
            const g2 = { ...g, activation: { ...g.activation, unitId: 'b' } };
            const B = SeizeEngine.unitOptions(g2, 'b').shoot;
            window.__forest = { a: A.map(t => [t.id, t.ok, t.reason]), b: B.map(t => [t.id, t.ok, t.reason]) };
            const okA = A.find(t => t.id === 't')?.ok, okB = B.find(t => t.id === 'u')?.ok;
            return [h.seg(fa, h.mid('t', 0), okA ? 'line' : 'rline dash'), h.seg(fb, h.mid('u', 0), okB ? 'line' : 'rline dash'),
                h.dot(fa, 0.15), h.dot(fb, 0.15, '#ff5a5a'),
                h.text(h.off(h.c('a'), 0, 3.6), 'Front edge clear of the trees:', 'small'), h.text(h.off(h.c('a'), 0, 4.35), okA ? 'can shoot out' : 'can’t shoot', okA ? 'call' : '', 'middle'),
                h.text(h.off(h.c('b'), 0, 3.6), 'Deep in the forest:', 'small'), h.text(h.off(h.c('b'), 0, 4.35), okB ? 'can shoot' : 'line starts in the trees', okB ? 'call' : '', 'middle')].join('');
        }
    },
    'hills': {
        firstPick: 'p2',
        units: [{ id: 'a', name: 'Archers', owner: 'p1', cx: 15, cy: 25 }, { id: 'f', name: 'Infantry', owner: 'p1', cx: 15, cy: 20.5 },
            { id: 't', name: 'Spears', owner: 'p2', cx: 15, cy: 13 },
            { id: 'c', name: 'Crossbows', owner: 'p1', cx: 29, cy: 26.5 }, { id: 'u', name: 'Halberds', owner: 'p2', cx: 29, cy: 14.5 }],
        terrain: [{ type: 'hills', cx: 15, cy: 26.2 }, { type: 'hills', cx: 29, cy: 20.5 }],
        actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 2 }, { type: 'activate', unitId: 'a' }],
        crop: [7, 9.5, 37, 30.5], hideOverlay: true,
        annot: (g, h) => {
            const A = h.opts('a').shoot;
            const g2 = { ...g, activation: { ...g.activation, unitId: 'c' } };
            const C = SeizeEngine.unitOptions(g2, 'c').shoot;
            window.__hills = { a: A.map(t => [t.id, t.ok, t.reason]), c: C.map(t => [t.id, t.ok, t.reason]) };
            const okA = A.find(t => t.id === 't')?.ok, okC = C.find(t => t.id === 'u')?.ok;
            return [h.seg(h.mid('a', 0), h.mid('t', 0), okA ? 'line' : 'rline dash'), h.seg(h.mid('c', 0), h.mid('u', 0), okC ? 'line' : 'rline dash'),
                h.text(h.off(h.c('a'), 0, 3.2), 'On the hill: sees over', 'small'), h.text(h.off(h.c('a'), 0, 3.95), 'the Infantry', okA ? 'call' : '', 'middle'),
                h.text(h.off(h.c('c'), 0, 2.2), 'Both off the hill:', 'small'), h.text(h.off(h.c('c'), 0, 2.95), 'the hill blocks the line', okC ? 'call' : '', 'middle')].join('');
        }
    }
});
}
'ok';
