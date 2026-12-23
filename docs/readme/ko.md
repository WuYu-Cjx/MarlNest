<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Marl Nest 앱 아이콘" />

<h1>Marl Nest</h1>

<p><strong>여러 AI 모델, 하나의 팀, 하나의 답.</strong></p>

<p>자주 쓰는 모델을 하나의 그룹 대화방에 모으세요. 역할과 이름을 주면 동료처럼 협업하고, 마지막에는 비서가 하나의 답으로 정리합니다. 데이터와 키는 내 컴퓨터에 남습니다.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="라이선스: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="데이터: 로컬 우선" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="플랫폼: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="런타임: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="UI 언어: 19개, 오른쪽에서 왼쪽 포함" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <strong>한국어</strong> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## 무엇인가요

Marl Nest는 Windows 데스크톱 앱입니다. 자주 쓰는 모델을 연결해 멤버를 만들고 — 같은 모델이 여러 역할에서 서로 다른 인물을 맡을 수도 있습니다 — 팀 대화방을 만든 뒤 비서 한 명을 지정합니다.

- **1:1 대화**: 언제든 원하는 모델과 따로 대화합니다. 메시지를 인용해 답할 수 있고, 인용한 내용은 모델 컨텍스트에 들어갑니다.
- **팀 대화방**: @ 없이 보내면 모든 멤버가 차례로 발언하고, @한 멤버만 답합니다. 맡긴 작업은 작업 보드로 가고 비서가 결과를 정리합니다.
- **멤버와 역할**: 기본 역할과 사용자 지정 역할을 지원하며, 멤버마다 프롬프트, 기억, 스킬을 가집니다.
- **모델 연결**: OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao(Volcengine Ark), MiniMax, SiliconFlow, xAI Grok, Ollama 프리셋과 모든 OpenAI 호환 엔드포인트를 지원합니다. 모델별로 단가와 컨텍스트 창을 설정할 수 있습니다.
- **첨부와 스킬**: 모든 대화창에서 파일, 이미지, 동영상을 보낼 수 있습니다. 멤버에 스킬 팩(`SKILL.md`와 참고 파일)을 붙일 수 있으며, 가져오기 전에 위험 확인이 필요하고 스크립트는 절대 실행하지 않습니다.
- **기억과 예약 작업**: 멤버는 사용자가 알려 준 내용을 기억합니다. 예약 작업은 정해진 시각에 지정한 대화방에 글을 올리며, 만들거나 켜기 전에 토큰 소모를 알립니다.
- **대시보드와 한도**: 토큰, 비용, 지연, 작업량을 차트로 보여 줍니다. 사용 한도를 정할 수 있고 10% 남으면 확인을 요청하며 한도에 가까워지면 강제로 멈춥니다.
- **플로팅 창**: 항상 위에 떠 있는 작은 창에서 현재 사용량과 남은 양을 보고, 대화 선택, @멘션, 메시지 전송까지 할 수 있습니다.
- **로컬 우선**: 대화와 사용량은 로컬 SQLite에 저장됩니다. API 키는 시스템 보안 저장소로 암호화되어 메인 프로세스에만 있고 화면에는 끝 글자만 표시됩니다. 라이트·다크 테마와 오른쪽에서 왼쪽으로 쓰는 아랍어를 포함한 19개 UI 언어를 지원합니다.

> 계정도, 중계 서버도 없습니다. 모델 요청은 내 컴퓨터에서 설정한 공급자로 곧장 전송됩니다.

## 다운로드와 실행

**설치 파일**: [Releases](../../releases)에서 Windows 설치 파일(Windows 10 / 11, x64)을 받으세요.

**소스에서 실행** (Node.js 20 이상):

```bash
npm install
npm run dev      # 개발 모드
npm run build    # main / preload / renderer 빌드
npm run dist     # Windows 설치 파일 생성
```

나머지 스크립트는 [package.json](../../package.json), 패키징과 점검 절차는 [docs/SMOKE.md](../SMOKE.md)를 참고하세요.

## 라이선스

커뮤니티 에디션은 **AGPL-3.0-only**로 공개되며 전문은 [LICENSE](../../LICENSE)에 있습니다. 자유롭게 사용, 수정, 배포할 수 있지만, 수정한 뒤 네트워크로 다른 사람에게 제공한다면 해당 소스도 AGPL에 따라 공개해야 합니다.

엔터프라이즈 에디션은 별도의 유료 기능 모음으로 **상용 라이선스** 아래 소스 비공개로 제공되며, 커뮤니티 에디션의 구성에는 영향을 주지 않습니다.

상용 라이선스, 상표 사용, 기타 협업은 유지관리자에게 문의하세요.

기여하기 전에 [CONTRIBUTING.md](../../CONTRIBUTING.md)를 읽고 [CLA.md](../../CLA.md)에 서명하세요. Marl Nest 이름과 아이콘 사용 규칙은 [TRADEMARK.md](../../TRADEMARK.md), 서드파티 컴포넌트 라이선스는 [NOTICE.md](../../NOTICE.md)에 있습니다.

## 기여하기

- Issue에 버전과 재현 단계를 적어 문제나 제안을 남깁니다
- 저장소를 Fork하고 브랜치에서 수정한 뒤 Pull Request를 보냅니다
- 첫 기여 시 CLA 서명이 필요합니다. 절차는 CONTRIBUTING.md 참고
- 제출 전에 `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check`, `npm test`를 실행합니다

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · 여러 AI 모델, 하나의 팀, 하나의 답.</sub></p>

</div>
