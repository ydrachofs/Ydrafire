#!/usr/bin/env python3
"""
Ydrafire — Backend principal (Flask + SQLite)
Roda no Termux do administrador:  python app.py   (porta 5000)

Variáveis de ambiente importantes:
  ADMIN_USERNAME  (padrão: admin)
  ADMIN_PASSWORD  (OBRIGATÓRIO trocar em produção; padrão: ydrafire123)
  PORT            (padrão: 5000)
"""
import hashlib
import os
import secrets
import sqlite3
import time
import uuid
from functools import wraps
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, g, jsonify, redirect, request, send_from_directory
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("DATABASE_PATH", BASE_DIR / "database.db"))
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin").strip()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "ydrafire123").strip().strip("'\"")  # <-- TROQUE!
MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "200"))
ONLINE_WINDOW = 120  # segundos para considerar "online"
SESSION_TTL = 7 * 24 * 3600          # token do usuário vale 7 dias
LOGIN_MAX_TENTATIVAS = 8             # anti força-bruta
LOGIN_JANELA = 300                   # janela de 5 minutos
_login_falhas = {}                   # ip -> [timestamps das falhas]
CATEGORIES = {"APK", "Arquivo", "Link", "Script"}
STATUSES = {"pending", "approved", "blocked"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024
CORS(app)  # libera WebView/APK de qualquer origem


# ---------------------------------------------------------------- banco
def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            device_id TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            created_at INTEGER NOT NULL,
            last_seen INTEGER
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            description TEXT DEFAULT '',
            version TEXT DEFAULT '1.0',
            url TEXT,
            filename TEXT,
            downloads INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor TEXT NOT NULL,
            action TEXT NOT NULL,
            detail TEXT DEFAULT '',
            ip TEXT DEFAULT '',
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS nodes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            address TEXT NOT NULL,
            shared_type TEXT DEFAULT 'API auxiliar',
            created_at INTEGER NOT NULL,
            last_ping INTEGER
        );
        """
    )
    conn.commit()
    conn.close()


init_db()


# ---------------------------------------------------------------- helpers
def now():
    return int(time.time())


def err(message, code=400):
    return jsonify({"ok": False, "error": message}), code


def body():
    return request.get_json(silent=True) or {}


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def make_session(user_id):
    token = secrets.token_urlsafe(32)
    db().execute(
        "INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)",
        (token_hash(token), user_id, now()),
    )
    db().commit()
    return token


def current_user():
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return None
    row = db().execute(
        """SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.created_at >= ?""",
        (token_hash(auth[7:].strip()), now() - SESSION_TTL),
    ).fetchone()
    return row


def is_admin_request():
    auth = request.headers.get("Authorization", "")
    return auth.startswith("Bearer ") and secrets.compare_digest(
        auth[7:].strip(), admin_token()
    )


def admin_token():
    # Token do admin derivado da senha mestra (muda se a senha mudar).
    return hashlib.sha256(
        f"ydrafire-admin:{ADMIN_USERNAME}:{ADMIN_PASSWORD}".encode()
    ).hexdigest()


def require_user(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = current_user()
        if user is None:
            return err("Sessão inválida. Faça login novamente.", 401)
        if user["status"] != "approved":
            return err("Sua conta ainda não foi aprovada.", 403)
        g.user = user
        return fn(*args, **kwargs)

    return wrapper


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not is_admin_request():
            return err("Acesso de administrador necessário.", 401)
        return fn(*args, **kwargs)

    return wrapper


def user_public(row):
    return {
        "id": row["id"],
        "username": row["username"],
        "device_id": row["device_id"],
        "status": row["status"],
        "created_at": row["created_at"],
        "last_seen": row["last_seen"],
        "online": bool(row["last_seen"] and now() - row["last_seen"] <= ONLINE_WINDOW),
    }


def item_public(row):
    return {
        "id": row["id"],
        "title": row["title"],
        "category": row["category"],
        "description": row["description"],
        "version": row["version"],
        "has_file": bool(row["filename"]),
        "downloads": row["downloads"],
        "created_at": row["created_at"],
    }


def node_public(row):
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "username": row["username"] if "username" in row.keys() else None,
        "name": row["name"],
        "description": row["description"],
        "address": row["address"],
        "shared_type": row["shared_type"],
        "created_at": row["created_at"],
        "last_ping": row["last_ping"],
        "online": bool(row["last_ping"] and now() - row["last_ping"] <= ONLINE_WINDOW),
    }


def valid_url(url):
    try:
        p = urlparse(url)
        return p.scheme in ("http", "https") and bool(p.netloc)
    except Exception:
        return False


def audit(actor, action, detail=""):
    try:
        db().execute(
            "INSERT INTO audit_log (actor, action, detail, ip, created_at) VALUES (?,?,?,?,?)",
            (actor, action, str(detail)[:300], request.remote_addr or "", now()))
        db().commit()
    except Exception:
        pass  # auditoria nunca derruba a requisição


def login_bloqueado():
    """Anti força-bruta: muitas falhas seguidas = espera um pouco."""
    ip = request.remote_addr or "?"
    falhas = [t for t in _login_falhas.get(ip, []) if now() - t < LOGIN_JANELA]
    _login_falhas[ip] = falhas
    return len(falhas) >= LOGIN_MAX_TENTATIVAS


def registrar_falha_login():
    ip = request.remote_addr or "?"
    _login_falhas.setdefault(ip, []).append(now())


def limpar_falhas_login():
    _login_falhas.pop(request.remote_addr or "?", None)


@app.after_request
def security_headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.errorhandler(404)
def not_found(_e):
    return err("Rota não encontrada.", 404)


@app.errorhandler(405)
def method_not_allowed(_e):
    return err("Método não permitido nesta rota.", 405)


@app.errorhandler(500)
def internal_error(_e):
    return err("Erro interno do servidor. Tente de novo.", 500)


# ---------------------------------------------------------------- geral
@app.get("/")
def index():
    return jsonify({"ok": True, "app": "Ydrafire API", "version": "2.0"})


@app.get("/api/health")
def health():
    return jsonify({"ok": True, "time": now(), "version": "2.0", "admin_user": ADMIN_USERNAME, "admin_pass_len": len(ADMIN_PASSWORD)})


# ---------------------------------------------------------------- auth usuário
@app.post("/api/auth/register")
def register():
    data = body()
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    device_id = str(data.get("device_id", "")).strip()[:128]
    if len(username) < 3 or len(username) > 32:
        return err("Nome de usuário deve ter entre 3 e 32 caracteres.")
    if len(password) < 4:
        return err("Senha deve ter pelo menos 4 caracteres.")
    try:
        cur = db().execute(
            """INSERT INTO users (username, password_hash, device_id, status, created_at)
               VALUES (?, ?, ?, 'pending', ?)""",
            (username, generate_password_hash(password), device_id, now()),
        )
        db().commit()
    except sqlite3.IntegrityError:
        return err("Esse nome de usuário já existe.", 409)
    return jsonify(
        {"ok": True, "id": cur.lastrowid, "status": "pending",
         "message": "Cadastro feito! Aguarde a aprovação do administrador."}
    ), 201


@app.post("/api/auth/login")
def login():
    if login_bloqueado():
        return err("Muitas tentativas. Aguarde 5 minutos e tente de novo.", 429)
    data = body()
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    device_id = str(data.get("device_id", "")).strip()[:128]
    user = db().execute(
        "SELECT * FROM users WHERE username = ?", (username,)
    ).fetchone()
    if user is None or not check_password_hash(user["password_hash"], password.strip()):
        registrar_falha_login()
        return err("Usuário ou senha incorretos.", 401)
    limpar_falhas_login()
    if user["status"] == "pending":
        return jsonify({"ok": False, "status": "pending",
                        "error": "Sua conta está aguardando aprovação do administrador."}), 403
    if user["status"] == "blocked":
        return jsonify({"ok": False, "status": "blocked",
                        "error": "Sua conta foi bloqueada pelo administrador."}), 403
    db().execute(
        "UPDATE users SET last_seen = ?, device_id = COALESCE(NULLIF(?, ''), device_id) WHERE id = ?",
        (now(), device_id, user["id"]),
    )
    db().commit()
    return jsonify({"ok": True, "token": make_session(user["id"]),
                    "user": user_public(user)})


@app.post("/api/user/heartbeat")
@require_user
def heartbeat():
    db().execute("UPDATE users SET last_seen = ? WHERE id = ?", (now(), g.user["id"]))
    db().commit()
    return jsonify({"ok": True, "time": now(), "version": "2.0", "admin_user": ADMIN_USERNAME, "admin_pass_len": len(ADMIN_PASSWORD)})


@app.post("/api/auth/logout")
@require_user
def logout():
    auth = request.headers.get("Authorization", "")
    db().execute("DELETE FROM sessions WHERE token_hash = ?",
                 (token_hash(auth[7:].strip()),))
    db().commit()
    return jsonify({"ok": True})


@app.get("/api/user/me")
@require_user
def me():
    return jsonify({"ok": True, "user": user_public(g.user)})


# ---------------------------------------------------------------- admin auth/stats/users
@app.post("/api/admin/login")
def admin_login():
    if login_bloqueado():
        return err("Muitas tentativas. Aguarde 5 minutos e tente de novo.", 429)
    data = body()
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", "")).strip()
    if (username == ADMIN_USERNAME
            and secrets.compare_digest(password, ADMIN_PASSWORD)):
        limpar_falhas_login()
        audit("admin", "login", "login do administrador")
        return jsonify({"ok": True, "token": admin_token()})
    registrar_falha_login()
    audit("admin", "login_falhou", f"tentativa com usuario={username!r}")
    return err("Credenciais de administrador incorretas.", 401)


@app.get("/api/admin/stats")
@require_admin
def stats():
    cutoff = now() - ONLINE_WINDOW
    q = lambda sql, p=(): db().execute(sql, p).fetchone()[0]
    return jsonify({
        "ok": True,
        "total_users": q("SELECT COUNT(*) FROM users"),
        "online_users": q("SELECT COUNT(*) FROM users WHERE last_seen >= ?", (cutoff,)),
        "pending_users": q("SELECT COUNT(*) FROM users WHERE status='pending'"),
        "blocked_users": q("SELECT COUNT(*) FROM users WHERE status='blocked'"),
        "total_items": q("SELECT COUNT(*) FROM items"),
        "total_downloads": q("SELECT COALESCE(SUM(downloads),0) FROM items"),
        "total_nodes": q("SELECT COUNT(*) FROM nodes"),
        "online_nodes": q("SELECT COUNT(*) FROM nodes WHERE last_ping >= ?", (cutoff,)),
    })


@app.get("/api/admin/users")
@require_admin
def admin_users():
    rows = db().execute("SELECT * FROM users ORDER BY created_at DESC").fetchall()
    return jsonify({"ok": True, "users": [user_public(r) for r in rows]})


@app.post("/api/admin/users/<int:user_id>/status")
@require_admin
def admin_set_status(user_id):
    status = str(body().get("status", ""))
    if status not in STATUSES:
        return err("Status inválido.")
    cur = db().execute("UPDATE users SET status = ? WHERE id = ?", (status, user_id))
    if status != "approved":
        db().execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
    db().commit()
    if cur.rowcount == 0:
        return err("Usuário não encontrado.", 404)
    audit("admin", "user_status", f"user_id={user_id} status={status}")
    return jsonify({"ok": True, "id": user_id, "status": status})


@app.delete("/api/admin/users/<int:user_id>")
@require_admin
def admin_delete_user(user_id):
    cur = db().execute("DELETE FROM users WHERE id = ?", (user_id,))
    db().commit()
    if cur.rowcount == 0:
        return err("Usuário não encontrado.", 404)
    return jsonify({"ok": True, "deleted": user_id})


# ---------------------------------------------------------------- loja
def read_item_fields():
    """Lê campos de JSON ou multipart (upload)."""
    if request.files or request.form:
        data = request.form
        get = lambda k: str(data.get(k, "")).strip()
    else:
        data = body()
        get = lambda k: str(data.get(k, "")).strip()
    return {
        "title": get("title"),
        "category": get("category") or "Arquivo",
        "description": get("description"),
        "version": get("version") or "1.0",
        "url": get("url"),
    }


def save_upload(file_storage):
    original = secure_filename(file_storage.filename or "arquivo")
    if not original:
        return None
    stored = f"{uuid.uuid4().hex}_{original}"
    file_storage.save(UPLOAD_DIR / stored)
    return stored


@app.post("/api/admin/items")
@require_admin
def admin_create_item():
    f = read_item_fields()
    if not f["title"]:
        return err("Informe o título do item.")
    if f["category"] not in CATEGORIES:
        return err("Categoria inválida.")
    filename = None
    upload = request.files.get("file")
    if upload and upload.filename:
        filename = save_upload(upload)
    elif f["url"]:
        if not valid_url(f["url"]):
            return err("URL inválida (use http:// ou https://).")
    else:
        return err("Envie um arquivo ou informe uma URL.")
    cur = db().execute(
        """INSERT INTO items (title, category, description, version, url, filename, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (f["title"], f["category"], f["description"], f["version"],
         f["url"] or None, filename, now()),
    )
    db().commit()
    row = db().execute("SELECT * FROM items WHERE id = ?", (cur.lastrowid,)).fetchone()
    audit("admin", "item_criado", f"{f['category']}: {f['title']}")
    return jsonify({"ok": True, "item": item_public(row)}), 201


@app.put("/api/admin/items/<int:item_id>")
@require_admin
def admin_update_item(item_id):
    row = db().execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        return err("Item não encontrado.", 404)
    f = read_item_fields()
    title = f["title"] or row["title"]
    category = f["category"] if f["category"] in CATEGORIES else row["category"]
    filename, url = row["filename"], row["url"]
    upload = request.files.get("file")
    if upload and upload.filename:
        filename, url = save_upload(upload), None
    elif f["url"]:
        if not valid_url(f["url"]):
            return err("URL inválida.")
        url, filename = f["url"], None
    db().execute(
        """UPDATE items SET title=?, category=?, description=?, version=?, url=?, filename=?
           WHERE id=?""",
        (title, category, f["description"] or row["description"],
         f["version"] or row["version"], url, filename, item_id),
    )
    db().commit()
    row = db().execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    return jsonify({"ok": True, "item": item_public(row)})


@app.delete("/api/admin/items/<int:item_id>")
@require_admin
def admin_delete_item(item_id):
    row = db().execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        return err("Item não encontrado.", 404)
    if row["filename"]:
        try:
            (UPLOAD_DIR / Path(row["filename"]).name).unlink(missing_ok=True)
        except OSError:
            pass
    db().execute("DELETE FROM items WHERE id = ?", (item_id,))
    db().commit()
    return jsonify({"ok": True, "deleted": item_id})


@app.get("/api/admin/items")
@require_admin
def admin_items():
    rows = db().execute("SELECT * FROM items ORDER BY created_at DESC").fetchall()
    return jsonify({"ok": True, "items": [item_public(r) for r in rows]})


@app.get("/api/items")
@require_user
def list_items():
    category = request.args.get("category", "").strip()
    search = request.args.get("q", "").strip()
    sql, params = "SELECT * FROM items WHERE 1=1", []
    if category and category != "Todos":
        sql += " AND category = ?"
        params.append(category)
    if search:
        sql += " AND (title LIKE ? OR description LIKE ?)"
        params += [f"%{search}%", f"%{search}%"]
    sql += " ORDER BY created_at DESC"
    rows = db().execute(sql, params).fetchall()
    return jsonify({"ok": True, "items": [item_public(r) for r in rows]})


@app.get("/api/items/<int:item_id>/download")
def download_item(item_id):
    # Aceita token no header OU ?token= (para abrir direto no navegador/WebView).
    token = request.args.get("token", "")
    user = current_user()
    if user is None and token:
        row = db().execute(
            """SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
               WHERE s.token_hash=?""", (token_hash(token),)).fetchone()
        user = row
    if user is None or user["status"] != "approved":
        return err("Faça login com uma conta aprovada para baixar.", 401)
    row = db().execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        return err("Item não encontrado.", 404)
    db().execute("UPDATE items SET downloads = downloads + 1 WHERE id = ?", (item_id,))
    db().commit()
    if row["filename"]:
        safe = Path(row["filename"]).name  # bloqueia path traversal
        if not (UPLOAD_DIR / safe).is_file():
            return err("Arquivo não encontrado no servidor.", 404)
        return send_from_directory(UPLOAD_DIR, safe, as_attachment=True)
    if row["url"] and valid_url(row["url"]):
        return redirect(row["url"])
    return err("Item sem arquivo nem link.", 404)


# ---------------------------------------------------------------- intranet / nós
@app.post("/api/nodes/register")
@require_user
def register_node():
    data = body()
    name = str(data.get("name", "")).strip()
    address = str(data.get("address", "")).strip()
    if not name or not address:
        return err("Informe nome e endereço do nó.")
    if not valid_url(address):
        return err("Endereço inválido. Ex.: http://192.168.0.10:5001 ou https://meu-tunel...")
    cur = db().execute(
        """INSERT INTO nodes (user_id, name, description, address, shared_type, created_at, last_ping)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (g.user["id"], name, str(data.get("description", "")).strip(), address,
         str(data.get("shared_type", "API auxiliar")).strip(), now(), now()),
    )
    db().commit()
    row = db().execute(
        """SELECT n.*, u.username FROM nodes n JOIN users u ON u.id=n.user_id WHERE n.id=?""",
        (cur.lastrowid,)).fetchone()
    return jsonify({"ok": True, "node": node_public(row)}), 201


@app.post("/api/nodes/<int:node_id>/ping")
@require_user
def ping_node(node_id):
    row = db().execute("SELECT * FROM nodes WHERE id = ?", (node_id,)).fetchone()
    if row is None:
        return err("Nó não encontrado.", 404)
    if row["user_id"] != g.user["id"]:
        return err("Este nó pertence a outro usuário.", 403)
    db().execute("UPDATE nodes SET last_ping = ? WHERE id = ?", (now(), node_id))
    db().commit()
    return jsonify({"ok": True, "id": node_id, "online": True})


@app.get("/api/nodes")
@require_user
def list_nodes():
    rows = db().execute(
        """SELECT n.*, u.username FROM nodes n JOIN users u ON u.id=n.user_id
           ORDER BY (n.last_ping >= ?) DESC, n.created_at DESC""",
        (now() - ONLINE_WINDOW,),
    ).fetchall()
    return jsonify({"ok": True, "nodes": [node_public(r) for r in rows]})


@app.delete("/api/nodes/<int:node_id>")
def delete_node(node_id):
    row = db().execute("SELECT * FROM nodes WHERE id = ?", (node_id,)).fetchone()
    if row is None:
        return err("Nó não encontrado.", 404)
    user = current_user()
    owner = user is not None and user["id"] == row["user_id"]
    if not owner and not is_admin_request():
        return err("Sem permissão para remover este nó.", 403)
    db().execute("DELETE FROM nodes WHERE id = ?", (node_id,))
    db().commit()
    return jsonify({"ok": True, "deleted": node_id})


@app.get("/api/admin/nodes")
@require_admin
def admin_nodes():
    rows = db().execute(
        """SELECT n.*, u.username FROM nodes n JOIN users u ON u.id=n.user_id
           ORDER BY n.created_at DESC""").fetchall()
    return jsonify({"ok": True, "nodes": [node_public(r) for r in rows]})


@app.get("/api/admin/audit")
@require_admin
def admin_audit():
    rows = db().execute(
        "SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100").fetchall()
    return jsonify({"ok": True, "log": [dict(r) for r in rows]})


@app.errorhandler(413)
def too_large(_e):
    return err(f"Arquivo maior que o limite de {MAX_UPLOAD_MB} MB.", 413)


if __name__ == "__main__":
    if ADMIN_PASSWORD == "ydrafire123":
        print("⚠️  ATENÇÃO: troque a senha do admin! Ex.: ADMIN_PASSWORD='sua-senha' python app.py")
    port = int(os.environ.get("PORT", "5000"))
    print(f"🔥 Ydrafire API v2 rodando em http://0.0.0.0:{port}")
    print(f"👤 Login admin: usuario={ADMIN_USERNAME} | senha com {len(ADMIN_PASSWORD)} caracteres")
    app.run(host="0.0.0.0", port=port)
