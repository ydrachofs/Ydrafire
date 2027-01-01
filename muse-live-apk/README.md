# Muse Live — APK ponte

App Android (Kotlin) da Muse Live: personagem animada em tela cheia, sem
botoes aparentes, para compartilhar/espelhar na live; cerebro de chat+IA+voz
no proprio celular; ponte de tela com Acessibilidade e Shizuku (opcional,
mais rapido) para visao computacional e toques **fora do TikTok**.

## O que tem dentro

| Modulo | Papel |
| --- | --- |
| `character/` | Personagem desenhada por codigo em camadas (profundidade/parallax): piscar, olhar, sobrancelha por emocao, boca seguindo a voz, corpo respirando/balancando, aceno. Contrato `setEmotion/setSpeakingLevel/setGaze/wave` pronto para um futuro modelo GLB/VRM. |
| `chat/` | Fila priorizada presente > seguidor > pergunta > conversa, anti-spam/link/duplicada/flood. |
| `ai/` | Gemini e qualquer provedor compativel com OpenAI (Groq, OpenRouter, Cerebras...), fallback automatico, emocao estruturada `[emotion:happy:0.8]`. Chave inserida pelo dono, criptografada no KeyStore. |
| `voice/` | TTS pt-BR frase por frase; pitch, tonalidade em semitons, velocidade, volume e pausa ajustaveis; nivel de boca sincronizado. |
| `accessibility/` | Le arvore da tela, screenshot nativo Android 11+, gestos e digitacao. |
| `shizuku/` | Ponte shell sem root (UserService via AIDL): screenshot/toque/digitacao rapidos. |
| `vision/` | Screenshot reduzido+JPEG, hash anti-repeticao, medicao de latencia. |
| `safety/` | Regras duras: **nenhuma automacao dentro do TikTok**, sem digitar segredo, limite de ritmo, log de tudo. |
| `live/` | Motor: chat -> IA -> rosto+voz; comandos do painel; visao sob demanda (`look`). |
| `net/` | Servidor de controle local com token + relay para o painel Base44. |
| `settings/` | Tela do dono (gesto escondido): provedor/chave, voz, ponte, painel, testes. |

## Tela da live

Somente a personagem, tela cheia, tela sempre acesa. Gestos escondidos:
pressao longa no canto superior esquerdo ou arrastar para cima abre os
Ajustes; toque duplo no centro faz ela acenar e cumprimentar.

## Como usar na live (celular)

1. Instale o APK (ver `docs/COMPILAR-SEM-PC.md`), abra e faca pressao longa
   no canto para configurar provedor/chave e voz. Teste a IA e a voz.
2. Ligue a Acessibilidade "Muse Live — ponte de tela" e, se quiser
   velocidade, o Shizuku (app oficial + depuracao sem fio) e autorize.
3. No TikTok, abra a LIVE manualmente e escolha compartilhar a tela
   (mobile gaming / compartilhar tela), mostrando o Muse Live.
   Confira se o audio interno entra; se so entrar microfone, deixe o
   celular com volume alto perto do mic ou use a live pelo app com a
   personagem em segundo aparelho.
4. Chat: o coletor (Euler Stream gratis ou painel) envia mensagens para
   `POST /chat` no controle local ou via relay — ver `docs/PROTOCOLO.md`.

## Limites honestos

- A personagem atual e 2.5D procedural (camadas com profundidade), nao um
  modelo 3D GLB/VRM — nao ha asset 3D no projeto ainda. A interface de
  controle e a mesma que um renderizador 3D usaria.
- Visao computacional nao e tempo real: cada olhar custa screenshot +
  chamada de IA (segundos). Para chat, use coletor, nao visao de tela.
- Nada aqui automatiza curtida/follow/comentario nem abre live sozinho:
  e proibido no codigo (`SafetyPolicy`) para proteger a conta.
