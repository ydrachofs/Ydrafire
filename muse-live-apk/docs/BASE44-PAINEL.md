# Painel Muse Live no Base44 — especificacao

Painel existente: https://muse-live-f4ddb650.base44.app
Este documento e o roteiro para atualizar o painel e conecta-lo ao APK.
Nao foi aplicado no Base44 nesta entrega (exige navegador logado).

## Principio

O painel **nao guarda chave de IA** e **nao fala direto com o celular**
(navegador HTTPS nao alcanca IP local). Ele conversa com um **relay**
(backend/funcoes do proprio Base44 ou servico minimo) e o APK busca os
comandos no relay a cada 2s (`docs/PROTOCOLO.md`).

```
Painel Base44 --(HTTPS)--> Relay (fila de comandos + status)
APK Muse Live --(poll 2s, X-Muse-Token)--> Relay
Coletor de chat (Euler) --(POST /chat)--> Relay ou APK local
```

## Entidades (Base44)

- `Device`: nome, tokenHash (nunca o token puro), ultimoStatus (JSON),
  ultimoVistoEm.
- `Command`: deviceId, tipo, payload (JSON), criadoEm, entregueEm.
  O relay entrega e apaga/marca entregue no `GET /commands`.
- `ChatEvent`: deviceId, usuario, texto, kind, criadoEm (historico da live).
- `ProviderPreset`: nome, tipo (gemini/openai), baseUrl, modelo, limite
  diario exibido. **Sem campo de chave** — chave so no APK.
- `VoicePreset`: nome, pitch, semitons, velocidade, volume, pausaMs.

## Funcoes/backend do relay

- `GET /commands?device=NOME` (header `X-Muse-Token`): valida token,
  devolve `{"commands":[...]}` pendentes e marca entregues.
- `POST /status`: grava status do aparelho (fila, falando, provedor,
  acessibilidade, app em foco).
- `POST /enqueue` (autenticado no painel): cria `Command`.
- `POST /chat-inbox`: coletor de chat deposita mensagens; viram comandos
  `chat` para o aparelho.

## Telas do painel

1. **Live** — status do aparelho (online ha X s, fila, falando, provedor),
   personagem/espelho do estado (emocao atual), botoes: falar texto,
   acenar, emocoes rapidas, botao de panico (comando `say` vazio + parar
   fila via comando futuro `stop`), fila do chat ao vivo.
2. **Chat** — historico, enviar mensagem manual como se fosse do chat,
   simular presente/follow/pergunta para teste, moderacao (palavras
   bloqueadas aplicadas no coletor).
3. **Provedores IA** — lista de presets gratuitos com limite diario,
   ordem de fallback, instrucao de onde pegar a chave e aviso claro:
   "a chave e colada so nos Ajustes do APK, nunca aqui".
4. **Ajustes de Voz** — sliders grave/agudo (pitch), tonalidade fina em
   semitons, velocidade, volume, pausa entre frases; presets Natural,
   Fofa anime, Mais grave, Confiante; botao "testar no celular" envia
   comando `say` de teste. Os valores espelham os Ajustes do APK
   (fonte da verdade e o aparelho).
5. **Ponte de tela** — estado Acessibilidade/Shizuku (vem do status),
   campo "objetivo" + botao "Olhar e agir" (comando `look`), resultado e
   latencias (screenshotMs/aiMs), aviso fixo: automacao no TikTok e
   bloqueada no APK para proteger a conta.
6. **Aparelho** — nome do device, gerar/rotacionar token (mostrar uma vez
   para colar no APK), URL do relay para colar nos Ajustes do APK,
   instrucoes de instalacao e gestos escondidos.

## Visual

Elegante, escuro roxo, sem figurinha/emoji no lugar de elemento —
mesma identidade do painel atual e da personagem do APK. Mobile primeiro:
o dono opera pelo celular durante a live.

## Ordem de implementacao sugerida

1. Entidades + relay (`commands/status/enqueue`) e tela Aparelho.
2. Tela Live com status + falar/emocao/aceno.
3. Chat manual + simulacao; depois coletor Euler alimentando `chat-inbox`.
4. Provedores (presets) e Voz (sliders/presets + teste).
5. Ponte de tela (`look`) com latencias.
