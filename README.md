# 🔥 Ydrafire v2

Loja de apps/arquivos + intranet, com o **Termux como servidor**.

## Estrutura (3 pastas)

```
ydrafire/
├── apk-admin/
│   └── index.html      → APK do ADMINISTRADOR (arquivo único, tudo dentro)
├── apk-usuario/
│   └── index.html      → APK das PESSOAS — loja + intranet (arquivo único)
└── termux/
    ├── app.py            → API principal (Flask + SQLite)
    ├── setup_server.sh   → instala e sobe o servidor no Termux
    ├── requirements.txt
    └── node_server.py    → mini-servidor nó dos usuários
```

## Como funciona a ponte

```
APK Admin ──aprova pessoas / publica produtos──┐
                                                ▼
                                     Termux = servidor (API)
                                                ▲
APK Usuário ──busca produtos atualizados────────┘
```

Nos dois apps, o botão **☰ (aba lateral)** tem o campo do servidor
com teste de conexão e os comandos do Termux prontos para copiar.

## Rodar o servidor (Termux do admin)

```bash
pkg install -y git python
git clone https://github.com/ydrachofs/Ydrafire.git
cd Ydrafire/termux
ADMIN_PASSWORD='sua-senha' bash setup_server.sh
```

Depois, para subir de novo (dependências já instaladas):
```bash
cd ~/Ydrafire/termux && ADMIN_PASSWORD='sua-senha' python app.py
```

## Converter para APK

Envie **somente** o `index.html` de cada pasta ao conversor
HTML → APK, um APK por pasta, com permissão de **Internet** ativada.

## Segurança e anti-erro (v2)

- Senhas com hash; tokens de sessão aleatórios guardados como hash,
  com validade de 7 dias e logout que revoga a sessão
- **Anti força-bruta**: 8 senhas erradas em 5 min = bloqueio temporário
- Login ignora espaços escondidos ao copiar/colar a senha
- Registro de auditoria das ações do admin (`GET /api/admin/audit`)
- Headers de segurança, erros sempre em JSON, limite de upload,
  upload com nome saneado + UUID, download sem path traversal
- Apps com animações, sons (ligar/desligar na aba lateral), aviso de
  sem-internet e teste de conexão com novas tentativas automáticas

> Sobre tamanho: cada app tem ~23 KB de código. Isso é proposital —
> código enxuto abre rápido, converte sem erro e não trava o celular.
> Encher o arquivo até 1 MB com código repetido só deixaria o APK
> pesado e lento, sem melhorar nada.
