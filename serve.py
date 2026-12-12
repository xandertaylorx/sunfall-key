# Tiny static server for local play/testing that tells the browser not to cache,
# so edits to the game's modules always show up on reload.
import http.server, socketserver, sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(('', port), NoCache) as httpd:
    print(f'Sunfall Key on http://localhost:{port}')
    httpd.serve_forever()
