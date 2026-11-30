#!/usr/bin/env python3
"""
dev-cors-server.py – Fast HTTP/1.1 dual-stack (IPv4 + IPv6) static CORS server
for AidMesh's three independent origins (ports 8001-8003).

Optimizations for sub-20ms local request latency on Windows/macOS/Linux:
  - Dual-stack listeners (127.0.0.1 + ::1) eliminate ~2000ms IPv6 fallback stalls.
  - HTTP/1.1 persistent keep-alive connections reuse TCP sockets cleanly.
  - address_string() skips blocking reverse-DNS getfqdn() calls.
  - Explicit UTF-8 ES Module MIME types (.mjs / .js -> application/javascript).

Usage: python scripts/dev-cors-server.py
"""

import http.server
import os
import socket
import sys
import threading

ORIGINS = [
    {"dir": "origin-a-concierge", "port": int(os.environ.get("AIDMESH_PORT_A", 8001))},
    {"dir": "origin-b-clinic-peer", "port": int(os.environ.get("AIDMESH_PORT_B", 8002))},
    {"dir": "origin-c-shelter-peer", "port": int(os.environ.get("AIDMESH_PORT_C", 8003))},
]

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class FastCORSHandler(http.server.SimpleHTTPRequestHandler):
    """HTTP/1.1 CORS handler with zero reverse-DNS overhead and strict MIME types."""

    protocol_version = "HTTP/1.1"

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "application/javascript; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".svg": "image/svg+xml; charset=utf-8",
    }

    def address_string(self):
        return self.client_address[0]

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Cache-Control", "public, max-age=5")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def handle(self):
        try:
            super().handle()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass

    def log_message(self, format, *args):
        sys.stderr.write(
            f"[:{self.server.server_address[1]}] {format % args}\n"
        )


class IPv4Server(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET
    daemon_threads = True
    allow_reuse_address = True


class IPv6Server(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6
    daemon_threads = True
    allow_reuse_address = True


def _run_server(server_cls, host, port, directory, label):
    handler = lambda *a, **kw: FastCORSHandler(*a, directory=directory, **kw)
    try:
        server = server_cls((host, port), handler)
    except OSError as err:
        sys.stderr.write(f"Note: could not bind {label} on {host}:{port}: {err}\n")
        return
    print(f"  ✓ {label:<24} ->  http://localhost:{port}/ ({host})")
    server.serve_forever()


def main():
    print("Starting AidMesh fast dual-stack HTTP/1.1 CORS dev servers...")
    threads = []
    for origin in ORIGINS:
        directory = os.path.join(PROJECT_ROOT, origin["dir"])
        port = origin["port"]
        for cls, host in ((IPv4Server, "127.0.0.1"), (IPv6Server, "::1")):
            t = threading.Thread(
                target=_run_server,
                args=(cls, host, port, directory, origin["dir"]),
                daemon=True,
            )
            t.start()
            threads.append(t)

    print("\nAll origins running. Press Ctrl+C to stop.\n")
    try:
        for t in threads:
            t.join()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
