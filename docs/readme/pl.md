<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Ikona aplikacji Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Wiele modeli AI. Jeden zespół. Jedna odpowiedź.</strong></p>

<p>Zbierz swoje modele w jednym czacie grupowym: nadaj każdemu rolę i imię, niech współpracują jak koledzy, a sekretarka złoży to w jedną odpowiedź. Dane i klucze zostają u Ciebie.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Licencja: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Dane: najpierw lokalnie" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Platforma: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Środowisko: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Języki interfejsu: 19, w tym pisane od prawej do lewej" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <strong>Polski</strong> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Co to jest

Marl Nest to aplikacja desktopowa dla Windows. Podłączasz modele, których już używasz, tworzysz dla nich członków — jeden model może grać kilka osób na różnych stanowiskach — a potem zakładasz grupy zespołowe i wyznaczasz sekretarkę.

- **Czat indywidualny**: w każdej chwili rozmawiaj z jednym modelem; odpowiedz, cytując wiadomość, a cytat trafi do kontekstu modelu.
- **Grupy zespołowe**: bez @ wszyscy członkowie mówią po kolei; z @ odpowiada tylko wskazany członek. Przydzielone zadania trafiają na tablicę zadań, a sekretarka podsumowuje wynik.
- **Członkowie i role**: gotowe szablony ról i role własne; każdy członek ma własny prompt, pamięć i umiejętności.
- **Połączenia z modelami**: presety OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok i Ollama oraz dowolny punkt końcowy zgodny z OpenAI; cenę i okno kontekstu ustawisz dla każdego modelu.
- **Załączniki i umiejętności**: wysyłaj pliki, obrazy i wideo z każdego czatu; członkowi można przypiąć pakiety umiejętności (`SKILL.md` i pliki referencyjne). Import wymaga potwierdzenia ryzyka, a skrypty nigdy nie są uruchamiane.
- **Pamięć i zadania zaplanowane**: członkowie pamiętają, co im powiedziałeś; zadanie zaplanowane pisze o wyznaczonej porze do wybranego czatu i przed utworzeniem lub włączeniem ostrzega o zużyciu tokenów.
- **Panel i limity**: tokeny, koszt, opóźnienie i liczba zadań na wykresach; limity zużycia z potwierdzeniem przy 10% zapasu i twardym zatrzymaniem blisko limitu.
- **Okno pływające**: małe okno zawsze na wierzchu pokazuje bieżące zużycie i pozostały zapas, a także pozwala wybrać czat, wspomnieć członka przez @ i wysłać wiadomość.
- **Najpierw lokalnie**: rozmowy i zużycie leżą w lokalnej bazie SQLite; klucze API są szyfrowane systemowym magazynem bezpieczeństwa, zostają w procesie głównym i widać z nich tylko ostatnie znaki; motyw jasny i ciemny oraz 19 języków interfejsu, w tym arabski od prawej do lewej.

> Bez konta i bez serwera pośredniczącego: zapytania do modeli idą z Twojego komputera prosto do skonfigurowanego dostawcy.

## Pobierz i uruchom

**Instalator**: pobierz instalator dla Windows (Windows 10 / 11, x64) z sekcji [Releases](../../releases).

**Ze źródeł** (Node.js 20 lub nowszy):

```bash
npm install
npm run dev      # tryb programowania
npm run build    # zbuduj main, preload i renderer
npm run dist     # wygeneruj instalator Windows
```

Pozostałe skrypty są w [package.json](../../package.json); pakowanie i sprawdzenia w [docs/SMOKE.md](../SMOKE.md).

## Licencja

Community Edition jest udostępniane na licencji **AGPL-3.0-only**; pełna treść w [LICENSE](../../LICENSE). Możesz go swobodnie używać, zmieniać i rozpowszechniać; jeśli po zmianach udostępniasz je innym przez sieć, musisz opublikować odpowiedni kod źródłowy również na AGPL.

Enterprise Edition to osobny płatny zestaw funkcji, dostarczany na **licencji komercyjnej** bez publikacji kodu źródłowego. Nie zmienia zakresu Community Edition.

W sprawie licencji komercyjnej, używania znaku towarowego lub współpracy skontaktuj się z opiekunami projektu.

Przed wniesieniem wkładu przeczytaj [CONTRIBUTING.md](../../CONTRIBUTING.md) i podpisz [CLA.md](../../CLA.md). Zasady używania nazwy i ikony Marl Nest opisuje [TRADEMARK.md](../../TRADEMARK.md), a komponenty zewnętrzne [NOTICE.md](../../NOTICE.md).

## Współpraca

- Zgłaszaj problemy i pomysły w Issue, podając wersję i kroki odtworzenia
- Zrób fork repozytorium, pracuj na gałęzi i wyślij Pull Request
- Przy pierwszym wkładzie podpisz CLA; procedura jest w CONTRIBUTING.md
- Przed wysłaniem uruchom `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` i `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Wiele modeli AI. Jeden zespół. Jedna odpowiedź.</sub></p>

</div>
