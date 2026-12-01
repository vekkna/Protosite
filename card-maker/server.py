"""Local card maker. PDF export uses ReportLab from Python or the bundled runtime."""
import csv
import io
import json
import subprocess
import sys
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen
from urllib.parse import urlparse
import time
import webbrowser

ROOT = Path(__file__).resolve().parent.parent
SOURCE = 'https://docs.google.com/spreadsheets/d/1XlRzGDrVwYKt4OKU8nJiq9qfgmbh5XpgT0B-4q7tLQk/export?format=csv&gid=0'

def reportlab_python():
    """A Python that can import ReportLab: this server's own, else the bundled runtime; None if neither can.
    Checked in a fresh process on every export, so a ReportLab installed while the server runs is found
    without a restart (including a per-user install whose folder didn't exist when the server started)."""
    bundled = Path.home() / '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
    for candidate in (Path(sys.executable), bundled):
        if candidate.exists() and subprocess.run([str(candidate), '-c', 'import reportlab'],
                                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return candidate
    return None

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        # Always revalidate so the browser never runs a stale studio.js against a changed sheet.
        if 'Cache-Control' not in ''.join(map(str, getattr(self, '_headers_buffer', []))):
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def do_GET(self):
        if urlparse(self.path).path != '/api/units':
            return super().do_GET()
        cached = False
        warning = ''
        try:
            with urlopen(SOURCE + '&refresh=' + str(time.time_ns()), timeout=15) as response:
                content = response.read().decode('utf-8-sig').replace('\r\n', '\n')
            rows = list(csv.DictReader(io.StringIO(content)))
            if not rows or not {'Unit', 'Speed', 'Drill', 'Melee', 'Ranged', 'Def', 'Footprint'}.issubset(rows[0]):
                raise ValueError('The sheet did not return the expected unit columns.')
            (ROOT / 'unit-cards-source.csv').write_text(content, encoding='utf-8')
        except Exception as exc:
            cached = True
            warning = 'Live sheet unavailable; using the downloaded snapshot. ' + str(exc)
            with (ROOT / 'unit-cards-source.csv').open(encoding='utf-8-sig', newline='') as source:
                rows = list(csv.DictReader(source))
        data = json.dumps({'units': [{k: (v or '').strip() for k, v in row.items() if k} for row in rows if row.get('Unit', '').strip()], 'cached': cached, 'warning': warning}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if urlparse(self.path).path != '/api/export-pdf':
            self.send_error(404)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if length <= 0:
                raise ValueError('No cards were supplied for the PDF.')
            payload = self.rfile.read(length)
            interpreter = reportlab_python()
            if interpreter is None:
                raise ValueError('PDF export needs ReportLab in the Python that runs the card maker. Install it with: '
                                 f'"{sys.executable}" -m pip install reportlab')
            result = subprocess.run([str(interpreter), str(ROOT / 'card-maker' / 'pdf_export.py')], input=payload, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180)
            if result.returncode or not result.stdout.startswith(b'%PDF-'):
                print(result.stderr.decode('utf-8', errors='replace'), file=sys.stderr)
                raise ValueError('The PDF could not be created. Check that every card image loaded correctly.')
            self.send_response(200)
            self.send_header('Content-Type', 'application/pdf')
            self.send_header('Content-Disposition', 'attachment; filename="unit-cards-3x3-actual-size.pdf"')
            self.send_header('Content-Length', str(len(result.stdout)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(result.stdout)
        except (ValueError, OSError, subprocess.TimeoutExpired) as exc:
            data = json.dumps({'error': str(exc)}).encode()
            self.send_response(400)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(data)

if __name__ == '__main__':
    import sys
    import os
    port = int(os.environ.get('CARD_MAKER_PORT', '8765'))
    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    print(f'Card maker: http://127.0.0.1:{port}/card-maker/', flush=True)
    if '--no-browser' not in sys.argv:
        webbrowser.open(f'http://127.0.0.1:{port}/card-maker/')
    server.serve_forever()
