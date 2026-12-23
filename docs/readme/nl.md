<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="App-pictogram van Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Meerdere AI-modellen. Eén team. Eén antwoord.</strong></p>

<p>Zet je modellen in één groepschat: geef elk een rol en een naam, laat ze samenwerken als collega's en laat een secretaresse er één antwoord van maken. Je gegevens en sleutels blijven bij jou.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Licentie: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Gegevens: lokaal eerst" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Platform: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Runtime: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Interfacetalen: 19, inclusief rechts naar links" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <strong>Nederlands</strong>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Wat het is

Marl Nest is een desktopapplicatie voor Windows. Je koppelt de modellen die je al gebruikt, maakt er leden voor aan — één model kan op verschillende rollen meerdere personen spelen — en richt daarna teamgroepen in met een aangewezen secretaresse.

- **Persoonlijk gesprek**: praat op elk moment met één model; antwoord met een geciteerd bericht en het citaat gaat mee in de context van het model.
- **Teamgroepen**: zonder @ spreken alle leden om de beurt; met @ antwoordt alleen het genoemde lid. Uitbestede taken komen op het takenbord en de secretaresse vat het resultaat samen.
- **Leden en rollen**: ingebouwde rolpresets en eigen rollen; elk lid heeft een eigen prompt, geheugen en vaardigheden.
- **Modelkoppelingen**: presets voor OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok en Ollama, plus elk OpenAI-compatibel endpoint; prijs en contextvenster per model instelbaar.
- **Bijlagen en vaardigheden**: stuur bestanden, afbeeldingen en video's vanuit elk gesprek; leden kunnen vaardigheidspakketten krijgen (`SKILL.md` plus referentiebestanden). Importeren vraagt een risicobevestiging en scripts worden nooit uitgevoerd.
- **Geheugen en geplande taken**: leden onthouden wat je ze hebt verteld; een geplande taak plaatst op tijd een bericht in het gekozen gesprek en waarschuwt voor tokenverbruik voordat hij wordt aangemaakt of ingeschakeld.
- **Dashboard en limieten**: tokens, kosten, latentie en taakvolume als grafieken; stel gebruikslimieten in met bevestiging bij 10% rest en een harde stop vlak voor de limiet.
- **Zwevend venster**: een klein venster dat altijd bovenop blijft toont het huidige verbruik en de rest, en laat je een gesprek kiezen, een lid met @ noemen en een bericht sturen.
- **Lokaal eerst**: gesprekken en verbruik staan in een lokale SQLite-database; API-sleutels worden versleuteld met de beveiligde opslag van het systeem, blijven in het hoofdproces en zijn op het scherm alleen als laatste tekens zichtbaar; licht en donker thema en 19 interfacetalen, inclusief Arabisch van rechts naar links.

> Geen account, geen relay-server: modelverzoeken gaan rechtstreeks van je computer naar de provider die je hebt ingesteld.

## Downloaden en starten

**Installatieprogramma**: haal het Windows-installatieprogramma (Windows 10 / 11, x64) op in [Releases](../../releases).

**Vanuit de broncode** (Node.js 20 of nieuwer):

```bash
npm install
npm run dev      # ontwikkelmodus
npm run build    # main, preload en renderer bouwen
npm run dist     # Windows-installatieprogramma maken
```

Overige scripts staan in [package.json](../../package.json); verpakken en controles in [docs/SMOKE.md](../SMOKE.md).

## Licentie

De Community Edition verschijnt onder **AGPL-3.0-only**; de volledige tekst staat in [LICENSE](../../LICENSE). Je mag ze vrij gebruiken, wijzigen en verspreiden; bied je een gewijzigde versie via een netwerk aan anderen aan, dan moet je de bijbehorende broncode ook onder AGPL publiceren.

De Enterprise Edition is een aparte betaalde functieset onder een **commerciële licentie** zonder broncode. Wat de Community Edition omvat blijft daarmee ongewijzigd.

Voor commerciële licenties, merkgebruik of samenwerking kun je de beheerders benaderen.

Lees [CONTRIBUTING.md](../../CONTRIBUTING.md) en onderteken [CLA.md](../../CLA.md) voordat je bijdraagt. Het gebruik van de naam en het pictogram Marl Nest staat in [TRADEMARK.md](../../TRADEMARK.md), externe componenten in [NOTICE.md](../../NOTICE.md).

## Bijdragen

- Meld problemen of ideeën in een Issue, met de versie en stappen om het te reproduceren
- Fork de repository, werk op een branch en dien een Pull Request in
- Voor een eerste bijdrage onderteken je de CLA; de werkwijze staat in CONTRIBUTING.md
- Voer voor het indienen `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` en `npm test` uit

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Meerdere AI-modellen. Eén team. Eén antwoord.</sub></p>

</div>
