<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Marl Nest App-Symbol" />

<h1>Marl Nest</h1>

<p><strong>Mehrere KI-Modelle. Ein Team. Eine Antwort.</strong></p>

<p>Modelle in einen Gruppenchat holen: Jedes bekommt Rolle und Namen, arbeitet wie ein Kollege mit, und eine Sekretärin fasst alles zu einer Antwort zusammen. Daten und Schlüssel bleiben bei dir.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Lizenz: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Daten: lokal zuerst" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Plattform: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Laufzeit: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Oberflächensprachen: 19, inklusive rechts nach links" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <strong>Deutsch</strong> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Was es ist

Marl Nest ist eine Desktop-App für Windows. Du bindest die Modelle an, die du ohnehin nutzt, legst dafür Mitglieder an — ein Modell kann in mehreren Rollen verschiedene Personen spielen — bildest dann Team-Gruppen und bestimmst eine Sekretärin.

- **Direktchat**: jederzeit mit einem einzelnen Modell sprechen; Nachrichten lassen sich zitieren, und das Zitat wandert in den Kontext des Modells.
- **Team-Gruppen**: ohne @ spricht jedes Mitglied der Reihe nach; mit @ antwortet nur das genannte Mitglied. Aufgegebene Aufgaben landen im Aufgabenboard, die Sekretärin fasst das Ergebnis zusammen.
- **Mitglieder und Rollen**: eingebaute Rollenvorlagen plus eigene Rollen; jedes Mitglied hat eigenen Prompt, eigenes Gedächtnis und eigene Skills.
- **Modellzugang**: Vorlagen für OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok und Ollama sowie jeder OpenAI-kompatible Endpunkt; Preis und Kontextfenster pro Modell einstellbar.
- **Anhänge und Skills**: Dateien, Bilder und Videos in jedem Dialog senden; Mitglieder können Skill-Pakete (`SKILL.md` plus Referenzdateien) anbinden. Der Import verlangt eine Risikobestätigung, Skripte werden nie ausgeführt.
- **Gedächtnis und geplante Aufgaben**: Mitglieder merken sich, was du ihnen gesagt hast; geplante Aufgaben posten pünktlich in den gewählten Chat und warnen vor dem Anlegen oder Aktivieren vor dem Token-Verbrauch.
- **Dashboard und Limits**: Tokens, Kosten, Latenz und Aufgabenmenge als Diagramme; Nutzungslimits mit Bestätigung bei 10 % Rest und hartem Stopp kurz vor dem Limit.
- **Schwebefenster**: ein immer sichtbares Mini-Fenster zeigt aktuelle Nutzung und Rest, und du kannst darin Chats wählen, Mitglieder mit @ ansprechen und Nachrichten senden.
- **Lokal zuerst**: Gespräche und Nutzung liegen in einer lokalen SQLite-Datei; API-Schlüssel werden mit dem sicheren Speicher des Systems verschlüsselt, bleiben im Hauptprozess und erscheinen nur als letzte Zeichen; helles und dunkles Thema sowie 19 Oberflächensprachen, einschließlich Arabisch von rechts nach links.

> Kein Konto, kein Relais-Server: Modellanfragen gehen direkt von deinem Rechner an den Anbieter, den du eingerichtet hast.

## Herunterladen und starten

**Installer**: Den Windows-Installer (Windows 10 / 11, x64) findest du unter [Releases](../../releases).

**Aus dem Quellcode** (Node.js 20 oder neuer):

```bash
npm install
npm run dev      # Entwicklungsmodus
npm run build    # Main, Preload und Renderer bauen
npm run dist     # Windows-Installer erzeugen
```

Weitere Skripte stehen in [package.json](../../package.json), Packaging und Prüfschritte in [docs/SMOKE.md](../SMOKE.md).

## Lizenz

Die Community Edition erscheint unter **AGPL-3.0-only**, der vollständige Text steht in [LICENSE](../../LICENSE). Du darfst sie frei nutzen, ändern und weitergeben; wer eine geänderte Fassung über ein Netzwerk anbietet, muss den zugehörigen Quellcode ebenfalls unter der AGPL veröffentlichen.

Die Enterprise Edition ist ein separates kostenpflichtiges Funktionspaket unter **kommerzieller Lizenz** ohne Quellcode. Der Umfang der Community Edition bleibt davon unberührt.

Fragen zu kommerzieller Lizenzierung, Markennutzung oder Partnerschaften gehen an die Maintainer.

Vor einem Beitrag bitte [CONTRIBUTING.md](../../CONTRIBUTING.md) lesen und [CLA.md](../../CLA.md) unterzeichnen. Die Nutzung von Name und Symbol ist in [TRADEMARK.md](../../TRADEMARK.md) geregelt, Drittanbieter-Komponenten in [NOTICE.md](../../NOTICE.md).

## Mitwirken

- Probleme oder Ideen als Issue melden, mit Version und Schritten zum Nachstellen
- Repository forken, auf einem Branch arbeiten und einen Pull Request stellen
- Beim ersten Beitrag die CLA unterzeichnen; der Ablauf steht in CONTRIBUTING.md
- Vor dem Absenden `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` und `npm test` ausführen

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Mehrere KI-Modelle. Ein Team. Eine Antwort.</sub></p>

</div>
