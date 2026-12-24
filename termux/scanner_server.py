#!/usr/bin/env python3
"""
Ydrafire — servidor do Buscador Inteligente (Termux).
Só biblioteca padrão do Python: não precisa pip install de nada.

Uso:  python scanner_server.py            (porta 8765)
      PORT=9000 python scanner_server.py

Rotas:
  GET  /health   -> {"ok": true, ...}          (ping do app)
  POST /search   -> {"action":"collect", ...}  (varredura)
                    {"action":"expand", ...}   (intenção local)
Resiliência: servidor multithread, keep-alive, retry com backoff nas
fontes, cache curto, timeout por fonte e fallback entre buscadores.
"""
import json, os, re, time, html, threading
import urllib.request, urllib.parse, urllib.error
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from concurrent.futures import ThreadPoolExecutor, as_completed

PORT = int(os.getenv("PORT", "8765"))
HOST = os.getenv("HOST", "0.0.0.0")
UA = {"User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/120 Mobile Safari/537.36"}
_cache, _cache_lock = {}, threading.Lock()
CACHE_TTL = 300

def fetch(url, data=None, timeout=10, retries=2):
    """GET/POST com retry e backoff — ping ruim não derruba a varredura."""
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, data=data, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:  # rede instável: espera e tenta de novo
            last = e
            time.sleep(0.6 * (2 ** attempt))
    raise last

def clean(text):
    return html.unescape(re.sub(r"<[^>]+>", "", text or "")).strip()

def source_of(url):
    return urllib.parse.urlparse(url).netloc.replace("www.", "")

def search_duckduckgo(query, limit):
    body = urllib.parse.urlencode({"q": query, "kl": "br-pt"}).encode()
    page = fetch("https://html.duckduckgo.com/html/", data=body, timeout=6, retries=1)
    links = re.findall(r'class="result__a"[^>]*href="([^"]+)"[^>]*>([^<]+)</a>', page)
    snippets = re.findall(r'class="result__snippet"[^>]*>(.*?)</a>', page, re.S)
    items = []
    for i, (raw_url, title) in enumerate(links[:limit]):
        url = html.unescape(raw_url)
        if "uddg=" in url:  # link de redirecionamento do DDG
            url = urllib.parse.unquote(url.split("uddg=", 1)[1].split("&")[0])
        if url.startswith("http"):
            items.append({"title": clean(title), "url": url, "source": source_of(url),
                          "snippet": clean(snippets[i]) if i < len(snippets) else ""})
    return items

def search_bing(query, limit):
    q = urllib.parse.quote_plus(query)
    page = fetch(f"https://www.bing.com/search?format=rss&q={q}&setlang=pt-BR&cc=BR&mkt=pt-BR",
                 timeout=6, retries=1)
    items = []
    for item in ET.fromstring(page).iter("item"):
        url = (item.findtext("link") or "").strip()
        if url.startswith("http"):
            items.append({"title": clean(item.findtext("title")), "url": url,
                          "source": source_of(url),
                          "snippet": clean(item.findtext("description")),
                          "publishedAt": (item.findtext("pubDate") or "")[:25]})
        if len(items) >= limit:
            break
    return items

SOURCES = [search_duckduckgo, search_bing]  # plugue novas fontes aqui (ex.: robin)

def collect(keywords, filters, limit):
    query = " ".join(keywords)
    scope = (filters.get("scope") or "").strip()
    if scope:
        query += f" site:{scope.lstrip('.')}" if "." in scope else f" {scope}"
    type_map = {"PDF": "filetype:pdf", "Vídeo": "video", "Repositório": "github"}
    if filters.get("type") in type_map:
        query += " " + type_map[filters["type"]]

    cache_key = (query.lower(), limit)
    with _cache_lock:
        hit = _cache.get(cache_key)
        if hit and time.time() - hit[0] < CACHE_TTL:
            return hit[1]

    # Fontes em paralelo: se uma cair (ping/timeout), a outra cobre.
    found, errors = [], []
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        futures = {pool.submit(src, query, limit): src.__name__ for src in SOURCES}
        try:
            for fut in as_completed(futures, timeout=10):
                try:
                    found.extend(fut.result())
                except Exception as e:
                    errors.append(f"{futures[fut]}: {type(e).__name__}")
                if len(found) >= limit:
                    break  # já tem o bastante: não espera a fonte lenta
        except TimeoutError:
            errors.append("fonte lenta ignorada (deadline)")

    seen, unique = set(), []
    for item in found:
        key = re.sub(r"^www\.", "", source_of(item["url"])) + \
            urllib.parse.urlparse(item["url"]).path.rstrip("/")
        if key not in seen:
            seen.add(key); unique.append(item)
    result = unique[:limit]
    with _cache_lock:
        _cache[cache_key] = (time.time(), result)
    if not result and errors:
        raise RuntimeError("Fontes indisponíveis no momento (" + "; ".join(errors) + ")")
    return result

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keep-alive: menos reconexão, menos queda

    def log_message(self, fmt, *args):
        print(f"[{time.strftime('%H:%M:%S')}] {fmt % args}")

    def _send(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        if self.path.rstrip("/") in ("/health", ""):
            self._send(200, {"ok": True, "app": "ydrafire-scanner",
                             "version": "1.0", "time": int(time.time())})
        else:
            self._send(404, {"ok": False, "error": "rota não encontrada"})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
            data = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            return self._send(400, {"ok": False, "error": "JSON inválido"})
        action = data.get("action")
        try:
            if action == "collect":
                items = collect(data.get("keywords") or [data.get("query", "")],
                                data.get("filters") or {},
                                min(200, max(10, int(data.get("limit") or 50))))
                self._send(200, {"ok": True, "items": items})
            elif action == "expand":
                words = [w for w in re.split(r"\W+", (data.get("query") or "").lower())
                         if len(w) > 2]
                self._send(200, {"ok": True, "keywords": list(dict.fromkeys(words)),
                                 "exclusions": [], "weights": {}})
            else:
                self._send(400, {"ok": False, "error": f"ação desconhecida: {action}"})
        except Exception as e:
            self._send(502, {"ok": False, "error": str(e)})

if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"🔍 Ydrafire Scanner rodando em http://127.0.0.1:{PORT}")
    print("   No app, o endpoint do Buscador é esse endereço. Ctrl+C para parar.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrado.")
