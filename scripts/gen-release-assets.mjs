#!/usr/bin/env node
/**
 * gen-release-assets
 * Builds the GitHub Release artwork and the 19-language release notes body.
 *   - assets/release/banner.svg          orbit hero banner (880x250)
 *   - assets/release/badge-*.svg         VERSION / SIZE / LICENSE / LANGUAGES pills
 *   - assets/release/button-download.svg single download CTA
 *   - docs/release-notes.md              GitHub Release body, all 19 UI locales
 *
 * There is exactly one installer; localisation applies to the notes only.
 * Widths are estimated from the label text so pills hug their labels without a
 * rasteriser. Missing glyph widths are deliberately generous.
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = join(ROOT, 'assets', 'release')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const VERSION = pkg.version
const TAG = `v${VERSION}`
const EXE = `Marl-Nest-Setup-${TAG}.exe`
const REPO = 'WuYu-Cjx/MarlNest'
const RAW = `https://raw.githubusercontent.com/${REPO}/main/assets/release`
const README_RAW = `https://raw.githubusercontent.com/${REPO}/main/assets/readme`
const DOWNLOAD = `https://github.com/${REPO}/releases/download/${TAG}/${EXE}`
const SHA256 = '2acdfdad3ea4bbeed32b6dc974a2fe86b109bd2dcdf55a47c5fed2fbf01a8a53'
const SIZE_MB = '257'

const FONT =
  "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'Noto Sans', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans', 'Malgun Gothic', 'Noto Sans Arabic', 'Noto Sans Devanagari', 'Leelawadee UI', 'Noto Sans Thai', 'Noto Sans', Arial, sans-serif"

/* Launch art direction: deep navy surface, one cyan accent, generous tracking.
   Contrast: #ECF5FC on #081524 = 16.4:1, #86A9C0 on #081524 = 7.2:1,
   #04202E on #5AD7F2 = 9.1:1. */

const BADGES = [
  { file: 'badge-version.svg', label: 'VERSION', value: VERSION },
  { file: 'badge-size.svg', label: 'SIZE', value: `${SIZE_MB} MB` },
  { file: 'badge-license.svg', label: 'LICENSE', value: 'AGPL-3.0-only' },
  { file: 'badge-languages.svg', label: 'LANGUAGES', value: '19 + RTL' },
]

function estimate(text, size, weight = 400, tracking = 0) {
  let units = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (cp >= 0x0300 && cp <= 0x036f) continue
    if (cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e)) continue
    if (cp >= 0x0900 && cp <= 0x0903) continue
    if (cp >= 0x093a && cp <= 0x094f) continue
    if (cp >= 0x0951 && cp <= 0x0957) continue
    if (cp >= 0x0962 && cp <= 0x0963) continue
    if (cp >= 0x064b && cp <= 0x065f) continue
    if (cp >= 0x3000 && cp <= 0x30ff) units += 1
    else if (cp >= 0x4e00 && cp <= 0x9fff) units += 1
    else if (cp >= 0xac00 && cp <= 0xd7af) units += 1
    else if (cp >= 0x0600 && cp <= 0x06ff) units += 0.52
    else if (cp >= 0x0900 && cp <= 0x097f) units += 0.6
    else if (cp >= 0x0e00 && cp <= 0x0e7f) units += 0.62
    else if (ch === ' ') units += 0.28
    else if (/[iljtfrI.,;:'!|]/.test(ch)) units += 0.3
    else if (/[A-Z]/.test(ch)) units += 0.64
    else if (/[a-z]/.test(ch)) units += 0.53
    else if (/[0-9]/.test(ch)) units += 0.58
    else if (/[\-()\/]/.test(ch)) units += 0.38
    else units += 0.58
  }
  const bold = weight >= 600 ? 1.03 : 1
  return units * size * bold + tracking * [...text].length
}

function buildBadge({ file, label, value }) {
  const H = 26
  const LABEL_SIZE = 9
  const VALUE_SIZE = 10.5
  const LABEL_TRACK = 1.1
  const PAD_L = 12
  const DOT_R = 2.5
  const GAP_DOT_TEXT = 7
  const GAP_LABEL_VALUE = 9
  const PAD_R = 14
  const labelW = estimate(label, LABEL_SIZE, 600, LABEL_TRACK)
  const valueW = estimate(value, VALUE_SIZE, 600, 0)
  const labelX = PAD_L + DOT_R * 2 + GAP_DOT_TEXT
  const dividerX = labelX + labelW + GAP_LABEL_VALUE / 2
  const valueX = dividerX + GAP_LABEL_VALUE / 2
  const width = Math.ceil(valueX + valueW + PAD_R)
  const baseline = 16.9
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" role="img" aria-label="${label}: ${value}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0E2438"/>
      <stop offset="1" stop-color="#081524"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${H - 1}" rx="7" fill="url(#bg)" stroke="#1D4159" stroke-width="1"/>
  <rect x="8" y="1" width="${width - 16}" height="1" rx="0.5" fill="#FFFFFF" opacity="0.06"/>
  <circle cx="${PAD_L + DOT_R}" cy="${H / 2}" r="${DOT_R}" fill="#5AD7F2"/>
  <circle cx="${PAD_L + DOT_R}" cy="${H / 2}" r="5.5" fill="#5AD7F2" opacity="0.14"/>
  <text x="${labelX}" y="${baseline}" font-family="${FONT}" font-size="${LABEL_SIZE}" font-weight="600" letter-spacing="${LABEL_TRACK}" fill="#86A9C0">${label}</text>
  <line x1="${dividerX}" y1="8" x2="${dividerX}" y2="${H - 8}" stroke="#1D4159" stroke-width="1"/>
  <text x="${valueX}" y="${baseline}" font-family="${FONT}" font-size="${VALUE_SIZE}" font-weight="600" fill="#ECF5FC">${value}</text>
</svg>
`
  writeFileSync(join(OUT, file), svg, 'utf8')
  return { file, width }
}

/** App icon's three-member constellation, redrawn flat. */
function buildBanner() {
  const W = 880
  const H = 250
  const cx = 122
  const cy = 125
  const node = (x, y, r = 4.4) =>
    `<circle cx="${x}" cy="${y}" r="10" fill="#5AD7F2" opacity="0.12"/>` +
    `<circle cx="${x}" cy="${y}" r="${r}" fill="#0A1C2D" stroke="#5AD7F2" stroke-width="1.8"/>` +
    `<circle cx="${x}" cy="${y}" r="1.5" fill="#B9F1FD"/>`
  const chevron = (x, y) =>
    `<path d="M${x - 3} ${y}h6M${x} ${y - 3}v6" stroke="#5AD7F2" stroke-width="1.2" opacity="0.55"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Marl Nest ${VERSION} release">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0F273D"/>
      <stop offset="1" stop-color="#06111D"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#5AD7F2" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#5AD7F2" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7BE4FA"/>
      <stop offset="1" stop-color="#48C7E8"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#5AD7F2" stop-opacity="0"/>
      <stop offset="0.5" stop-color="#5AD7F2" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#5AD7F2" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <rect x="0" y="0" width="${W}" height="${H}" rx="18" fill="url(#bg)"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="17.5" fill="none" stroke="#1D4159"/>
  <rect x="24" y="1" width="${W - 48}" height="1" fill="#FFFFFF" opacity="0.06"/>

  <circle cx="${cx}" cy="${cy}" r="170" fill="url(#glow)"/>
  <circle cx="${W - 40}" cy="10" r="190" fill="none" stroke="#1D4159" opacity="0.5"/>
  <circle cx="${W - 40}" cy="10" r="132" fill="none" stroke="#1D4159" opacity="0.32"/>

  <g transform="rotate(-24 ${cx} ${cy})">
    <ellipse cx="${cx}" cy="${cy}" rx="72" ry="26" fill="none" stroke="#2C7C99" stroke-width="1" opacity="0.85"/>
  </g>
  <g transform="rotate(28 ${cx} ${cy})">
    <ellipse cx="${cx}" cy="${cy}" rx="72" ry="26" fill="none" stroke="#245F78" stroke-width="1" opacity="0.75"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="40" fill="none" stroke="#1D4159" stroke-width="1" opacity="0.55"/>
  <circle cx="${cx}" cy="${cy}" r="20" fill="#5AD7F2" opacity="0.1"/>
  <circle cx="${cx}" cy="${cy}" r="10" fill="#5AD7F2" opacity="0.24"/>
  <circle cx="${cx}" cy="${cy}" r="4.2" fill="#D6F7FE"/>
  ${node(184, 96, 4.6)}${node(58, 154, 4.4)}${node(183, 158, 4.2)}
  ${chevron(206, 62)}${chevron(40, 194)}${chevron(74, 66)}

  <line x1="244" y1="56" x2="244" y2="194" stroke="#1D4159"/>

  <text x="276" y="86" font-family="${FONT}" font-size="10.5" font-weight="600" letter-spacing="3.4" fill="#5AD7F2">RELEASE NOTES</text>
  <text x="276" y="142" font-family="${FONT}" font-size="48" font-weight="700" letter-spacing="-0.6" fill="#ECF5FC">Marl Nest</text>

  <rect x="276" y="164" width="80" height="30" rx="15" fill="url(#pill)"/>
  <text x="316" y="184" text-anchor="middle" font-family="${FONT}" font-size="13.5" font-weight="700" fill="#04202E">${VERSION}</text>

  <rect x="368" y="164.5" width="186" height="29" rx="14.5" fill="#0A1B2B" stroke="#1D4159"/>
  <text x="461" y="184" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="600" fill="#86A9C0">Windows 10 / 11 · x64</text>

  <rect x="566" y="164.5" width="132" height="29" rx="14.5" fill="#0A1B2B" stroke="#1D4159"/>
  <text x="632" y="184" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="600" fill="#86A9C0">19 LANGUAGES</text>

  <rect x="276" y="230" width="320" height="1" fill="url(#edge)" opacity="0.6"/>
</svg>
`
  writeFileSync(join(OUT, 'banner.svg'), svg, 'utf8')
}

function buildButton() {
  const label = 'Download Installer'
  const H = 48
  const SIZE = 15.5
  const textW = estimate(label, SIZE, 600, 0)
  const W = Math.max(236, Math.ceil(62 + textW * 1.04 + 28))
  const ICON = 0.78
  const arrow = (x, y) =>
    `<g transform="translate(${x - 12 * ICON} ${y - 12 * ICON}) scale(${ICON})" fill="none" stroke="#04202E" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 19.5h15"/></g>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
  <defs>
    <linearGradient id="btn" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#78E3FA"/>
      <stop offset="1" stop-color="#45C6E6"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="url(#btn)"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="11" fill="none" stroke="#A9EEFC" stroke-opacity="0.55"/>
  <rect x="14" y="1.5" width="${W - 28}" height="1" rx="0.5" fill="#FFFFFF" opacity="0.35"/>
  ${arrow(30, H / 2)}
  <text x="${(W + 36) / 2}" y="28.4" text-anchor="middle" font-family="${FONT}" font-size="${SIZE}" font-weight="600" fill="#04202E">${label}</text>
</svg>
`
  writeFileSync(join(OUT, 'button-download.svg'), svg, 'utf8')
  return { W }
}

const COPY = [
  {
    code: 'zh-CN', name: '简体中文',
    tagline: '多个 AI 模型，一个团队，一份答案。',
    intro: '单个 Windows 安装包，内置 19 种界面语言（含阿拉伯语从右到左排版）。首次启动时选择语言，也可在设置中随时切换。',
    privacy: '无需账号；会话与用量保存在本机 SQLite，API Key 由系统加密、仅留主进程。',
    install: '双击安装包按提示完成安装，首次启动选择界面语言。',
    download: '下载 Windows 安装包',
    readme: '完整功能说明',
    sha: 'SHA-256 校验值', license: '开源许可', notes: '正式版发布',
  },
  {
    code: 'zh-TW', name: '繁體中文',
    tagline: '多個 AI 模型，一個團隊，一份答案。',
    intro: '單一 Windows 安裝包，內建 19 種介面語言（含阿拉伯語由右至左排版）。首次啟動時選擇語言，也可在設定中隨時切換。',
    privacy: '無需帳號；對話與用量保存在本機 SQLite，API Key 由系統加密、僅留主程序。',
    install: '雙擊安裝包並依提示完成安裝，首次啟動時選擇介面語言。',
    download: '下載 Windows 安裝包',
    readme: '完整功能說明',
    sha: 'SHA-256 校驗值', license: '開源授權', notes: '正式版發布',
  },
  {
    code: 'en', name: 'English',
    tagline: 'Many AI models. One team. One answer.',
    intro: 'A single Windows installer with 19 built-in interface languages, including right-to-left Arabic. Choose your language on first launch or switch anytime in Settings.',
    privacy: 'No account required. Chats and usage stay in local SQLite; API keys are encrypted by the OS and kept in the main process only.',
    install: 'Run the installer and follow the prompts, then pick your language on first launch.',
    download: 'Download Windows installer',
    readme: 'Full feature guide',
    sha: 'SHA-256 checksum', license: 'Open-source license', notes: 'Stable release',
  },
  {
    code: 'ja', name: '日本語',
    tagline: '複数の AI モデル、ひとつのチーム、ひとつの回答。',
    intro: '1 つの Windows インストーラーに 19 言語の UI を内蔵（アラビア語の右から左へ配置を含む）。初回起動時に言語を選び、設定からいつでも変更できます。',
    privacy: 'アカウント不要。会話と利用量はローカル SQLite に保存され、API キーは OS の暗号化で保護されメインプロセスのみに保持されます。',
    install: 'インストーラーを実行して画面の指示に従い、初回起動時に言語を選択してください。',
    download: 'Windows インストーラーをダウンロード',
    readme: '機能の詳細',
    sha: 'SHA-256 チェックサム', license: 'オープンソースライセンス', notes: '正式リリース',
  },
  {
    code: 'ko', name: '한국어',
    tagline: '여러 AI 모델, 하나의 팀, 하나의 답변.',
    intro: '단일 Windows 설치 파일에 19개 인터페이스 언어를 내장했습니다(아랍어 오른쪽에서 왼쪽 레이아웃 포함). 첫 실행 시 언어를 선택하고 설정에서 언제든 바꿀 수 있습니다.',
    privacy: '계정이 필요 없습니다. 대화와 사용량은 로컬 SQLite에 저장되며 API 키는 운영 체제로 암호화되어 메인 프로세스에만 유지됩니다.',
    install: '설치 파일을 실행하고 안내에 따라 설치한 뒤 첫 실행 시 언어를 선택하세요.',
    download: 'Windows 설치 파일 다운로드',
    readme: '전체 기능 안내',
    sha: 'SHA-256 체크섬', license: '오픈 소스 라이선스', notes: '정식 릴리스',
  },
  {
    code: 'de', name: 'Deutsch',
    tagline: 'Viele KI-Modelle. Ein Team. Eine Antwort.',
    intro: 'Ein einzelnes Windows-Installationsprogramm mit 19 integrierten Oberflächensprachen, einschließlich Arabisch mit Rechts-nach-Links-Layout. Sprache beim ersten Start wählen oder jederzeit in den Einstellungen ändern.',
    privacy: 'Kein Konto nötig. Unterhaltungen und Nutzungsdaten bleiben in lokaler SQLite; API-Schlüssel werden vom Betriebssystem verschlüsselt und nur im Hauptprozess gehalten.',
    install: 'Installer starten, den Anweisungen folgen und beim ersten Start die Sprache wählen.',
    download: 'Windows-Installer herunterladen',
    readme: 'Vollständige Funktionsübersicht',
    sha: 'SHA-256-Prüfsumme', license: 'Open-Source-Lizenz', notes: 'Stabile Veröffentlichung',
  },
  {
    code: 'fr', name: 'Français',
    tagline: "Plusieurs modèles d'IA. Une équipe. Une réponse.",
    intro: "Un seul installateur Windows intègre 19 langues d'interface, dont l'arabe en disposition de droite à gauche. Choisissez la langue au premier lancement ou modifiez-la à tout moment dans les paramètres.",
    privacy: "Aucun compte requis. Les conversations et l'usage restent dans une base SQLite locale ; les clés API sont chiffrées par le système et conservées uniquement dans le processus principal.",
    install: "Lancez l'installateur, suivez les instructions, puis choisissez la langue au premier démarrage.",
    download: "Télécharger l'installateur Windows",
    readme: 'Guide complet des fonctionnalités',
    sha: 'Somme de contrôle SHA-256', license: 'Licence open source', notes: 'Version stable',
  },
  {
    code: 'es', name: 'Español',
    tagline: 'Muchos modelos de IA. Un equipo. Una respuesta.',
    intro: 'Un único instalador de Windows con 19 idiomas de interfaz integrados, incluido el árabe con diseño de derecha a izquierda. Elige el idioma al iniciar por primera vez o cámbialo cuando quieras en Ajustes.',
    privacy: 'Sin cuenta. Las conversaciones y el uso se guardan en SQLite local; las claves API se cifran con el sistema y permanecen solo en el proceso principal.',
    install: 'Ejecuta el instalador, sigue las instrucciones y selecciona el idioma en el primer inicio.',
    download: 'Descargar instalador de Windows',
    readme: 'Guía completa de funciones',
    sha: 'Suma de comprobación SHA-256', license: 'Licencia de código abierto', notes: 'Versión estable',
  },
  {
    code: 'pt-BR', name: 'Português (Brasil)',
    tagline: 'Vários modelos de IA. Uma equipe. Uma resposta.',
    intro: 'Um único instalador para Windows com 19 idiomas de interface embutidos, incluindo árabe com layout da direita para a esquerda. Escolha o idioma na primeira execução ou altere quando quiser nas configurações.',
    privacy: 'Sem conta. Conversas e uso ficam em SQLite local; as chaves de API são criptografadas pelo sistema e permanecem apenas no processo principal.',
    install: 'Execute o instalador, siga as instruções e escolha o idioma na primeira inicialização.',
    download: 'Baixar instalador do Windows',
    readme: 'Guia completo de recursos',
    sha: 'Soma de verificação SHA-256', license: 'Licença de código aberto', notes: 'Versão estável',
  },
  {
    code: 'it', name: 'Italiano',
    tagline: "Molti modelli di IA. Un team. Una risposta.",
    intro: "Un solo programma di installazione Windows con 19 lingue dell'interfaccia integrate, incluso l'arabo con layout da destra a sinistra. Scegli la lingua al primo avvio o cambiala in qualsiasi momento nelle impostazioni.",
    privacy: 'Nessun account. Chat e utilizzo restano in SQLite locale; le chiavi API sono cifrate dal sistema e restano solo nel processo principale.',
    install: "Avvia l'installatore, segui le istruzioni e scegli la lingua al primo avvio.",
    download: "Scarica l'installatore Windows",
    readme: 'Guida completa alle funzioni',
    sha: 'Checksum SHA-256', license: 'Licenza open source', notes: 'Versione stabile',
  },
  {
    code: 'ru', name: 'Русский',
    tagline: 'Много ИИ-моделей. Одна команда. Один ответ.',
    intro: 'Единый установщик для Windows с 19 встроенными языками интерфейса, включая арабский с направлением справа налево. Язык выбирается при первом запуске и меняется в настройках.',
    privacy: 'Аккаунт не нужен. Диалоги и статистика хранятся в локальной SQLite; ключи API шифруются системой и остаются только в основном процессе.',
    install: 'Запустите установщик, следуйте инструкциям и выберите язык при первом запуске.',
    download: 'Скачать установщик Windows',
    readme: 'Полное описание возможностей',
    sha: 'Контрольная сумма SHA-256', license: 'Лицензия с открытым кодом', notes: 'Стабильный выпуск',
  },
  {
    code: 'ar', name: 'العربية',
    tagline: 'نماذج ذكاء اصطناعي كثيرة. فريق واحد. إجابة واحدة.',
    intro: 'مثبّت Windows واحد يضم 19 لغة للواجهة، بما فيها العربية باتجاه من اليمين إلى اليسار. اختر اللغة عند التشغيل الأول أو غيّرها في الإعدادات في أي وقت.',
    privacy: 'لا حاجة إلى حساب. تبقى المحادثات وبيانات الاستخدام في قاعدة SQLite محلية، وتُشفّر مفاتيح API بواسطة النظام ولا تُحفظ إلا في العملية الرئيسية.',
    install: 'شغّل المثبّت واتبع التعليمات، ثم اختر اللغة عند التشغيل الأول.',
    download: 'تنزيل مثبّت Windows',
    readme: 'دليل الميزات الكامل',
    sha: 'مجموع التحقق SHA-256', license: 'ترخيص مفتوح المصدر', notes: 'إصدار مستقر',
    rtl: true,
  },
  {
    code: 'hi', name: 'हिन्दी',
    tagline: 'कई AI मॉडल। एक टीम। एक उत्तर।',
    intro: 'एक ही Windows इंस्टॉलर में 19 इंटरफ़ेस भाषाएँ शामिल हैं, जिनमें दाएँ से बाएँ अरबी लेआउट भी है। पहले लॉन्च पर भाषा चुनें या सेटिंग्स में कभी भी बदलें।',
    privacy: 'खाते की आवश्यकता नहीं। बातचीत और उपयोग स्थानीय SQLite में रहते हैं; API कुंजियाँ सिस्टम द्वारा एन्क्रिप्ट की जाती हैं और केवल मुख्य प्रक्रिया में रहती हैं।',
    install: 'इंस्टॉलर चलाएँ, निर्देशों का पालन करें और पहले लॉन्च पर भाषा चुनें।',
    download: 'Windows इंस्टॉलर डाउनलोड करें',
    readme: 'पूर्ण सुविधा गाइड',
    sha: 'SHA-256 चेकसम', license: 'ओपन सोर्स लाइसेंस', notes: 'स्थिर संस्करण',
  },
  {
    code: 'id', name: 'Bahasa Indonesia',
    tagline: 'Banyak model AI. Satu tim. Satu jawaban.',
    intro: 'Satu installer Windows dengan 19 bahasa antarmuka bawaan, termasuk Arab dengan tata letak kanan-ke-kiri. Pilih bahasa saat pertama kali dibuka atau ubah kapan saja di Pengaturan.',
    privacy: 'Tidak perlu akun. Percakapan dan penggunaan tersimpan di SQLite lokal; kunci API dienkripsi oleh sistem dan hanya berada di proses utama.',
    install: 'Jalankan installer, ikuti petunjuk, lalu pilih bahasa saat peluncuran pertama.',
    download: 'Unduh installer Windows',
    readme: 'Panduan fitur lengkap',
    sha: 'Checksum SHA-256', license: 'Lisensi sumber terbuka', notes: 'Rilis stabil',
  },
  {
    code: 'tr', name: 'Türkçe',
    tagline: 'Birçok AI modeli. Tek ekip. Tek yanıt.',
    intro: 'Arapçanın sağdan sola düzeni dahil 19 arayüz diliyle tek bir Windows kurulum dosyası. İlk açılışta dili seçin veya Ayarlar’dan istediğiniz zaman değiştirin.',
    privacy: 'Hesap gerekmez. Sohbetler ve kullanım verileri yerel SQLite’da kalır; API anahtarları işletim sistemi tarafından şifrelenir ve yalnızca ana süreçte tutulur.',
    install: 'Kurulum dosyasını çalıştırın, yönergeleri izleyin ve ilk açılışta dili seçin.',
    download: 'Windows kurulum dosyasını indir',
    readme: 'Tam özellik kılavuzu',
    sha: 'SHA-256 sağlama toplamı', license: 'Açık kaynak lisansı', notes: 'Kararlı sürüm',
  },
  {
    code: 'vi', name: 'Tiếng Việt',
    tagline: 'Nhiều mô hình AI. Một đội ngũ. Một câu trả lời.',
    intro: 'Một tệp cài đặt Windows duy nhất với 19 ngôn ngữ giao diện, gồm cả tiếng Ả Rập hiển thị từ phải sang trái. Chọn ngôn ngữ khi khởi chạy lần đầu hoặc đổi bất cứ lúc nào trong Cài đặt.',
    privacy: 'Không cần tài khoản. Hội thoại và mức sử dụng lưu trong SQLite cục bộ; khóa API được hệ thống mã hóa và chỉ giữ ở tiến trình chính.',
    install: 'Chạy tệp cài đặt, làm theo hướng dẫn rồi chọn ngôn ngữ ở lần khởi chạy đầu tiên.',
    download: 'Tải xuống tệp cài đặt Windows',
    readme: 'Hướng dẫn đầy đủ tính năng',
    sha: 'Mã kiểm tra SHA-256', license: 'Giấy phép mã nguồn mở', notes: 'Bản phát hành ổn định',
  },
  {
    code: 'th', name: 'ไทย',
    tagline: 'โมเดล AI หลายตัว ทีมเดียว คำตอบเดียว',
    intro: 'ติดตั้ง Windows เพียงไฟล์เดียว พร้อม 19 ภาษาของอินเทอร์เฟซ รวมถึงภาษาอาหรับแบบอ่านจากขวาไปซ้าย เลือกภาษาเมื่อเปิดครั้งแรกหรือเปลี่ยนได้ตลอดเวลาในตั้งค่า',
    privacy: 'ไม่ต้องมีบัญชี บทสนทนาและการใช้งานอยู่ใน SQLite บนเครื่อง คีย์ API ถูกเข้ารหัสโดยระบบและเก็บไว้ในโปรเซสหลักเท่านั้น',
    install: 'รันไฟล์ติดตั้ง ทำตามขั้นตอน แล้วเลือกภาษาเมื่อเปิดครั้งแรก',
    download: 'ดาวน์โหลดตัวติดตั้ง Windows',
    readme: 'คู่มือฟีเจอร์ทั้งหมด',
    sha: 'ค่าตรวจสอบ SHA-256', license: 'สัญญาอนุญาตโอเพนซอร์ส', notes: 'เวอร์ชันที่เสถียร',
  },
  {
    code: 'pl', name: 'Polski',
    tagline: 'Wiele modeli AI. Jeden zespół. Jedna odpowiedź.',
    intro: 'Jeden instalator Windows z 19 wbudowanymi językami interfejsu, w tym arabskim układem od prawej do lewej. Wybierz język przy pierwszym uruchomieniu lub zmień go w ustawieniach.',
    privacy: 'Bez konta. Rozmowy i zużycie pozostają w lokalnej bazie SQLite; klucze API są szyfrowane przez system i przechowywane wyłącznie w procesie głównym.',
    install: 'Uruchom instalator, postępuj według instrukcji i wybierz język przy pierwszym uruchomieniu.',
    download: 'Pobierz instalator Windows',
    readme: 'Pełny przewodnik funkcji',
    sha: 'Suma kontrolna SHA-256', license: 'Licencja open source', notes: 'Wydanie stabilne',
  },
  {
    code: 'nl', name: 'Nederlands',
    tagline: 'Veel AI-modellen. Eén team. Eén antwoord.',
    intro: 'Eén Windows-installatiebestand met 19 ingebouwde interfacetalen, waaronder Arabisch met rechts-naar-links-indeling. Kies bij de eerste start een taal of wijzig deze op elk moment in Instellingen.',
    privacy: 'Geen account nodig. Gesprekken en gebruik blijven in lokale SQLite; API-sleutels worden door het besturingssysteem versleuteld en alleen in het hoofdproces bewaard.',
    install: 'Start het installatiebestand, volg de aanwijzingen en kies bij de eerste start een taal.',
    download: 'Windows-installatiebestand downloaden',
    readme: 'Volledige functiegids',
    sha: 'SHA-256-controlesom', license: 'Open-sourcelicentie', notes: 'Stabiele uitgave',
  },
]

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildReleaseNotes() {
  // GitHub sanitises explicit HTML ids with a "user-content-" prefix and maps
  // plain #lang-... links to them, so keep the plain fragment in the nav.
  const nav = COPY.map((c, i) =>
    `${i === 0 ? '<strong>' : `<a href="#lang-${c.code}">`}${esc(c.name)}${i === 0 ? '</strong>' : '</a>'}`
  ).join(' · ')

  const badges = BADGES.map((b) =>
    `  <img src="${RAW}/${b.file}" height="26" alt="${esc(b.label)}: ${esc(b.value)}" />`
  ).join('\n')

  const sections = COPY.map((c) => {
    const readmeUrl = `https://github.com/${REPO}/blob/main/docs/readme/${c.code}.md`
    const anchor = `<a id="lang-${c.code}"></a>`
    if (c.rtl) {
      return `${anchor}
<div dir="rtl">

### ${esc(c.name)} · ${VERSION}

**${esc(c.tagline)}**

${esc(c.intro)}

- ${esc(c.privacy)}
- ${esc(c.install)}
- <a href="${DOWNLOAD}">${esc(c.download)}</a> (${EXE}, ${SIZE_MB} MB) · <a href="${readmeUrl}">${esc(c.readme)}</a>
- ${esc(c.sha)}: <code>${SHA256}</code> · ${esc(c.license)}: AGPL-3.0-only · ${esc(c.notes)}

</div>`
    }
    return `${anchor}
### ${esc(c.name)} · ${VERSION}

**${esc(c.tagline)}**

${esc(c.intro)}

- ${esc(c.privacy)}
- ${esc(c.install)}
- [${esc(c.download)}](${DOWNLOAD}) (${EXE}, ${SIZE_MB} MB) · [${esc(c.readme)}](${readmeUrl})
- ${esc(c.sha)}: \`${SHA256}\` · ${esc(c.license)}: AGPL-3.0-only · ${esc(c.notes)}`
  }).join('\n\n')

  const body = `<div align="center">

<img src="${RAW}/banner.svg" width="880" alt="Marl Nest ${VERSION}" />

<p>
${badges}
</p>

<p><a href="${DOWNLOAD}"><img src="${RAW}/button-download.svg" height="48" alt="Download Installer" /></a></p>

<p>${nav}</p>

<img src="${README_RAW}/rule.svg" width="420" alt="" />

</div>

${sections}

<div align="center">

<img src="${README_RAW}/rule.svg" width="260" alt="" />

<p><sub>Marl Nest ${VERSION} · 19 interface languages · AGPL-3.0-only</sub></p>

</div>
`
  writeFileSync(join(ROOT, 'docs', 'release-notes.md'), body, 'utf8')
  return body.length
}

function main() {
  mkdirSync(OUT, { recursive: true })
  buildBanner()
  for (const badge of BADGES) {
    const { file, width } = buildBadge(badge)
    console.log(`${file.padEnd(24)} ${width}px`)
  }
  const { W } = buildButton()
  console.log(`button-download.svg      ${W}px`)
  const len = buildReleaseNotes()
  console.log(`docs/release-notes.md    ${len} bytes, ${COPY.length} locales`)
}

main()
