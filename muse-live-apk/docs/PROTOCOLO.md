# Protocolo de controle — Muse Live

Dois caminhos, mesmo formato JSON:

1. **Local (mesma Wi-Fi):** `http://IP-DO-CELULAR:8765`, cabecalho
   `X-Muse-Token: <token dos Ajustes>`.
2. **Relay (painel Base44):** o app busca `GET {relay}/commands?device=NOME`
   a cada 2s e devolve `POST {relay}/status`, sempre com `X-Muse-Token`.

## Endpoints locais

- `GET /status` → fila, falando, voz pronta, acessibilidade, app em foco, provedor.
- `POST /chat` → mensagem do chat (entra na fila priorizada).
- `POST /say` → fala direta, sem IA.
- `POST /command` → qualquer comando abaixo.

## Comandos

```json
{"type":"chat","user":"ana","text":"oi muse!","kind":"CHAT"}
{"type":"chat","user":"bob","text":"mandou uma rosa","kind":"GIFT"}
{"type":"chat","user":"leo","text":"acabou de seguir","kind":"FOLLOW"}
{"type":"say","text":"Voltamos, gente!","emotion":"EXCITED"}
{"type":"emotion","emotion":"LOVE","intensity":0.9}
{"type":"wave"}
{"type":"status"}
```

Acao de tela direta (passa pela SafetyPolicy; TikTok sempre bloqueado;
`actionKind`: TAP, SWIPE, TYPE, BACK, HOME, OPEN_APP):

```json
{"type":"action","actionKind":"TAP","x":540,"y":1200}
{"type":"action","actionKind":"SWIPE","x":540,"y":1600,"x2":540,"y2":600,"durationMs":350}
{"type":"action","actionKind":"TYPE","text":"texto para o campo focado"}
{"type":"action","actionKind":"OPEN_APP","text":"com.apex.muselive"}
```

Visao computacional sob demanda (screenshot + arvore da tela -> IA -> 1 acao):

```json
{"type":"look","goal":"abrir o painel Muse Live e ir para a aba de voz"}
```

Resposta: `{"ok":true,"action":"TAP","screenshotMs":180,"aiMs":2400}` ou
`{"ok":false,"message":"automacao dentro do TikTok e proibida..."}`.

## Coletor de chat

Quem le o chat da live (Euler Stream, tik.tools ou painel) so precisa
fazer `POST /chat` por mensagem/presente/follow. Likes devem vir em lote
(`kind":"LIKE_BATCH"`, no maximo 1 a cada ~30s) para nao floodar a fila.
