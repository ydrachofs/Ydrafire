#!/usr/bin/env python3
"""
Ydrafire — Mini-servidor nó (roda no Termux do usuário)

Instalação e uso (bloco único no Termux):
  pkg install -y python && pip install flask flask-cors requests
  MAIN_API='http://IP-DO-ADMIN:5000' USER_TOKEN='seu-token' NODE_ID='1' python node_server.py

O token e o NODE_ID você pega no app do usuário, na aba Intranet
(botão "Copiar script do servidor nó" já gera tudo preenchido).
"""
import os
import threading
import time

import requests
from flask import Flask, jsonify
from flask_cors import CORS

MAIN_API = os.environ.get("MAIN_API", "http://127.0.0.1:5000").rstrip("/")
USER_TOKEN = os.environ.get("USER_TOKEN", "")
NODE_ID = os.environ.get("NODE_ID", "")
PORT = int(os.environ.get("PORT", "5001"))
NODE_NAME = os.environ.get("NODE_NAME", "Meu nó Ydrafire")

app = Flask(__name__)
CORS(app)


@app.get("/")
def home():
    return jsonify(ok=True, node=NODE_NAME, msg="Servidor nó online! 🔥")


@app.get("/health")
def health():
    return jsonify(ok=True, time=int(time.time()))


@app.get("/info")
def info():
    return jsonify(ok=True, name=NODE_NAME, main_api=MAIN_API, node_id=NODE_ID or None)


def ping_loop():
    """Envia heartbeat para a API principal a cada 45 segundos."""
    while True:
        if NODE_ID and USER_TOKEN:
            try:
                r = requests.post(
                    f"{MAIN_API}/api/nodes/{NODE_ID}/ping",
                    headers={"Authorization": f"Bearer {USER_TOKEN}"},
                    timeout=10,
                )
                print(f"[ping] {r.status_code}")
            except Exception as exc:  # rede caiu, túnel fechou etc.
                print(f"[ping] falhou: {exc}")
        time.sleep(45)


if __name__ == "__main__":
    threading.Thread(target=ping_loop, daemon=True).start()
    print(f"🌐 Nó '{NODE_NAME}' rodando em http://0.0.0.0:{PORT}")
    print(f"   API principal: {MAIN_API} | NODE_ID: {NODE_ID or '(não configurado)'}")
    app.run(host="0.0.0.0", port=PORT)
