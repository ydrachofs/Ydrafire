# 📱 Pasta APK — Ydrafire

Aqui ficam os arquivos prontos para virar APK no conversor
**HTML → APK (WebView)**. Cada app é **um único `index.html`** com
todo o HTML, CSS e JavaScript dentro dele — nada externo.

```
apk/
├── admin/
│   └── index.html   → vira o APK do ADMINISTRADOR (só você usa)
└── user/
    └── index.html   → vira o APK das PESSOAS (loja + intranet)
```

## Como converter
1. Abra seu conversor HTML → APK
2. Para o app admin, envie **somente** `apk/admin/index.html`
3. Para o app das pessoas, envie **somente** `apk/user/index.html`
4. Ative a permissão de **Internet** no conversor (os apps falam com a API)
5. Gere os dois APKs separados — nunca misture os dois no mesmo APK

## A ponte com o Termux
O **Termux é o servidor** (pasta `backend/`). É ele que guarda os
usuários, as aprovações e os produtos da loja.

- **APK Admin** → você aprova/bloqueia pessoas e publica produtos
- **Termux (API)** → guarda tudo e entrega atualizado
- **APK Usuário** → busca os produtos e nós direto da API,
  sempre atualizados, sem precisar atualizar o APK

Nos dois apps, o botão **☰ (aba lateral)** tem:
- Campo para colar o endereço do servidor e **testar a conexão**
  ("🟢 conectado ao Termux!")
- Botões para **copiar os comandos do Termux** (instalar, rodar e
  atualizar o servidor / subir o nó do usuário)

## Endereço do servidor
- Mesmo celular / mesma rede Wi-Fi: `http://IP-DO-CELULAR:5000`
- Para pessoas de fora acessarem: use um túnel (Cloudflare Tunnel,
  ngrok etc.) apontando para a porta 5000 e cole a URL do túnel
  na aba lateral dos apps. Fica salvo no aparelho.
