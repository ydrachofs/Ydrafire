# Ydrafire: Reino de Cinzas

Jogo 3D completo em Godot 4, estilo retrô PS1, feito para celular (paisagem).

## O jogo
Você é o cavaleiro do Ydrafire. Colete os **12 Cristais de Fogo** espalhados
pela arena do castelo, derrote as **Sombras** com a espada e atravesse o
**Portal de Fogo** antes que os 4 minutos acabem.

- Tela de entrada com título e história
- Tela de carregamento com barra de progresso
- HUD profissional: vida, cristais, pontos e tempo
- Joystick virtual desenhado + botões ATACAR/PULAR (sem emojis)
- Arrastar o lado direito da tela gira a câmera
- No PC: WASD/setas, Q/E câmera, Espaço pula, F ataca, clique ataca
- Telas de vitória e derrota com pontuação e jogar de novo

## Como jogar no celular
1. Instale o **Godot 4** (editor) ou baixe o projeto e abra `project.godot`.
2. Para gerar o APK: instale os templates de exportação Android no Godot,
   configure o SDK/JDK em Editor Settings e use o preset **Android** já
   incluído em `export_presets.cfg` (pacote `com.ydrachofs.ydrafire`).
3. Exporte e instale o APK no celular.

## Estrutura
- `project.godot` — configuração (GL Compatibility, paisagem, mobile)
- `scenes/main.tscn` — cena principal
- `scripts/main.gd` — jogo completo (mundo, atores, IA, HUD, controles)
- `export_presets.cfg` — preset de exportação Android
- `icon.svg` — ícone do jogo
