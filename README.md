# Ydrafire — app web modular

HTML/CSS/JS puro com ES Modules, sem build step, pronto para empacotar
como APK Android via wrapper HTML-para-APK (WebView). Só caminhos relativos.

## Estrutura
```
index.html                  casca mínima (mount points)
css/                        base.css · shell.css · tabs/<aba>.css
js/main.js                  bootstrap, registro de abas, ciclo de vida
js/core/                    event-bus.js · store.js · clipboard.js
js/services/                persona-api.js · command-builder.js
                            search-engine.js · scoring-schema.js
js/tabs/ia/                 index.js (controller) · view.js · prompts.js · config.js
js/tabs/scanner/            index.js · view.js · history.js
js/tabs/comandos/           index.js · view.js
js/tabs/config/             index.js · view.js  (provedor, API Key, modelo)
js/services/ai-client.js    cliente OpenAI-compatível compartilhado
js/services/ai-providers.js Groq · Gemini · OpenRouter · Cerebras · Mistral
```

## Abas
- **IA Persona** — simulação com papel (Cidadão, Advogado, Policial,
  Paciente/Entrevistado), postura (Colaborativa, Reservada, Defensiva) e
  cenário. O system prompt é montado dinamicamente; a IA não quebra o
  personagem até o comando **DEBRIEFING**. Histórico e rascunho salvos
  localmente (sobrevivem ao WebView ser morto pelo Android).
- **Comandos** — gera bloco único de comando p/ Termux a partir de uma URL
  do GitHub (clone idempotente) e copia com fallback p/ WebView.

## Endpoint da IA
Nenhuma chave fica no front-end. A aba aponta para um proxy configurável:
```
POST { "system": "...", "messages": [{"role":"user","content":"..."}] }
->   { "reply": "..." }   (ou formato OpenAI choices[0].message.content)
```
Configure a URL em "Configurar simulação" dentro da aba.

## Servidor do Buscador no Termux
A varredura roda em `termux/scanner_server.py` (só biblioteca padrão,
sem pip): fontes em paralelo com retry/backoff, cache, keep-alive e
deadline por fonte. Na aba Buscador aparece o bloco pronto para colar
no Termux e o estado da conexão (ping em `/health` com reconexão
automática). Endpoint padrão: `http://127.0.0.1:8765/search`.

## Rodar / empacotar
- Local: sirva a pasta (`python -m http.server`) — módulos ES não rodam via `file://`.
- APK: aponte o conversor HTML→APK para esta pasta/`index.html`, ative a
  permissão de Internet. O estado é preservado em `visibilitychange`/`pagehide`
  e o botão voltar navega entre abas sem perder a conversa.

## Nova aba
Crie `js/tabs/<nome>/{index.js,view.js}` exportando `{id,label,icon,mount}`
(mount retorna a função de unmount), um `css/tabs/<nome>.css` e registre em
`js/main.js`.
