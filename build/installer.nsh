; Marl Nest — custom NSIS installer script (v1.0.0)
;
; Flow (three steps, no extra "install for whom" page):
;   1. Language picker  — MUI_LANGDLL_DISPLAY, driven by displayLanguageSelector
;   2. Privacy policy   — MUI_PAGE_LICENSE with mandatory radio buttons
;   3. Install folder   — MUI_PAGE_DIRECTORY via allowToChangeInstallationDirectory
;
; electron-builder includes this file before installer.nsi, so the MUI_* defines
; below are in place before the welcome/license/directory pages are expanded.

; --- Step 1: language -------------------------------------------------------
!define MUI_LANGDLL_WINDOWTITLE "Marl Nest — 选择语言 / Select Language"
!define MUI_LANGDLL_INFO "步骤 1 / 3 · 请选择安装语言 / Step 1 of 3 · Choose setup language"

; --- Step 2: privacy policy -------------------------------------------------
; An unchecked checkbox blocks Next entirely, so the install cannot proceed
; without explicit agreement. The policy body is rendered from license.html
; by EmbedHTML (electron-builder wires the Show callback for .html licenses).
!define MUI_LICENSEPAGE_CHECKBOX
!define MUI_LICENSEPAGE_CHECKBOX_TEXT "我已阅读并同意隐私协议 / I have read and agree to the Privacy Policy"
!define MUI_LICENSEPAGE_TEXT_TOP "步骤 2 / 3 · 请阅读并同意隐私协议 / Step 2 of 3 · Read and accept the privacy policy"
!define MUI_LICENSEPAGE_TEXT_BOTTOM "勾选同意后才能继续安装。/ Check the box to continue."
!define MUI_LICENSEPAGE_BUTTON "下一步 / Next"

; --- Step 3: destination ----------------------------------------------------
!define MUI_DIRECTORYPAGE_TEXT_TOP "步骤 3 / 3 · 选择安装位置 / Step 3 of 3 · Choose the install folder"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "安装文件夹 / Install folder"

; --- Completion ------------------------------------------------------------
!define MUI_FINISHPAGE_TITLE "安装完成 / Installation complete"
!define MUI_FINISHPAGE_TEXT "Marl Nest 已安装完成。/ Marl Nest has been installed."
!define MUI_FINISHPAGE_BUTTON "完成 / Finish"
!define MUI_FINISHPAGE_RUN_TEXT "启动 Marl Nest / Launch Marl Nest"

; --- Skip the extra per-user / per-machine page ----------------------------
; Keep the flow at three steps and avoid an admin prompt. The template checks
; this macro inside the install-mode page pre-function and aborts the page.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
