# Converter o Ydrafire em APK

O projeto já está estruturado para conversor HTML→APK (WebView):
`index.html` na raiz, só caminhos relativos, sem build step, ícones em
`assets/` e `manifest.webmanifest`.

## Passo a passo (conversor HTML para APK)
1. Baixe o ZIP do projeto (ou clone o repositório) e descompacte.
2. No conversor, selecione a **pasta do projeto** (a que contém o
   `index.html`) — não só o arquivo solto, senão os módulos JS/CSS
   não vão junto.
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
