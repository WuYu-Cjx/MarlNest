<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Ikon aplikasi Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Banyak model AI. Satu tim. Satu jawaban.</strong></p>

<p>Kumpulkan model Anda dalam satu grup: beri tiap model peran dan nama, biarkan mereka bekerja sama seperti rekan, lalu sekretaris merangkumnya jadi satu jawaban. Data dan kunci tetap di komputer Anda.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Lisensi: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Data: utamakan lokal" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Platform: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Runtime: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Bahasa antarmuka: 19, termasuk kanan ke kiri" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <strong>Bahasa Indonesia</strong> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Apa ini

Marl Nest adalah aplikasi desktop untuk Windows. Hubungkan model yang sudah Anda pakai, buat anggota untuknya — satu model bisa memerankan beberapa orang di peran berbeda — lalu bentuk grup tim dan tunjuk seorang sekretaris.

- **Obrolan pribadi**: kapan saja ngobrol dengan satu model; balas dengan mengutip pesan, dan kutipannya masuk ke konteks model.
- **Grup tim**: tanpa @ semua anggota bicara bergiliran; dengan @ hanya anggota yang disebut yang menjawab. Tugas yang diberikan masuk ke papan tugas dan sekretaris merangkum hasilnya.
- **Anggota dan peran**: peran bawaan dan peran khusus; tiap anggota punya prompt, ingatan, dan keterampilan sendiri.
- **Koneksi model**: preset OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok, dan Ollama, plus endpoint apa pun yang kompatibel dengan OpenAI; harga dan jendela konteks bisa diatur per model.
- **Lampiran dan keterampilan**: kirim berkas, gambar, dan video dari percakapan mana pun; anggota bisa dipasangi paket keterampilan (`SKILL.md` dan berkas referensi). Impor wajib mengonfirmasi risiko, dan skrip tidak pernah dijalankan.
- **Ingatan dan tugas terjadwal**: anggota mengingat yang Anda sampaikan; tugas terjadwal mengirim pesan tepat waktu ke percakapan yang dipilih dan memperingatkan pemakaian token sebelum dibuat atau diaktifkan.
- **Dasbor dan batas**: token, biaya, latensi, dan volume tugas dalam grafik; batas pemakaian dengan konfirmasi saat tersisa 10% dan berhenti total saat mendekati batas.
- **Jendela melayang**: jendela mini yang selalu di atas menampilkan pemakaian dan sisa, sekaligus bisa memilih percakapan, menyebut anggota dengan @, dan mengirim pesan.
- **Utamakan lokal**: percakapan dan pemakaian tersimpan di SQLite lokal; kunci API dienkripsi dengan penyimpanan aman sistem, hanya ada di proses utama, dan di layar tampil beberapa karakter terakhir saja; tema terang dan gelap, serta 19 bahasa antarmuka termasuk Arab dari kanan ke kiri.

> Tanpa akun dan tanpa server perantara: permintaan model berangkat langsung dari komputer Anda ke penyedia yang Anda atur.

## Unduh dan jalankan

**Pemasang**: unduh pemasang Windows (Windows 10 / 11, x64) di [Releases](../../releases).

**Dari kode sumber** (Node.js 20 atau lebih baru):

```bash
npm install
npm run dev      # mode pengembangan
npm run build    # bangun main, preload, dan renderer
npm run dist     # buat pemasang Windows
```

Skrip lain ada di [package.json](../../package.json); langkah pengemasan dan pemeriksaan di [docs/SMOKE.md](../SMOKE.md).

## Lisensi

Community Edition dirilis di bawah **AGPL-3.0-only**; teks lengkapnya ada di [LICENSE](../../LICENSE). Anda bebas memakai, mengubah, dan mendistribusikannya; jika mengubahnya lalu menyediakannya bagi orang lain melalui jaringan, kode sumber terkait juga harus dipublikasikan di bawah AGPL.

Enterprise Edition adalah kumpulan fitur berbayar terpisah yang diberikan di bawah **lisensi komersial** tanpa membuka kode sumber. Ini tidak mengubah isi Community Edition.

Untuk lisensi komersial, penggunaan merek, atau kerja sama lain, hubungi pengelola.

Sebelum berkontribusi, baca [CONTRIBUTING.md](../../CONTRIBUTING.md) dan tanda tangani [CLA.md](../../CLA.md). Aturan penggunaan nama dan ikon Marl Nest ada di [TRADEMARK.md](../../TRADEMARK.md), komponen pihak ketiga di [NOTICE.md](../../NOTICE.md).

## Berkontribusi

- Laporkan masalah atau usulan lewat Issue, sertakan versi dan langkah mengulanginya
- Fork repositori, kerja di sebuah branch, lalu kirim Pull Request
- Kontribusi pertama perlu menandatangani CLA; caranya ada di CONTRIBUTING.md
- Sebelum mengirim, jalankan `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check`, dan `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Banyak model AI. Satu tim. Satu jawaban.</sub></p>

</div>
