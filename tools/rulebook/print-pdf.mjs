// Print rulebook/index.html to a PDF through a headless Edge on :9333 (see README.md).
//   node print-pdf.mjs <page url> <out.pdf>
import fs from 'node:fs';
const [url = 'http://127.0.0.1:8174/rulebook/index.html', out = 'Seize-the-Day-Rulebook.pdf'] = process.argv.slice(2);
const targets = await (await fetch('http://127.0.0.1:9333/json')).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async code => (await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true })).result.result.value;

await send('Page.enable');
await send('Emulation.setEmulatedMedia', { media: 'print', features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, 2500));
// Lazy images only load when scrolled to: load them all, and wait for them and the web fonts.
const ready = await evaluate(`(async () => {
    document.documentElement.dataset.theme = 'light';
    const imgs = [...document.images];
    imgs.forEach(i => { i.loading = 'eager'; });
    await Promise.all(imgs.map(i => i.complete && i.naturalWidth ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    await document.fonts.ready;
    return imgs.filter(i => !i.naturalWidth).map(i => i.src);
})()`);
if (ready.length) console.warn('Images that failed to load:', ready);
const footer = `<div style="width:100%;font:8px 'Segoe UI',sans-serif;color:#6b7775;padding:0 12mm;display:flex;justify-content:space-between">
  <span>Seize the Day · Illustrated rulebook</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
const r = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, scale: 0.75,
    displayHeaderFooter: false, headerTemplate: '<span></span>', footerTemplate: footer });
if (!r.result) throw new Error(JSON.stringify(r.error));
fs.writeFileSync(out, Buffer.from(r.result.data, 'base64'));
await send('Emulation.setEmulatedMedia', { media: '' });
console.log('wrote', out);
ws.close();
