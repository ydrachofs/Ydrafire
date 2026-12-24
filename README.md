# 🔥 Ydrafire

Ecossistema com loja de apps/arquivos + intranet de servidores colaborativos.

## Estrutura

```
ydrafire/
├── backend/          # API principal (Flask + SQLite) — roda no Termux do admin
│   ├── app.py
│   ├── setup_server.sh
│   ├── requirements.txt
│   └── uploads/      # arquivos enviados pelo admin (criada automaticamente)
├── admin/
│   └── admin.html    # Painel administrativo (virar APK via WebView)
├── user/
│   └── user.html     # Loja + intranet do usuário (virar APK via WebView)
└── node/
    └── node_server.py  # Mini-servidor que cada usuário roda no Termux
```

## Como rodar

### 1. Servidor principal (admin, no Termux)
```bash
cd backend
ADMIN_PASSWORD='troque-esta-senha' bash setup_server.sh
```
A API sobe na porta **5000**. Para os APKs alcançarem, use o IP do celular
na mesma rede Wi-Fi (`http://192.168.x.x:5000`) ou um túnel
(ex.: Cloudflare Tunnel / ngrok) e cole o endereço no campo
"Endereço do servidor" dentro dos apps — fica salvo no aparelho.

### 2. APK Admin e APK Usuário
Use a pasta `apk/`: `apk/admin/index.html` vira o APK do admin e
`apk/user/index.html` vira o APK das pessoas. Cada um é um arquivo
único com tudo dentro (HTML+CSS+JS), sem build. Detalhes em `apk/README.md`.

### 3. Nó do usuário (intranet)
No app do usuário, aba **Intranet**: cadastre o nó e toque em
**"Copiar script do servidor nó"**, depois cole o comando no Termux.
O nó envia ping a cada 45s e aparece como online na lista.

## Fluxo de acesso
1. Usuário cria conta → status **pending**
2. Admin aprova no painel → usuário consegue entrar
3. Admin pode bloquear/excluir a qualquer momento

## Segurança
- Senhas com hash (`werkzeug.security`), tokens de sessão aleatórios
  guardados como hash no banco
- Upload com nome saneado + UUID; download sem path traversal
- **Troque a senha do admin** (`ADMIN_PASSWORD`) antes de expor o servidor
- Para uso fora da rede local, prefira túnel com HTTPS
