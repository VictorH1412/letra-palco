"""Servidor local para os testes: serve o site com os mesmos headers de segurança do Netlify/Vercel.

Uso: python3 tests/e2e/serve.py [porta]
"""
import http.server
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CSP = re.search(r'Content-Security-Policy = "([^"]+)"', (ROOT / "netlify.toml").read_text()).group(1)


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".webmanifest": "application/manifest+json",
        ".woff2": "font/woff2",
        ".svg": "image/svg+xml",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
