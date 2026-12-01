{
// Flank cancelled: Infantry A is fighting Halberds D to its front; Cavalry B has its front on A's left flank;
// Spears C have charged B's flank, so B touches another of A's side and A is no longer shaken.
// Contacts are corner-to-edge at odd angles, so nothing sits flush or on a grid. No text: the arrow shows C's charge.
const rad = d => d * Math.PI / 180;
const fwd = a => ({ x: Math.sin(rad(a)), y: -Math.cos(rad(a)) }), right = a => ({ x: Math.cos(rad(a)), y: Math.sin(rad(a)) });
const add = (p, v, k) => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const L = { w: 69.29133858267717 / 20, h: 49.60629921259843 / 20 };   // Infantry, Spears, Halberds: 3.46" front x 2.48" deep
const P = { w: L.h, h: L.w };                                          // Cavalry: 2.48" front x 3.46" deep
// Corners of a unit (size s, angle a) relative to its centre.
const corners = (s, a) => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, j]) => add(add({ x: 0, y: 0 }, right(a), i * s.w / 2), fwd(a), j * s.h / 2));
// Centre for a unit whose corner nearest the target just touches the point p on the target's edge with outward normal n.
const touchAt = (s, a, p, n) => { const k = corners(s, a).sort((u, v) => dot(u, n) - dot(v, n))[0]; return { x: p.x - k.x, y: p.y - k.y }; };

const aA = 15, A0 = { x: 22, y: 20.5 }, fA = fwd(aA), rA = right(aA);
// D faces A, turned 20° off square; one front corner meets A's front edge, a little right of centre.
const aD = aA + 180 + 20, D = touchAt(L, aD, add(add(A0, fA, L.h / 2), rA, 0.6), fA);
// B faces A's left flank, turned 16° the other way; one front corner meets that flank, just behind its centre.
const aB = aA + 90 - 16, B = touchAt(P, aB, add(add(A0, rA, -L.w / 2), fA, -0.35), { x: -rA.x, y: -rA.y });
// C has charged B's flank on A's rear side (outward normal = B's right), turned 22°; its corner meets that flank near the middle.
const nB = right(aB), aC = aB - 90 + 22;
const C = touchAt(L, aC, add(add(B, nB, P.w / 2), fwd(aB), -1.35), nB);
const C0 = add(C, fwd(aC), -4.2);   // where C started its charge

Object.assign(window.SCENES, {
    'flank-cancel': {
        firstPick: 'p2',
        units: [
            { id: 'A', name: 'Infantry', owner: 'p1', cx: A0.x, cy: A0.y, angle: aA },
            { id: 'D', name: 'Halberds', owner: 'p2', cx: D.x, cy: D.y, angle: aD },
            { id: 'B', name: 'Cavalry', owner: 'p2', cx: B.x, cy: B.y, angle: aB },
            { id: 'C', name: 'Spears', owner: 'p1', cx: C.x, cy: C.y, angle: aC }
        ],
        actions: [{ type: 'bid', player: 'p1', value: 2 }, { type: 'bid', player: 'p2', value: 2 }],
        crop: [13.5, 15, 25.6, 28.6],
        annot: (g, h) => {
            window.__flankCancel = { shaken: h.opts('A').shaken };
            // The board flips a card's name when it faces down the screen; here every name reads towards its unit's front.
            document.querySelectorAll('#game-table .unit').forEach(el => el.classList.remove('reverse-label'));
            const [e1, e2] = h.edge('A', 3), fC = fwd(aC), rC = right(aC);
            const ghost = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => add(add(C0, rC, a * L.w / 2), fC, b * L.h / 2));
            return [`<polygon class="ghost" points="${ghost.map(p => p.x + ',' + p.y).join(' ')}"/>`,
                h.arrow(add(C0, fC, L.h / 2 + 0.3), add(C, fC, -L.h / 2 - 0.3), 'line'),
                h.seg(e1, e2, 'line', 'style="stroke:#7dff9a;stroke-width:0.22"')].join('');
        }
    }
});
}
