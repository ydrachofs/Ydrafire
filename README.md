# Muse — Bot de WhatsApp com IA

Bot pessoal de WhatsApp: a **Muse** responde as pessoas em nome do Ikaro,
com conversa natural e comando para comparar a resposta com outra IA.

> ⚠️ Método não oficial (Baileys). Use um **número secundário** — o WhatsApp
> pode banir o número. Nunca use o número principal.

## Como funciona
- Pareia por QR code, igual ao WhatsApp Web (sessão salva em `auth/`)
- Responde no privado (grupos só se `RESPOND_GROUPS=true`)
- IA via provedor gratuito compatível com OpenAI (Groq por padrão)
- Histórico curto por conversa, anti-loop e anti-spam
- Reconecta sozinho se a conexão cair

## Comandos
- Conversa normal: é só mandar mensagem
- `!ajuda` — menu
- `!comparar <pergunta>` — Muse vs segunda IA
- `!limpar` — apaga o histórico da conversa

## Rodar no Termux
```bash
pkg install -y git nodejs-lts
git clone https://github.com/ydrachofs/Ydrafire.git
cd Ydrafire
cp .env.example .env
nano .env   # cole sua AI_API_KEY (grátis em https://console.groq.com/keys)
bash setup-termux.sh
```
Depois escaneie o QR code com o WhatsApp do número secundário
(Configurações → Aparelhos conectados → Conectar aparelho).
Deixe o Termux aberto com wake-lock e bateria sem restrições.

## Painel (terminal + responder)
O bot expõe uma API HTTP protegida por token (`API_TOKEN` no `.env`, porta 8787):
- `GET /api/status` — conectado? modo automático?
- `GET /api/messages?since=ID` — mensagens novas (privado e grupo)
- `GET /api/conversations` — conversas com última mensagem
- `POST /api/reply` `{jid, text}` — responder uma conversa pelo painel
- `POST /api/mode` `{autoReply}` — liga/desliga a resposta automática

Painel local: abra `panel/index.html` no navegador e informe URL + token.
Painel no Base44: app "Muse Bot Painel" (mesma API). Como o Base44 roda na
nuvem e o bot no celular, para o painel da nuvem alcançar o bot é preciso um
túnel (ex.: Cloudflare Tunnel ou ngrok no Termux) apontando para a porta 8787,
e colar a URL pública do túnel no painel. Nunca exponha sem o token.

Modo manual (`AUTO_REPLY=false` ou botão no painel): a Muse só registra as
mensagens no terminal e você responde pelo painel.

## Estrutura
- `src/index.js` — conexão WhatsApp e roteamento de mensagens
- `src/api.js` — API HTTP do painel
- `src/store.js` — registro de mensagens/conversas
- `src/ai.js` — chamadas de IA e comparação de respostas
- `src/persona.js` — personalidade da Muse
- `src/config.js` — leitura do `.env` à prova de colagem
- `panel/index.html` — painel local (terminal + responder)
- `tests/run_tests.js` — testes sem rede (`npm test`)
