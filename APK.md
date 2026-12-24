# Converter o Ydrafire em APK

O projeto já está estruturado para conversor HTML→APK (WebView):
`index.html`, `app.js` e `app.css` soltos na raiz (script clássico, sem
ES Modules — o HTML to APK Builder bloqueia módulos via file:// e dava
tela preta), ícone SVG em `assets/` e `manifest.webmanifest`.
O código-fonte modular continua em `css/` e `js/`; `app.js`/`app.css`
são a versão empacotada dele. Só o Termux fica em pasta: `termux/`.

## Passo a passo (conversor HTML para APK)
1. Baixe o ZIP do projeto (ou clone o repositório) e descompacte.
2. No conversor, inclua juntos: **index.html + app.js + app.css +
   assets/** (a pasta `termux/` NÃO vai no APK).
3. Nome do app: **Ydrafire** · Ícone: `assets/icon.svg (SVG, sem PNG)`
4. Ative as permissões/opções:
   - **Internet** (obrigatória: IA + Buscador)
   - **JavaScript** e **DOM Storage / localStorage** (guarda chave,
     histórico e favoritos)
   - **Permitir conteúdo misto / cleartext HTTP** (o servidor do
     Termux é `http://127.0.0.1:8765` — sem isso o Buscador não conecta)
   - Abrir links externos no navegador
5. Gere o APK, instale e abra a aba **Ajustes** para colocar a API Key.

## Termux (servidor do Buscador)
Na aba **Comandos** (ou no cartão da aba Buscador) tem o bloco completo
para copiar e colar no Termux: instala git, python, curl, wget, unzip,
zip, jq e termux-api, ativa o `termux-wake-lock`, pede liberação da
otimização de bateria e sobe o servidor com reinício automático.

Se o Android ainda matar o Termux em segundo plano:
Configurações > Apps > Termux > Bateria > **Sem restrições** e permita
executar em segundo plano (Samsung/Xiaomi: tire da suspensão de apps).

## Estrutura
```
index.html  manifest.webmanifest  assets/ (ícones)
css/        base · shell · tabs/*
js/         main · core/ · services/ · tabs/{ia,scanner,comandos,config}
termux/     scanner_server.py · setup.sh
```
