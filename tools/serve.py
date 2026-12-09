"""Local server for Seize the Day.

    python tools/serve.py [port=8173] [--open]

Serves the project folder. Every response says Cache-Control: no-cache, so the
browser checks each file for a newer copy before using its cached one (unchanged
files come back as a quick 304). Without it, a browser can keep running an old
copy of one script alongside new copies of the others, and the game fails to start.

Game logs: the game POSTs each local game's record (game-record.js) to
/api/logs/<name> after every move, and this server writes it to logs/<name>.json
in the project, so a game can be found by its name (tools/replay.js <name>).
A name already used by a different game is refused (409). ?replaces=<old> renames:
logs/<old>.json is removed if it holds the same game.
"""
import json
import os
import re
import sys
from urllib.parse import urlparse, parse_qs
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGS = os.path.join(ROOT, 'logs')
NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$')
MAX_LOG = 20 * 1024 * 1024


def log_id(path):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f).get('id')
    except (OSError, ValueError, AttributeError):
        return None


class NoCacheHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def reply(self, code, message):
        body = json.dumps(message).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        url = urlparse(self.path)
        if not url.path.startswith('/api/logs/'):
            return self.reply(404, {'error': 'not found'})
        name = url.path[len('/api/logs/'):]
        if not NAME.match(name):
            return self.reply(400, {'error': 'Use letters, digits, - and _ (up to 64).'})
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > MAX_LOG:
            return self.reply(413, {'error': 'log missing or too large'})
        try:
            log = json.loads(self.rfile.read(length).decode('utf-8'))
            assert log.get('format') == 'seize-the-day-log' and log.get('id')
        except (ValueError, AssertionError, AttributeError):
            return self.reply(400, {'error': 'not a game log'})
        os.makedirs(LOGS, exist_ok=True)
        path = os.path.join(LOGS, name + '.json')
        if os.path.exists(path) and log_id(path) != log['id']:
            return self.reply(409, {'error': f'"{name}" is already the name of another game.'})
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(log, f, indent=1)
        os.replace(tmp, path)
        old = (parse_qs(url.query).get('replaces') or [''])[0]
        if old and old != name and NAME.match(old):
            old_path = os.path.join(LOGS, old + '.json')
            if log_id(old_path) == log['id']:
                os.remove(old_path)
        return self.reply(200, {'saved': f'logs/{name}.json'})

    def log_message(self, format, *args):
        if not self.path.startswith('/api/logs/'):   # a save after every move would flood the window
            super().log_message(format, *args)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    port = int(args[0]) if args else 8173
    server = ThreadingHTTPServer(('127.0.0.1', port), NoCacheHandler)
    url = f'http://127.0.0.1:{port}/game.html'
    print('Seize the Day is running at ' + url, flush=True)
    print('Press Ctrl+C or close this window to stop.', flush=True)
    if '--open' in sys.argv:
        webbrowser.open(url)
    server.serve_forever()


if __name__ == '__main__':
    main()
