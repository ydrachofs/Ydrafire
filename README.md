# Muse Bot (base Atlas-MD)

Bot de WhatsApp do Ikaro, rodando no Termux. Base: [Atlas-MD](https://github.com/FantoX/Atlas-MD) (MIT, ver `LICENSE` e `README-ATLAS.md`), adaptado:

- Prefixo `/` (ex.: `/menu`, `/help`, `/ping`)
- Dono: Ikaro (sem os numeros "integrados" do autor original)
- `/calc` sem eval aberto; chave Tenor do autor removida
- Persistencia 100% local em JSON (`data/atlas-db.json`, escrita atomica): configs de grupo (antilink, welcome, chatbot, nsfw, antidelete), bans, mods, personagem/modo do bot e plugins instalados sobrevivem a reinicio, sem MongoDB, sem URI e sem senha. Sessao do WhatsApp tambem local (`System/session/`).
- Imagens em `.b64`, decodificadas pelo `start.sh` (o repo so aceita texto no push).

## Rodar no Termux

```bash
bash setup-termux.sh   # so na primeira vez
bash start.sh          # uso diario: sobe o bot, escaneie o QR se pedir
bash stop.sh           # parar
bash update.sh         # atualizar do GitHub e religar
```

Configuracao em `.env` (criado a partir de `.env.example`): prefixo, dono (`MODS`), chaves de IA opcionais.
