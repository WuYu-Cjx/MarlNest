<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Ícone do aplicativo Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Vários modelos de IA. Uma equipe. Uma resposta.</strong></p>

<p>Reúna seus modelos num só grupo: dê a cada um um cargo e um nome, deixe que colaborem como colegas e que uma secretária transforme tudo numa resposta. Seus dados e chaves ficam com você.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Licença: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Dados: primeiro no local" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Plataforma: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Runtime: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Idiomas da interface: 19, incluindo da direita para a esquerda" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <strong>Português (Brasil)</strong> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## O que é

Marl Nest é um aplicativo para Windows. Conecte os modelos que você já usa, crie membros para eles — um mesmo modelo pode interpretar várias pessoas em cargos diferentes —, monte grupos de equipe e nomeie uma secretária.

- **Conversa individual**: fale com qualquer modelo a qualquer momento; dá para citar uma mensagem ao responder, e a citação entra no contexto do modelo.
- **Grupos de equipe**: sem @, todos os membros falam em turnos; com @, só o membro mencionado responde. As tarefas delegadas vão para o quadro de tarefas e a secretária resume o resultado.
- **Membros e cargos**: cargos predefinidos e personalizados; cada membro tem seu próprio prompt, memória e habilidades.
- **Acesso aos modelos**: predefinições para OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok e Ollama, além de qualquer endpoint compatível com OpenAI; preço e janela de contexto ajustáveis por modelo.
- **Anexos e habilidades**: envie arquivos, imagens e vídeos em qualquer conversa; membros podem receber pacotes de habilidades (`SKILL.md` e arquivos de referência). A importação exige confirmação de risco e scripts nunca são executados.
- **Memória e tarefas agendadas**: os membros lembram do que você contou; uma tarefa agendada publica na hora certa na conversa escolhida e avisa sobre o consumo de tokens antes de ser criada ou ativada.
- **Painel e limites**: tokens, custo, latência e volume de tarefas em gráficos; limites de uso com confirmação ao restar 10% e parada imediata ao se aproximar do limite.
- **Janela flutuante**: uma janela pequena sempre visível mostra o uso atual e o que resta, e permite escolher conversa, mencionar com @ e enviar mensagens.
- **Local em primeiro lugar**: conversas e uso ficam num SQLite local; as chaves de API são cifradas pelo armazenamento seguro do sistema, ficam só no processo principal e aparecem apenas pelos últimos caracteres; temas claro e escuro, e 19 idiomas de interface, incluindo o árabe da direita para a esquerda.

> Sem conta, sem servidor intermediário: as requisições saem do seu computador direto para o provedor que você configurou.

## Baixar e executar

**Instalador**: baixe o instalador para Windows (Windows 10 / 11, x64) em [Releases](../../releases).

**A partir do código-fonte** (Node.js 20 ou mais recente):

```bash
npm install
npm run dev      # modo de desenvolvimento
npm run build    # compilar main, preload e renderer
npm run dist     # gerar o instalador do Windows
```

Os demais scripts estão em [package.json](../../package.json); empacotamento e verificações em [docs/SMOKE.md](../SMOKE.md).

## Licença

A Edição Comunidade é publicada sob **AGPL-3.0-only**; o texto completo está em [LICENSE](../../LICENSE). Você pode usar, modificar e redistribuir livremente; se modificar e oferecer a terceiros por rede, precisa publicar o código-fonte correspondente sob a AGPL também.

A Edição Enterprise é um conjunto pago de recursos à parte, sob **licença comercial** e sem abertura do código-fonte. Ela não altera o que a Edição Comunidade inclui.

Para licenciamento comercial, uso da marca ou outras parcerias, fale com os mantenedores.

Antes de contribuir, leia [CONTRIBUTING.md](../../CONTRIBUTING.md) e assine o [CLA.md](../../CLA.md). O uso do nome e do ícone Marl Nest está em [TRADEMARK.md](../../TRADEMARK.md) e os componentes de terceiros em [NOTICE.md](../../NOTICE.md).

## Contribuir

- Abra uma Issue para relatar problemas ou sugerir ideias, com a versão e os passos para reproduzir
- Faça um fork, trabalhe numa branch e envie uma Pull Request
- A primeira contribuição exige assinatura do CLA; o passo a passo está em CONTRIBUTING.md
- Antes de enviar, rode `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` e `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Vários modelos de IA. Uma equipe. Uma resposta.</sub></p>

</div>
