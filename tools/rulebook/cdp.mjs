// Tiny CDP driver for a headless Edge on :9333.
//   node cdp.mjs goto <url>
//   node cdp.mjs eval <file.js | -e code>
//   node cdp.mjs shot <out.png> <cssSelector> [pad]
import fs from 'node:fs';
const [cmd, a1, a2, a3] = process.argv.slice(2);
const targets = await (await fetch('http://127.0.0.1:9333/json')).json();
let page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
async function evaluate(code) {
    const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, timeout: 60000 });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    if (r.error) throw new Error(JSON.stringify(r.error));
    return r.result.result.value;
}
try {
    if (cmd === 'goto') {
        await send('Page.enable');
        await send('Emulation.setDeviceMetricsOverride', { width: 1700, height: 1300, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url: a1 });
        await new Promise(r => setTimeout(r, Number(a2 || 4000)));
        console.log('ok');
    } else if (cmd === 'eval') {
        const code = a1 === '-e' ? a2 : fs.readFileSync(a1, 'utf8');
        const v = await evaluate(code);
        console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 1));
    } else if (cmd === 'shot') {
        const pad = Number(a3 || 0);
        const rect = a2 === '@crop' ? await evaluate('window.__crop') : await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(a2)}).getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; })()`);
        const scale = Number(process.env.SCALE || 2);
        const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, clip: { x: rect.x - pad, y: rect.y - pad, width: rect.w + 2 * pad, height: rect.h + 2 * pad, scale } });
        fs.writeFileSync(a1, Buffer.from(r.result.data, 'base64'));
        console.log('wrote', a1, JSON.stringify(rect));
    }
} catch (e) { console.error('ERR', e.message); process.exitCode = 1; }
ws.close();
