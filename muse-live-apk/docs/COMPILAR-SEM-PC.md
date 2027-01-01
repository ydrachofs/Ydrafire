# Compilar o APK sem computador

## Opcao recomendada: GitHub Actions (gratis)

1. Suba esta pasta para um repositorio no GitHub (pode ser o repo do
   projeto ou um novo, ex.: `muse-live-apk`). Nenhuma chave vai no codigo.
2. No GitHub, abra **Actions > Gerar APK Muse Live > Run workflow**.
3. Quando terminar (alguns minutos), baixe o artefato **muse-live-apk**
   e instale o `app-debug.apk` no celular (permitir "instalar apps
   desconhecidos" para o navegador/arquivos).
4. O workflow roda os testes da logica antes de gerar o APK; se um teste
   falhar, ele nao publica APK quebrado.

O APK de debug e instalavel direto e serve para uso proprio. Para Play
Store seria preciso assinatura de release e conta de desenvolvedor.

## Opcao no proprio celular: AndroidIDE

1. Instale o AndroidIDE (loja oficial do projeto).
2. Abra a pasta do projeto; ele baixa SDK/Gradle na primeira vez
   (precisa de Wi-Fi e alguns GB livres).
3. Rode `assembleDebug` e instale o APK gerado.
E mais lento e pode falhar por memoria; GitHub Actions e o caminho seguro.

## Primeira abertura no celular

1. Abra o Muse Live (tela da personagem).
2. Pressao longa no canto superior esquerdo → Ajustes.
3. Cole a chave do provedor (Gemini gratis no Google AI Studio, ou Groq),
   salve e toque **Testar IA agora**.
4. Ajuste a voz e toque **Salvar voz e testar**.
5. Ligue a Acessibilidade "Muse Live — ponte de tela".
6. Opcional (velocidade): instale o Shizuku oficial, inicie pela
   depuracao sem fio e toque **Conectar Shizuku** nos Ajustes.
   Na Xiaomi, libere "depuracao USB (configuracoes de seguranca)".
7. Volte para a personagem. Toque duplo = ela acena e cumprimenta.

## Avisos

- Android 11 ou mais novo (screenshot da acessibilidade).
- Acessibilidade/Shizuku sao permissoes fortes: o app registra toda acao
  em log interno e bloqueia automacao dentro do TikTok por codigo.
- Chaves ficam criptografadas no aparelho; nao cole chave no painel
  Base44 nem no repositorio.
