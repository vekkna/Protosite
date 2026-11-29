// Rulebook example scenes. Coordinates are board inches (48 x 36); a unit's cx/cy is its centre.
// p1 plays from the bottom edge (light cards), p2 from the top (dark cards). Angle 0 faces up the table.
window.SCENES = {
    'fronts-flanks': {
        units: [{ id: 'a', name: 'Infantry', owner: 'p1', cx: 24, cy: 18 }],
        crop: [18, 14, 30, 22.5],
        annot: (g, h) => {
            const [fl, fr, rr, rl] = h.corners('a');
            return [
                h.seg(fr, rr, 'rline'), h.seg(rr, rl, 'rline'), h.seg(rl, fl, 'rline'),
                h.seg(fl, fr, 'line', 'style="stroke-width:0.2"'),
                h.dot(fl), h.dot(fr), h.dot(rr, 0.15, '#ff5a5a'), h.dot(rl, 0.15, '#ff5a5a'),
                h.text(h.off(h.mid('a', 0), 0, -0.55), 'FRONT: front edge + both front corners', 'call'),
                h.text(h.off(h.mid('a', 2), 0, 1.0), 'FLANK: rear edge + rear corners', ''),
                h.text(h.off(h.mid('a', 3), -0.35, 0.18), 'Flank', '', 'end'),
                h.text(h.off(h.mid('a', 1), 0.35, 0.18), 'Flank', '', 'start')
            ].join('');
        }
    },
    'battlefield': {
        k: 0.55,
        units: [
            { id: 'a', name: 'Infantry', owner: 'p1', cx: 14, cy: 33 }, { id: 'b', name: 'Archers', owner: 'p1', cx: 24, cy: 33.2 },
            { id: 'c', name: 'Cavalry', owner: 'p1', cx: 36, cy: 32.5 },
            { id: 'd', name: 'Spears', owner: 'p2', cx: 18, cy: 2.8 }, { id: 'e', name: 'Crossbows', owner: 'p2', cx: 28, cy: 2.8 },
            { id: 'f', name: 'Light Cavalry', owner: 'p2', cx: 40, cy: 3.2 }
        ],
        annot: (g, h) => [
            `<rect class="zone" x="0.1" y="0.1" width="47.8" height="5.9"/>`, `<rect class="zone" x="0.1" y="30" width="47.8" height="5.9"/>`,
            h.text({ x: 3.5, y: 4.2 }, 'Player 2 deployment zone · 6″', 'call', 'start'),
            h.text({ x: 3.5, y: 31.6 }, 'Player 1 deployment zone · 6″', 'call', 'start'),
            h.arrow({ x: 24, y: 18 }, { x: 24, y: 6.25 }, 'wline', 'rb-ahw'), h.arrow({ x: 24, y: 18 }, { x: 24, y: 29.75 }, 'wline', 'rb-ahw'),
            h.text({ x: 24.6, y: 18.25 }, '24″ between the zones', 'big', 'start'),
            h.arrow({ x: 24, y: 8.6 }, { x: 0.3, y: 8.6 }, 'wline', 'rb-ahw'), h.arrow({ x: 24, y: 8.6 }, { x: 47.7, y: 8.6 }, 'wline', 'rb-ahw'),
            h.text({ x: 24, y: 8.1 }, '48″ (4 feet) wide', 'big'),
            h.arrow({ x: 45, y: 18 }, { x: 45, y: 0.3 }, 'wline', 'rb-ahw'), h.arrow({ x: 45, y: 18 }, { x: 45, y: 35.7 }, 'wline', 'rb-ahw'),
            h.text({ x: 44.4, y: 22.25 }, '36″ (3 feet) deep', 'big', 'end')
        ].join('')
    },
    'draft-pool': {
        k: 0.55,
        units: (() => {
            const names = ['Infantry', 'Spears', 'Cavalry', 'Archers', 'Crossbows', 'Light Infantry', 'Halberds', 'Heavy Infantry',
                'Heavy Cavalry', 'Lancers', 'Light Cavalry', 'Mounted Archers', 'Handgunners', 'Fanatics', 'Volley Gun', 'War Wagon'];
            return names.map((name, i) => ({ id: 'u' + i, name, cx: 7.5 + (i % 4) * 11, cy: 9.6 + Math.floor(i / 4) * 5.6, angle: 0 }));
        })(),
        annot: (g, h) => [
            `<rect class="zone" x="0.1" y="0.1" width="47.8" height="5.9"/>`, `<rect class="zone" x="0.1" y="30" width="47.8" height="5.9"/>`,
            h.text({ x: 24, y: 3.6 }, 'No draft card may touch a deployment zone', 'call'),
            h.text({ x: 24, y: 7.2 }, '16 unit cards in an evenly spaced 4 × 4 grid', 'big')
        ].join('')
    },
    'draft-pick': {
        units: (() => {
            const names = ['Infantry', 'Spears', 'Cavalry', 'Archers', 'Crossbows', 'Light Infantry', 'Halberds', 'Heavy Infantry',
                'Heavy Cavalry', 'Lancers', 'Light Cavalry', 'Mounted Archers', 'Handgunners', 'Fanatics', 'Volley Gun', 'War Wagon'];
            return names.map((name, i) => ({ id: 'u' + i, name, cx: 7.5 + (i % 4) * 11, cy: 9.6 + Math.floor(i / 4) * 5.6, angle: 0 }));
        })(),
        deck: ['forest', 'hills', 'field'],
        actions: [
            { type: 'pick', player: 'p1', unitId: 'u9' },
            { type: 'placeTerrain', player: 'p1', x: 20.3 * 20, y: 23.0 * 20 },
            { type: 'deploy', player: 'p1', x: 27.75 * 20 - 34.6, y: 32.5 * 20 - 24.8, angle: 0 }
        ],
        crop: [5, 13, 37, 36], k: 0.72,
        annot: (g, h, h0) => {
            const was = h0.c('u9'), now = h.c('u9');
            return [
                `<rect class="zone" x="0.1" y="30" width="47.8" height="5.9"/>`,
                h0.poly('u9'),
                h.arrow(h.off(was, 0.6, 1.9), h.off(now, -0.4, -1.5), 'line'),
                h.text(h.off(was, 0, -2.0), 'Lancers’ place in the pool', 'small'), h.badge(h.off(was, -2.7, -0.4), 1), h.text(h.off(was, -2.7, 0.75), 'Pick', 'call'),
                h.badge({ x: 22.9, y: 23.0 }, 2), h.text({ x: 23.6, y: 23.25 }, 'Place the tile', 'call', 'start'), h.text({ x: 23.6, y: 24.0 }, 'overlapping it', 'small', 'start'),
                h.badge(h.off(now, -2.2, -0.5), 3), h.text(h.off(now, -2.9, -0.25), 'Deploy it in your zone', 'call', 'end'),
                h.text(h.off(now, -2.9, 0.55), 'any facing, touching no unit', 'small', 'end')
            ].join('');
        }
    },
    'march': {
        units: [
            { id: 'a', name: 'Infantry', owner: 'p1', cx: 14, cy: 26 },
            { id: 'x', name: 'Crossbows', owner: 'p2', cx: 40, cy: 4, angle: 180 }
        ],
        firstPick: 'p2',
        actions: [{ type: 'bid', player: 'p1', value: 1 }, { type: 'bid', player: 'p2', value: 1 },
            { type: 'activate', unitId: 'a' }, { type: 'move', inches: 2.5 }, { type: 'pivot', degrees: 60 }, { type: 'move', inches: 3.5 }],
        crop: [6, 15, 26, 29.5],
        annot: (g, h, h0) => {
            const s = h0.c('a'), f0 = h0.fwd('a');
            const p1 = h.off(s, f0.x * 2.5, f0.y * 2.5), e = h.c('a');
            return [
                h0.poly('a'),
                `<polyline class="line" points="${s.x},${s.y} ${p1.x},${p1.y} ${e.x},${e.y}" marker-end="url(#rb-ah)"/>`,
                h.badge(h.off(s, -2.6, 0), 1), h.text(h.off(s, -2.6, 1.1), 'Start', '', 'middle'),
                h.text(h.off(h.lerp(s, p1, 0.5), 0.4, 0.2), '2½″', 'call', 'start'),
                h.badge(h.off(p1, -0.9, -0.6), 2), h.text(h.off(p1, -1.6, -0.35), 'Pivot 60°', 'call', 'end'),
                h.text(h.off(h.lerp(p1, e, 0.5), -0.6, -0.6), '3½″ more', 'call', 'end'),
                h.badge(h.off(e, 2.4, -0.6), 3), h.text(h.off(e, 3.1, -0.35), 'Total 6″ = Pace', 'call', 'start'),
                h.text(h.off(e, 3.1, 0.45), '1 pivot used of 2 (Mobility)', 'small', 'start')
            ].join('');
        }
    }
};
'scenes ready: ' + Object.keys(window.SCENES).join(', ');
