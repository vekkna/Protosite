// Injected into the game page: stage a position on the real board and draw rulebook annotations over it.
(() => {
    const PX = 20, E = SeizeEngine;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const NS = 'http://www.w3.org/2000/svg';
    // Geometry helpers in board inches for annotation markup.
    const H = g => {
        const U = id => g.units.find(u => u.id === id);
        const ptsOf = u => E.geometry.rect(u).map(p => ({ x: p.x / PX, y: p.y / PX }));
        const h = {
            u: U, opts: id => E.unitOptions(g, id),
            corners: id => ptsOf(U(id)),
            poly: (id, cls = 'ghost') => `<polygon class="${cls}" points="${ptsOf(U(id)).map(p => p.x + ',' + p.y).join(' ')}"/>`,
            c: id => { const u = U(id); return { x: (u.x + u.w / 2) / PX, y: (u.y + u.h / 2) / PX }; },
            edge: (id, i) => { const p = ptsOf(U(id)); return [p[i], p[(i + 1) % 4]]; },
            mid: (id, i = 0) => { const [a, b] = h.edge(id, i); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; },
            fwd: id => E.geometry.forwardOf(U(id)),
            seg: (a, b, cls = 'line', extra = '') => `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" ${extra}/>`,
            arrow: (a, b, cls = 'line', m = 'rb-ah') => `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" marker-end="url(#${m})"/>`,
            text: (p, t, cls = '', anchor = 'middle', dy = 0) => `<text class="${cls}" x="${p.x}" y="${p.y + dy}" text-anchor="${anchor}">${t}</text>`,
            badge: (p, n) => `<circle class="badge" cx="${p.x}" cy="${p.y}" r="${0.45*(window.__k||1)}"/><text class="num" x="${p.x}" y="${p.y + 0.02}">${n}</text>`,
            dot: (p, r = 0.18 * (window.__k || 1), fill = '#ffd23f') => `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${fill}" stroke="#111" stroke-width="0.05"/>`,
            dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
            lerp: (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
            off: (p, dx, dy) => ({ x: p.x + dx, y: p.y + dy })
        };
        return h;
    };
    window.SceneH = H;
    window.Scene = {
        async load(spec) {
            if (!window.__sceneHosted) {
                GuidedPlay.setRules('v5');
                hostGameFromLanding('shared');
                window.__sceneHosted = true;
                await sleep(1200);
            }
            document.querySelectorAll('.rb-annot').forEach(e => e.remove());
            const T = terrainDiameterPx;
            const units = spec.units.map(u => {
                const stats = { ...unitStatsDB[u.name], ...(u.stats || {}) };
                if (!unitStatsDB[u.name]) throw new Error('No unit ' + u.name);
                const size = getUnitSizePx(stats);
                return { id: u.id, name: u.name, owner: u.owner || null, x: u.cx * PX - size.width / 2, y: u.cy * PX - size.height / 2,
                    w: size.width, h: size.height, angle: u.angle ?? (u.owner === 'p2' ? 180 : 0), strain: u.strain || 0, stats };
            });
            const terrain = (spec.terrain || []).map((t, i) => ({ id: 't' + (i + 1), type: t.type, x: t.cx * PX - T / 2, y: t.cy * PX - T / 2, w: T }));
            let g = E.createGame({ units, terrain, rules: spec.rules || 'v5', width: tableWidthPx, height: tableHeightPx, tileSize: T, seed: spec.seed || 11,
                firstPick: spec.firstPick || 'p1', terrainDeck: spec.deck || [] });
            const g0 = g; window.__sceneG0 = g0;
            for (let a of spec.actions || []) {
                if (a.type === 'move' && typeof a.inches === 'string') {
                    const o = E.unitOptions(g, g.activation.unitId), lim = a.backwards ? o.backward : o.forward;
                    a = { ...a, inches: a.inches === 'max' ? lim.max : Math.min(lim.max, parseFloat(a.inches)) };
                    window.__lastLimit = lim;
                }
                g = E.apply(g, a);
            }
            if (spec.patch) spec.patch(g);
            const st = collectBoardState();
            st.pieces = [
                ...g.units.map(u => ({ type: 'unit', unitId: u.id, name: u.name, x: u.x, y: u.y, angle: u.angle, wounds: u.strain, owner: u.owner, color: '', stats: units.find(v => v.id === u.id).stats })),
                ...g.terrain.map(t => ({ type: 'terrain', pieceId: t.id, subType: t.type, x: t.x, y: t.y, w: t.w, h: t.h, angle: 0 }))
            ];
            st.guided = { version: 2, game: g, darkPlayer: spec.dark || 'p2', ai: null, aiLevel: 'normal', stage: g.phase };
            st.terrainDeck = spec.deck || [];
            restoreBoardState(JSON.stringify(st), true);
            GuidedPlay.render();
            await sleep(300);
            clearPieceSelection();
            if (spec.select) {
                const el = [...document.querySelectorAll('#game-table .unit')].find(e => e.dataset.unitId === spec.select);
                selectPiece(el);
            }
            GuidedPlay.render();
            await sleep(400);
            for (let i = 0; i < 40 && [...document.querySelectorAll('#game-table img')].some(im => !im.complete); i++) await sleep(100);
            const nUnits = document.querySelectorAll('#game-table .unit').length, nArt = document.querySelectorAll('#game-table .unit-artwork-badge').length;
            if (nArt < nUnits) throw new Error(`Only ${nArt} of ${nUnits} unit icons loaded`);
            if (spec.hideOverlay) document.querySelectorAll('#game-table svg:not(.rb-annot)').forEach(s => { if (s.closest('.unit') === null && !s.classList.contains('terrain-svg')) s.style.opacity = spec.hideOverlay === true ? 0 : spec.hideOverlay; });
            if (spec.annot) { const k = (spec.k || 1) * ((spec.crop || [0, 0, 48])[2] - (spec.crop || [0])[0]) / 22; window.__k = k; this.annotate(typeof spec.annot === 'function' ? spec.annot(g, H(g), H(g0)) : spec.annot, k); }
            // The crop, in board inches, as a page rect for the screenshot.
            const r = document.getElementById('game-table').getBoundingClientRect(), k = r.width / tableWidthPx;
            const c = spec.crop || [0, 0, 48, 36];
            window.__crop = { x: r.x + c[0] * PX * k, y: r.y + c[1] * PX * k, w: (c[2] - c[0]) * PX * k, h: (c[3] - c[1]) * PX * k };
            const errors = (window.__sceneErrors || []).slice();
            return { phase: g.phase, master: g.master, commands: g.commands, log: g.log.slice(-6), units: g.units.map(u => ({ id: u.id, x: +(u.x / PX + u.w / PX / 2).toFixed(2), y: +(u.y / PX + u.h / PX / 2).toFixed(2), a: u.angle, s: u.strain })), errors };
        },
        // Annotations: SVG markup in board inches (viewBox 0 0 48 36).
        annotate(markup, k = 1) {
            window.__k = k; const svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('class', 'rb-annot');
            svg.setAttribute('viewBox', '0 0 48 36');
            svg.setAttribute('style', 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:9999;overflow:visible');
            svg.innerHTML = `<defs>
              <marker id="rb-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ffd23f"/></marker>
              <marker id="rb-ahw" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ffffff"/></marker>
              <marker id="rb-ahr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ff5a5a"/></marker>
              <filter id="rb-sh" filterUnits="userSpaceOnUse" x="-10" y="-10" width="70" height="60"><feDropShadow dx="0" dy="0.05" stdDeviation="${0.08*k}" flood-color="#000" flood-opacity="0.85"/></filter>
            </defs>
            <style>
              .rb-annot text{font:700 ${(0.62*k).toFixed(3)}px 'Segoe UI',system-ui,sans-serif;fill:#fff;paint-order:stroke;stroke:#111;stroke-width:${(0.16*k).toFixed(3)}px;stroke-linejoin:round}
              .rb-annot .call{fill:#ffd23f}
              .rb-annot .small{font-size:${(0.5*k).toFixed(3)}px;font-weight:600}
              .rb-annot .big{font-size:${(0.85*k).toFixed(3)}px}
              .rb-annot .num{font:800 ${(0.7*k).toFixed(3)}px 'Segoe UI',sans-serif;fill:#111;stroke:none;text-anchor:middle;dominant-baseline:central}
              .rb-annot .badge{fill:#ffd23f;stroke:#111;stroke-width:${(0.06*k).toFixed(3)}}
              .rb-annot .line{stroke:#ffd23f;stroke-width:${(0.14*k).toFixed(3)};fill:none;filter:url(#rb-sh)}
              .rb-annot .wline{stroke:#fff;stroke-width:${(0.12*k).toFixed(3)};fill:none;filter:url(#rb-sh)}
              .rb-annot .rline{stroke:#ff5a5a;stroke-width:${(0.14*k).toFixed(3)};fill:none;filter:url(#rb-sh)}
              .rb-annot .dash{stroke-dasharray:${(0.35*k).toFixed(3)} ${(0.25*k).toFixed(3)}}
              .rb-annot .ghost{fill:rgba(255,255,255,0.10);stroke:#fff;stroke-width:${(0.1*k).toFixed(3)};stroke-dasharray:${(0.3*k).toFixed(3)} ${(0.2*k).toFixed(3)}}
              .rb-annot .zone{fill:rgba(255,210,63,0.12);stroke:#ffd23f;stroke-width:${(0.1*k).toFixed(3)};stroke-dasharray:${(0.4*k).toFixed(3)} ${(0.25*k).toFixed(3)}}
            </style>` + markup;
            document.getElementById('game-table').appendChild(svg);
        },
        // Helpers for building annotation markup from unit poses.
        rect(id) {
            const u = GuidedPlay.state().units.find(v => v.id === id);
            return E.geometry && E.geometry.rect ? E.geometry.rect(u) : null;
        }
    };
    window.addEventListener('error', e => (window.__sceneErrors ||= []).push(e.message));
    return 'scene-lib ready';
})();
