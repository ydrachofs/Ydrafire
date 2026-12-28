# A.P.E.X Bot

Bot de WhatsApp do Ikaro (A.P.E.X), rodando no Termux. Codigo sob licenca MIT (ver `LICENSE`); README original da base preservado em `README-ATLAS.md` por atribuicao.

- Prefixo `/` (ex.: `/menu`, `/help`, `/ping`)
- Dono: Ikaro (sem os numeros "integrados" do autor original)
- `/calc` sem eval aberto; chave Tenor do autor removida
- Persistencia 100% local em JSON (`data/apex-db.json`, escrita atomica): configs de grupo (antilink, welcome, chatbot, nsfw, antidelete), bans, mods, personagem/modo do bot e plugins instalados sobrevivem a reinicio, sem MongoDB, sem URI e sem senha. Sessao do WhatsApp tambem local (`System/session/`).
- Imagens em `.b64`, decodificadas pelo `start.sh` (o repo so aceita texto no push).

## Rodar no Termux

```bash
bash setup-termux.sh   # so na primeira vez
bash start.sh          # uso diario: sobe o bot, escaneie o QR se pedir
bash stop.sh           # parar
bash update.sh         # atualizar do GitHub e religar
```

Configuracao em `.env` (criado a partir de `.env.example`): prefixo, dono (`MODS`), chaves de IA opcionais.

## Antispam / limiter e login sem QR

- Limiter de comandos sempre ativo: 6 comandos/10s por pessoa (dono/mod isentos; ajuste com `CMD_LIMIT_MAX`/`CMD_LIMIT_WINDOW_MS` ou desligue com `CMD_LIMIT=off` no `.env`).
- `/antispam on|off` no grupo (admin + bot admin): flood acima de 8 mensagens/10s apaga o excesso e avisa uma vez (admins isentos; ajuste com `ANTISPAM_MAX`/`ANTISPAM_WINDOW_MS`).
- `/antibot on|off` no grupo (admin + bot admin): apaga PARA TODOS mensagem de outro bot (assinatura de ID de biblioteca de bot ou mensagem interativa; deteccao afinada em `System/Antibot.js` — prefixo de comando sozinho nao apaga, entao comando de pessoa nao cai; sinal forte apaga mesmo se o bot rival for admin, dono/mod isentos; clique em botao/lista nunca apaga). Sem bot admin, avisa no grupo pedindo admin. Aparece no `/menu` em Group Management.
- `/anime <prompt>` gera imagem estilo anime gratis via Pollinations (sem chave; tier anonimo 1 imagem/45s por IP, fila + espera do Retry-After em `System/Anime.js`). Aparece no `/menu` em Pictures.
- Downloads (`/mp3`, `/mp4`, `/play`, `/tt`, `/dl`): midia baixada como buffer validado (`System/MediaDl.js`, UA de navegador, teto 64MB, mimetype pelos magic bytes) — nada de `{video:{url}}` tomando 403 do CDN. Audio de musica em m4a/AAC (`audio/mp4`, `ptt:false`, sem externalAdReply; mp3 `audio/mpeg` virava audio fantasma). API externa primeiro onde existe; fallback yt-dlp local pra YouTube/TikTok/Instagram/Facebook/Pinterest/Twitter-X/Threads/SoundCloud (instala via pip se faltar; Termux `pkg install yt-dlp`). Spotify/Mega/Sfile: provedor fora do ar, erro claro.
- `/infinito on|off|status` no grupo (admin + bot admin): Modo Infinito A.P.E.X fecha o grupo (so admins enviam) e guarda o estado no banco local; ao reconectar refechamento automatico e, se alguem abrir o grupo com o modo ligado, o bot fecha de novo (`System/Infinito.js`). Aparece no `/menu` em Group Management.
- `/menu` interativo: botao nativo "Menu completo" abre lista de categorias, tocar numa categoria abre a lista de comandos e tocar num comando executa (`System/InteractiveMenu.js`, native-flow via Baileys rc14). Se o interativo falhar, cai automatico para o menu em video/texto; `/menutexto` forca o classico e `MENU_INTERACTIVE=off` no `.env` desliga.
- Resposta de comando com delay aleatorio de 1-2s (`System/ReplyDelay.js`), sem bloquear outras mensagens; moderacao (antibot/antilink/antispam) continua imediata.
- Login sem QR: ponha `PAIR_NUMBER=<numero do bot com DDI>` no `.env`; com a sessao deslogada, o codigo de pareamento aparece no terminal. As rotas locais `/api/qr` e `/api/pair` so aceitam acesso de localhost.

## Baileys (avaliado, sem bump ainda)

Atual: `7.0.0-rc14`. Latest no npm: `7.3.1` (Node >= 20, sem binario nativo novo; superficie de API usada pelo bot continua existindo — conferido instalando e importando em pasta isolada). Mesmo assim o bump nao foi feito junto: por dentro trocou `whatsapp-rust-bridge`/`libsignal 6` por `baileys-core`/`protococktail`/`libsignal 7`, e compatibilidade da sessao salva e do Termux so da para confirmar no aparelho. Proximo passo: testar o bump sozinho no Termux (backup de `System/session/` antes); se quebrar, voltar para o rc14.

## Ponte /muse (foto/video gerados pela Muse)

- `/muse foto <prompt>`, `/muse video <prompt>` (ou `/musefoto`, `/musevideo`; sem tipo = foto) e `/muse status`. So dono/mod. Aparece no `/menu` em Muse IA.
- O pedido entra em fila persistente (`data/muse-queue.json`, max 10 pendentes / 3 por pessoa, expira em 24h) e o bot loga `[MUSE_QUEUE] id=... kind=... prompt=...` no terminal — e esse log que acorda a Muse mesmo com o Ikaro offline.
- A Muse le a fila e entrega pela API **local** (so localhost + token em `data/muse-bridge-token.txt`, gerado 1x, ou `MUSE_BRIDGE_TOKEN` no `.env`):
  - `GET /api/muse/queue?status=pending`
  - `POST /api/muse/queue/:id/claim`
  - `POST /api/muse/queue/:id/complete` com `{"mediaUrl":"https://..."}` (ou `{"text":"..."}`): o bot baixa o buffer validado, confere se o tipo bate com o pedido e envia no chat de origem. Falha na entrega = pedido volta pra fila.
  - `POST /api/muse/queue/:id/fail` com `{"error":"..."}`: avisa o chat e fecha o pedido.
- Header em todas: `x-muse-token: <token>`. Exemplo na maquina do bot (Colab/Termux): `curl -H "x-muse-token: $(cat data/muse-bridge-token.txt)" localhost:10000/api/muse/queue?status=pending`

## Painel Base44 + /muse1 /muse2 (IA com chave propria)

- Painel: https://muse-bot-painel-copy-002c4af9.base44.app — campo **API KEY** do painel = token da ponte (`data/muse-bridge-token.txt` ou `MUSE_BRIDGE_TOKEN` no `.env`); URL da API = endereco publico do bot (tunel/Colab). Sem token certo, tudo responde 401.
- API que o painel usa (token via `Authorization: Bearer`, `X-API-Key`, `x-owner-key` ou `x-muse-token`): `GET /api/panel/status`, `GET /api/pending|messages|conversations|contacts`, `GET|POST /api/persona`, `GET /api/commands`, `POST /api/mode`, `POST /api/reply` e `/api/send-media` (texto, foto e video por `mediaUrl` https ou `mediaBase64`/`dataUrl` ate 16MB, buffer validado), `POST /api/react`, fila `/api/muse/queue` (GET, POST enfileirar, claim/complete/fail) e `GET|POST /api/ai/config`.
- `/muse1 <pergunta>` e `/muse2 <pergunta>`: IA adicionada pelo Ikaro. Chave pelo painel (`POST /api/ai/config`, fica em `data/panel-config.json` permissao 600, API so devolve mascara) ou `AI1_API_KEY`/`AI2_API_KEY` no `.env`. Provedores: `openai` (e compativeis via `baseUrl`: OpenRouter, Groq, DeepSeek), `gemini`, `anthropic`. Config pelo WhatsApp (so dono): `/muse1 nome X`, `provedor`, `modelo`, `baseurl`, `status`.
- Padrao: provedor `gemini`, modelo `gemini-3.5-flash-lite` (config salva com modelo aposentado, ex. `gemini-2.5-flash` que da 404 em conta nova, migra sozinha; 404 de modelo tambem tenta o padrao 1x).
- Automatico: `/muse1 on` no chat liga (persiste) e ela vira participante do grupo, sem precisar de comando: responde quando chamam pelo nome/apelido (ex.: "opa muse", "muzi"), marcam o bot, respondem uma mensagem dela, ou a mesma pessoa continua falando logo depois dela responder (janela de 2min). Conversa entre outras pessoas ela ignora; comando de outro bot (`!`, `.`) tambem. No privado ligado responde tudo. `/muse1 off` desliga.
- Persona: divertida, informal, zoacao/lacrada proporcional se provocarem (sem odio/ameaca), respostas curtas de WhatsApp e memoria curta da conversa por chat (30min). Persona do painel entra como estilo extra, sem derrubar essas regras.
