<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Icono de la aplicación Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Varios modelos de IA. Un equipo. Una respuesta.</strong></p>

<p>Reúne tus modelos en un solo grupo: dale a cada uno un rol y un nombre, que colaboren como colegas y que una secretaria lo convierta en una sola respuesta. Tus datos y claves se quedan contigo.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Licencia: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Datos: primero en local" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Plataforma: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Entorno: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Idiomas de la interfaz: 19, incluido de derecha a izquierda" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <strong>Español</strong> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Qué es

Marl Nest es una aplicación de escritorio para Windows. Conectas los modelos que ya usas, creas miembros para ellos —un mismo modelo puede interpretar a varias personas en distintos roles—, formas grupos de equipo y nombras a una secretaria.

- **Chat individual**: habla con cualquier modelo en cualquier momento; puedes citar un mensaje al responder y la cita entra en el contexto del modelo.
- **Grupos de equipo**: sin @, todos los miembros hablan por turnos; con @, solo responde el miembro mencionado. Las tareas encargadas van al tablero de tareas y la secretaria resume el resultado.
- **Miembros y roles**: roles predefinidos y personalizados; cada miembro tiene su propio prompt, memoria y habilidades.
- **Acceso a modelos**: preajustes para OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok y Ollama, además de cualquier endpoint compatible con OpenAI; precio y ventana de contexto configurables por modelo.
- **Adjuntos y habilidades**: envía archivos, imágenes y vídeos desde cualquier conversación; un miembro puede montar paquetes de habilidades (`SKILL.md` y archivos de referencia). Importarlos exige confirmar el riesgo y los scripts nunca se ejecutan.
- **Memoria y tareas programadas**: los miembros recuerdan lo que les dijiste; una tarea programada escribe a su hora en la conversación elegida y avisa del consumo de tokens antes de crearse o activarse.
- **Panel y límites**: tokens, coste, latencia y volumen de tareas en gráficas; límites de uso con confirmación al 10 % restante y parada en seco al acercarse al límite.
- **Ventana flotante**: una ventana mini siempre visible muestra el uso actual y lo que queda, y permite elegir conversación, mencionar con @ y enviar mensajes.
- **Primero en local**: conversaciones y uso se guardan en un SQLite local; las claves API se cifran con el almacenamiento seguro del sistema, se quedan en el proceso principal y solo se muestran los últimos caracteres; temas claro y oscuro, y 19 idiomas de interfaz, incluido el árabe de derecha a izquierda.

> Sin cuenta y sin servidor intermedio: las peticiones salen de tu equipo directamente al proveedor que configures.

## Descargar y ejecutar

**Instalador**: descarga el instalador de Windows (Windows 10 / 11, x64) desde [Releases](../../releases).

**Desde el código fuente** (Node.js 20 o posterior):

```bash
npm install
npm run dev      # modo desarrollo
npm run build    # compilar main, preload y renderer
npm run dist     # generar el instalador de Windows
```

Los demás scripts están en [package.json](../../package.json); el empaquetado y las comprobaciones, en [docs/SMOKE.md](../SMOKE.md).

## Licencia

La edición comunitaria se publica bajo **AGPL-3.0-only**; el texto completo está en [LICENSE](../../LICENSE). Puedes usarla, modificarla y redistribuirla con libertad; si la modificas y la ofreces a otros por red, debes publicar también el código fuente correspondiente bajo AGPL.

La edición Enterprise es un conjunto de funciones de pago aparte, bajo **licencia comercial** y sin publicar el código fuente. No cambia lo que incluye la edición comunitaria.

Para licencias comerciales, uso de marca u otras colaboraciones, contacta con los mantenedores.

Antes de contribuir, lee [CONTRIBUTING.md](../../CONTRIBUTING.md) y firma [CLA.md](../../CLA.md). El uso del nombre e icono de Marl Nest se rige por [TRADEMARK.md](../../TRADEMARK.md) y los componentes de terceros por [NOTICE.md](../../NOTICE.md).

## Contribuir

- Abre un Issue para reportar problemas o proponer ideas, con la versión y los pasos para reproducir
- Haz un fork, trabaja en una rama y envía una Pull Request
- La primera contribución requiere firmar la CLA; el proceso está en CONTRIBUTING.md
- Antes de enviar, ejecuta `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` y `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Varios modelos de IA. Un equipo. Una respuesta.</sub></p>

</div>
