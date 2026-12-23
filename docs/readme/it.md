<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Icona dell'app Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Più modelli di IA. Un team. Una risposta.</strong></p>

<p>Riunisci i tuoi modelli in un unico gruppo: un ruolo e un nome per ciascuno, collaborano come colleghi e una segretaria ne fa una risposta sola. Dati e chiavi restano da te.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Licenza: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Dati: prima in locale" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Piattaforma: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Runtime: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Lingue dell'interfaccia: 19, inclusa la scrittura da destra a sinistra" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <strong>Italiano</strong> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Che cos'è

Marl Nest è un'applicazione desktop per Windows. Colleghi i modelli che già usi, crei per loro dei membri — lo stesso modello può interpretare più persone in ruoli diversi —, formi gruppi di squadra e nomini una segretaria.

- **Chat individuale**: parla con qualsiasi modello in qualsiasi momento; puoi citare un messaggio nella risposta e la citazione entra nel contesto del modello.
- **Gruppi di squadra**: senza @ parlano tutti i membri a turno; con @ risponde solo il membro nominato. Le attività affidate finiscono nella bacheca attività e la segretaria riassume il risultato.
- **Membri e ruoli**: ruoli predefiniti e personalizzati; ogni membro ha il proprio prompt, la propria memoria e le proprie competenze.
- **Accesso ai modelli**: preset per OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok e Ollama, più qualsiasi endpoint compatibile con OpenAI; prezzo e finestra di contesto configurabili per modello.
- **Allegati e competenze**: invia file, immagini e video da qualsiasi conversazione; un membro può montare pacchetti di competenze (`SKILL.md` e file di riferimento). L'importazione richiede una conferma del rischio e gli script non vengono mai eseguiti.
- **Memoria e attività pianificate**: i membri ricordano ciò che hai detto loro; un'attività pianificata scrive all'ora stabilita nella conversazione scelta e avvisa del consumo di token prima di essere creata o attivata.
- **Cruscotto e limiti**: token, costo, latenza e volume di attività in grafici; limiti d'uso con conferma al 10% rimanente e arresto netto in prossimità del limite.
- **Finestra mobile**: una mini-finestra sempre in primo piano mostra l'uso attuale e quanto resta, e permette di scegliere una conversazione, menzionare con @ e inviare messaggi.
- **Prima in locale**: conversazioni e consumi stanno in un SQLite locale; le chiavi API sono cifrate dall'archivio sicuro di sistema, restano nel processo principale e vengono mostrate solo per gli ultimi caratteri; temi chiaro e scuro e 19 lingue dell'interfaccia, compreso l'arabo da destra a sinistra.

> Nessun account, nessun server di inoltro: le richieste partono dal tuo computer dirette al fornitore che hai configurato.

## Scaricare ed eseguire

**Programma di installazione**: scarica l'installer per Windows (Windows 10 / 11, x64) da [Releases](../../releases).

**Dai sorgenti** (Node.js 20 o più recente):

```bash
npm install
npm run dev      # modalità sviluppo
npm run build    # compila main, preload e renderer
npm run dist     # genera l'installer per Windows
```

Gli altri script sono in [package.json](../../package.json); pacchettizzazione e controlli in [docs/SMOKE.md](../SMOKE.md).

## Licenza

La Community Edition è pubblicata sotto **AGPL-3.0-only**; il testo completo è in [LICENSE](../../LICENSE). Puoi usarla, modificarla e ridistribuirla liberamente; se la modifichi e la offri ad altri tramite rete, devi pubblicare anche il codice sorgente corrispondente sotto AGPL.

La Enterprise Edition è un insieme separato di funzioni a pagamento, con **licenza commerciale** e codice chiuso. Non cambia quanto incluso nella Community Edition.

Per licenze commerciali, uso del marchio o altre collaborazioni, rivolgiti ai maintainer.

Prima di contribuire leggi [CONTRIBUTING.md](../../CONTRIBUTING.md) e firma la [CLA.md](../../CLA.md). L'uso del nome e dell'icona Marl Nest è illustrato in [TRADEMARK.md](../../TRADEMARK.md), i componenti di terze parti in [NOTICE.md](../../NOTICE.md).

## Contribuire

- Segnala problemi o proposte in una Issue, con versione e passi per riprodurre
- Fai il fork del repository, lavora su un branch e apri una Pull Request
- Per il primo contributo serve la firma della CLA; la procedura è in CONTRIBUTING.md
- Prima di inviare esegui `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` e `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Più modelli di IA. Un team. Una risposta.</sub></p>

</div>
