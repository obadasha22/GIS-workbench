from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import urllib.parse
import urllib.request


WORK_DIR = Path(__file__).resolve().parent
BUILD_DIR = WORK_DIR / "gis-build"
CACHE_DIR = WORK_DIR / "esri-tile-cache"
CACHE_DIR.mkdir(exist_ok=True)

ESRI_RE = re.compile(r"^/esri-satellite/(\d+)/(\d+)/(\d+)\.jpg$")
ESRI_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"


class PreviewHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        if len(args) > 1 and str(args[1]).startswith(("2", "3")):
            return
        super().log_message(format, *args)

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        # Allow ?basemap=vector via Referer to toggle back to original vector-only style
        if parsed.path == "/basemap/style.json":
            ref = self.headers.get("Referer", "")
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(ref).query)
            style_name = "style.vector.json" if q.get("basemap") == ["vector"] else "style.esri.json"
            style_file = BUILD_DIR / "basemap" / style_name
            if style_file.exists():
                data = style_file.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)
                return

        m = ESRI_RE.match(parsed.path)
        if m:
            z, x, y = m.groups()
            cache_file = CACHE_DIR / f"{z}_{x}_{y}.jpg"
            try:
                if cache_file.exists():
                    data = cache_file.read_bytes()
                else:
                    url = ESRI_URL.format(z=z, x=x, y=y)
                    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=15) as resp:
                        data = resp.read()
                    tmp = cache_file.with_suffix(".tmp")
                    tmp.write_bytes(data)
                    tmp.replace(cache_file)
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
                self.wfile.write(data)
            except Exception as exc:
                msg = f"ESRI tile error: {exc}".encode("utf-8")
                self.send_response(502)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(msg)))
                self.end_headers()
                self.wfile.write(msg)
            return

        super().do_GET()


class PreviewServer(ThreadingHTTPServer):
    request_queue_size = 128


if __name__ == "__main__":
    handler = partial(PreviewHandler, directory=str(BUILD_DIR))
    with PreviewServer(("127.0.0.1", 5178), handler) as server:
        print("Local GIS (with ESRI World Imagery proxy) at http://127.0.0.1:5178/", flush=True)
        server.serve_forever()
