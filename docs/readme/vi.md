<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Biểu tượng ứng dụng Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Nhiều mô hình AI. Một đội. Một câu trả lời.</strong></p>

<p>Gom các mô hình của bạn vào một nhóm: gán vai trò và tên cho từng mô hình, để chúng phối hợp như đồng nghiệp, rồi thư ký tổng hợp thành một câu trả lời. Dữ liệu và khóa ở lại máy bạn.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Giấy phép: AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Dữ liệu: ưu tiên cục bộ" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Nền tảng: Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Môi trường chạy: Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Ngôn ngữ giao diện: 19, gồm cả phải sang trái" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <a href="fr.md">Français</a> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <strong>Tiếng Việt</strong> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## Đây là gì

Marl Nest là ứng dụng máy tính để bàn cho Windows. Bạn kết nối những mô hình mình vẫn dùng, tạo thành viên cho chúng — một mô hình có thể đóng nhiều người ở các vai trò khác nhau — rồi lập nhóm và chỉ định một thư ký.

- **Trò chuyện riêng**: lúc nào cũng có thể nói chuyện với một mô hình; trả lời kèm trích dẫn tin nhắn và phần trích dẫn sẽ vào ngữ cảnh của mô hình.
- **Nhóm đội**: không có @ thì mọi thành viên lần lượt phát biểu; có @ thì chỉ thành viên được nhắc trả lời. Việc giao xuống sẽ vào bảng công việc và thư ký tóm tắt kết quả.
- **Thành viên và vai trò**: vai trò dựng sẵn và vai trò tự định nghĩa; mỗi thành viên có lời nhắc, trí nhớ và kỹ năng riêng.
- **Kết nối mô hình**: cấu hình sẵn cho OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok và Ollama, cùng mọi điểm cuối tương thích OpenAI; đặt giá và cửa sổ ngữ cảnh cho từng mô hình.
- **Tệp đính kèm và kỹ năng**: gửi tệp, ảnh, video từ bất kỳ cuộc trò chuyện nào; gắn gói kỹ năng (`SKILL.md` và tệp tham chiếu) cho thành viên. Khi nhập phải xác nhận rủi ro, và không bao giờ chạy mã kịch bản.
- **Trí nhớ và việc hẹn giờ**: thành viên nhớ những gì bạn đã dặn; việc hẹn giờ đăng đúng giờ vào cuộc trò chuyện đã chọn và cảnh báo lượng token trước khi tạo hoặc bật.
- **Bảng điều khiển và hạn mức**: token, chi phí, độ trễ và khối lượng công việc dưới dạng biểu đồ; đặt hạn mức, hỏi xác nhận khi còn 10% và dừng hẳn khi gần chạm hạn mức.
- **Cửa sổ nổi**: cửa sổ nhỏ luôn nằm trên cùng hiển thị mức dùng hiện tại và phần còn lại, đồng thời chọn cuộc trò chuyện, @ thành viên và gửi tin ngay tại đó.
- **Ưu tiên cục bộ**: hội thoại và mức dùng nằm trong SQLite cục bộ; khóa API được mã hóa bằng kho an toàn của hệ điều hành, chỉ ở tiến trình chính và trên giao diện chỉ hiện vài ký tự cuối; giao diện sáng và tối, cùng 19 ngôn ngữ, gồm tiếng Ả Rập viết từ phải sang trái.

> Không tài khoản, không máy chủ trung chuyển: yêu cầu tới mô hình đi thẳng từ máy của bạn đến nhà cung cấp bạn đã cấu hình.

## Tải và chạy

**Bộ cài**: tải bộ cài Windows (Windows 10 / 11, x64) tại [Releases](../../releases).

**Chạy từ mã nguồn** (Node.js 20 trở lên):

```bash
npm install
npm run dev      # chế độ phát triển
npm run build    # dựng main, preload và renderer
npm run dist     # tạo bộ cài Windows
```

Các lệnh khác trong [package.json](../../package.json); đóng gói và kiểm tra trong [docs/SMOKE.md](../SMOKE.md).

## Giấy phép

Bản Community phát hành theo **AGPL-3.0-only**; toàn văn tại [LICENSE](../../LICENSE). Bạn được tự do dùng, sửa và phân phối; nếu sửa rồi cung cấp cho người khác qua mạng thì phải công bố mã nguồn tương ứng theo AGPL.

Bản Enterprise là bộ tính năng trả phí riêng, cung cấp theo **giấy phép thương mại** và không công bố mã nguồn. Nó không làm thay đổi nội dung của bản Community.

Về giấy phép thương mại, sử dụng nhãn hiệu hoặc hợp tác khác, hãy liên hệ người duy trì.

Trước khi đóng góp, hãy đọc [CONTRIBUTING.md](../../CONTRIBUTING.md) và ký [CLA.md](../../CLA.md). Quy định dùng tên và biểu tượng Marl Nest ở [TRADEMARK.md](../../TRADEMARK.md), thành phần bên thứ ba ở [NOTICE.md](../../NOTICE.md).

## Đóng góp

- Báo lỗi hoặc đề xuất trong Issue, kèm phiên bản và các bước tái hiện
- Fork kho mã, làm trên một nhánh rồi gửi Pull Request
- Đóng góp lần đầu cần ký CLA; quy trình trong CONTRIBUTING.md
- Trước khi gửi, chạy `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` và `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Nhiều mô hình AI. Một đội. Một câu trả lời.</sub></p>

</div>
