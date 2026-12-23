<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Marl Nest uygulama simgesi" />

<h1>Marl Nest</h1>

<p><strong>Birden çok yapay zekâ modeli. Tek ekip. Tek yanıt.</strong></p>

<p>Modellerinizi tek bir grupta toplayın: her birine bir rol ve isim verin, iş arkadaşı gibi birlikte çalışsınlar, sekreter hepsini tek yanıta indirgesin. Veriler ve anahtarlar sizde kalır.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Lisans: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Veri: önce yerel" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Platform: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Çalışma ortamı: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Arayüz dilleri: 19, sağdan sola dahil" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <strong>Türkçe</strong> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Nedir

Marl Nest bir Windows masaüstü uygulamasıdır. Kullandığınız modelleri bağlar, onlar için üyeler oluşturur — tek bir model farklı rollerde birden çok kişiyi canlandırabilir —, ardından ekip grupları kurar ve bir sekreter atarsınız.

- **Birebir sohbet**: istediğiniz an tek bir modelle konuşun; yanıtı bir mesajı alıntılayarak verin, alıntı modelin bağlamına girer.
- **Ekip grupları**: @ olmadan tüm üyeler sırayla konuşur; @ ile yalnızca anılan üye yanıtlar. Verilen işler görev panosuna düşer, sekreter sonucu özetler.
- **Üyeler ve roller**: hazır roller ve özel roller; her üyenin kendi istemi, belleği ve becerileri vardır.
- **Model bağlantısı**: OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok ve Ollama hazır ayarları ile OpenAI uyumlu her uç nokta; model başına fiyat ve bağlam penceresi ayarlanabilir.
- **Ekler ve beceriler**: her sohbette dosya, görsel ve video gönderin; üyeye beceri paketi (`SKILL.md` ve başvuru dosyaları) bağlanabilir. İçe aktarma risk onayı ister, betikler hiçbir zaman çalıştırılmaz.
- **Bellek ve zamanlanmış görevler**: üyeler söylediklerinizi hatırlar; zamanlanmış görev seçilen sohbete zamanında yazar ve oluşturulmadan ya da etkinleştirilmeden önce token harcamasını bildirir.
- **Panel ve sınırlar**: token, maliyet, gecikme ve görev hacmi grafiklerle; kullanım üst sınırı koyun, %10 kalınca onay istenir, sınıra yaklaşınca çalışma durdurulur.
- **Yüzen pencere**: her zaman üstte kalan küçük pencere güncel kullanımı ve kalanı gösterir; oradan sohbet seçebilir, @ ile üye anabilir ve mesaj gönderebilirsiniz.
- **Önce yerel**: sohbetler ve kullanım yerel SQLite dosyasında tutulur; API anahtarları sistemin güvenli deposuyla şifrelenir, yalnızca ana süreçte kalır ve arayüzde sadece son karakterleri görünür; açık ve koyu tema, Arapça sağdan sola dahil 19 arayüz dili.

> Hesap yok, aracı sunucu yok: model istekleri bilgisayarınızdan doğrudan yapılandırdığınız sağlayıcıya gider.

## İndirme ve çalıştırma

**Kurulum**: Windows kurulum dosyasını (Windows 10 / 11, x64) [Releases](../../releases) sayfasından indirin.

**Kaynaktan çalıştırma** (Node.js 20 veya üzeri):

```bash
npm install
npm run dev      # geliştirme modu
npm run build    # main, preload ve renderer derle
npm run dist     # Windows kurulum dosyasını üret
```

Diğer betikler [package.json](../../package.json) içinde; paketleme ve kontrol adımları [docs/SMOKE.md](../SMOKE.md) sayfasında.

## Lisans

Community Edition **AGPL-3.0-only** altında yayımlanır; tam metin [LICENSE](../../LICENSE) dosyasındadır. Özgürce kullanabilir, değiştirebilir ve dağıtabilirsiniz; değiştirdikten sonra başkalarına ağ üzerinden sunarsanız ilgili kaynak kodu da AGPL altında yayımlamalısınız.

Enterprise Edition ayrı bir ücretli özellik kümesidir, **ticari lisans** ile kaynak kodu açılmadan sunulur. Community Edition'ın kapsamını değiştirmez.

Ticari lisans, marka kullanımı veya iş birliği için bakımcılarla iletişime geçin.

Katkı vermeden önce [CONTRIBUTING.md](../../CONTRIBUTING.md) dosyasını okuyun ve [CLA.md](../../CLA.md) belgesini imzalayın. Marl Nest adı ve simgesinin kullanımı [TRADEMARK.md](../../TRADEMARK.md), üçüncü taraf bileşenleri [NOTICE.md](../../NOTICE.md) içinde düzenlenir.

## Katkı

- Sorunları veya önerileri Issue'da sürüm ve yeniden üretme adımlarıyla bildirin
- Depoyu çatallayın, bir dalda çalışın ve Pull Request gönderin
- İlk katkı için CLA imzası gerekir; adımlar CONTRIBUTING.md içinde
- Göndermeden önce `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` ve `npm test` komutlarını çalıştırın

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Birden çok yapay zekâ modeli. Tek ekip. Tek yanıt.</sub></p>

</div>
