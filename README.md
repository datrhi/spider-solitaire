# Spider Club — Cloudflare Workers

Bản Spider Solitaire có giao diện mới, dùng bộ luật C/WASM và tương tác kéo thả của [btahir/stillplay](https://github.com/btahir/stillplay). Upstream tại thời điểm làm bản này: `5b2051477345b165f611253dc61f3a6d9ca75002`.

Phạm vi: game Spider 1/2/4 chất, mỗi số chất có mức bàn chia Dễ/Vừa/Khó/Địa ngục, chạm một lần để tự ghép, kéo thả, hoàn tác, gợi ý từ engine, lưu và khôi phục ván tại trình duyệt, chia sẻ bàn theo seed, âm thanh tùy chọn, PWA/offline. Màn chơi vừa viewport điện thoại theo cả chiều dọc và ngang. Không có OCR, camera, Ollama hoặc API nhận diện ảnh. Mọi logic chơi chạy trong trình duyệt; Cloudflare chỉ phục vụ file tĩnh.

## Build và thử

Cần Node.js 24 (để thống nhất với upstream). Build riêng này chỉ dùng thư viện có sẵn của Node, dùng WASM đã có trong repo; không cần C compiler hoặc các dev dependencies của bộ sưu tập Stillplay.

```bash
node scripts/build-modern.mjs
npx wrangler@4 dev
```

Wrangler có `build.command` nên tự build khi chạy dev/deploy. Nếu chỉ muốn xem local nhanh, có thể serve `dist/` bằng một HTTP server thông thường.

## Deploy

```bash
npx wrangler@4 login
npx wrangler@4 deploy
```

Worker có tên `spider-club` trong `wrangler.jsonc`, tài khoản `541fb28c8b967d116aa21c29d2958826`, custom domain `spider.hieuintech.com`. Cấu hình này cập nhật game đang chạy tại https://spider.hieuintech.com/. Nếu dùng tài khoản hoặc tên miền khác, sửa `account_id`, `name` và `routes` trước khi deploy.

Có thể cập nhật trực tiếp bằng `Spider_Club_Static.zip` tại Cloudflare Dashboard → Workers & Pages → spider-club → New deployment → Upload static files. ZIP tĩnh chứa các file ở thư mục gốc, không cần build lại.

`wrangler.jsonc` dùng **Workers Static Assets**, thư mục `dist`. Không cần một Worker API, database hoặc server Node chạy thường trực. Tài liệu chính thức: https://developers.cloudflare.com/workers/static-assets/.

## GitHub và CI/CD

Mã nguồn và lịch sử nằm tại https://github.com/datrhi/spider-solitaire. Repository giữ bộ luật WASM, chứng cứ lời giải và các kiểm tra; `dist/` được sinh khi build, không commit. Không đưa token Cloudflare, `.env`, `.dev.vars` hoặc thư mục `.wrangler` lên Git.

Workflow `.github/workflows/ci.yml` dùng Node.js 24 và có hai job:

| Khi chạy | Hành vi |
| --- | --- |
| PR vào `main` | Test toàn bộ game và lời giải, kiểm tra cú pháp, build file tĩnh |
| Push vào `main` | Test/build thành công rồi deploy Worker `spider-club` |
| Chạy thủ công Actions trên `main` | Test/build rồi deploy |

Mỗi job giới hạn 10 phút. PR mới tự hủy lượt kiểm tra cũ cùng nhánh. Một lượt production đang chạy được hoàn tất trước khi nhận push tiếp theo. Token triển khai chỉ được truyền vào bước deploy; PR không chạy job deploy.

Cần cấu hình **repository secret** `CLOUDFLARE_API_TOKEN` tại Settings → Secrets and variables → Actions của repo trước khi triển khai. Có thể tạo token giới hạn cho Worker này tại Cloudflare → `spider-club` → Settings → Builds → API token for external CI/CD → Create token. Lưu token vào GitHub Secrets; không đưa giá trị vào mã nguồn hoặc chat. Account ID đã được đặt trong cấu hình workflow và `wrangler.jsonc`.

Job deploy dùng Wrangler `4.171.0`: `versions upload` chạy `build.command` để tạo `dist/` và tải phiên bản mới; workflow lấy đúng version ID từ output ND-JSON, rồi `versions deploy <version-id>@100% --yes` chuyển toàn bộ traffic sang phiên bản đó. Các lệnh này giữ kết nối tên miền https://spider.hieuintech.com/ đang có, nên token chỉ cần **Individual Workers Editor** cho `spider-club`, không cần quyền sửa zone hoặc tên miền. Không cần `npm install` cho bước test/build của game. Secret chưa có thì bước deploy dừng với thông báo cấu hình cần bổ sung.

Luồng này dùng GitHub Actions để triển khai trực tiếp bằng API Cloudflare. Khi thiết lập, kết nối Git tích hợp trong dashboard Cloudflare trả `401` khi tải nhánh dù repo có `main` và GitHub App đã được cấp quyền. Tự deploy không phụ thuộc kết nối Git đó.

Commit đầu nhập bản production đã xuất; các thay đổi tiếp theo được lưu bằng commit riêng. Tài liệu: https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/.

## Giao diện và module

| File | Vai trò |
| --- | --- |
| `modern/index.html` | Bố cục mới, toolbar, thống kê, hộp thoại |
| `modern/app.css`, `modern/viewport.css` | Giao diện và bố cục vừa viewport, safe area, không cuộn trang khi chơi |
| `modern/app.js` | Nối nút điều khiển với game, autosave, khôi phục, chia sẻ, âm thanh |
| `modern/art.js` | Mặt bài và lưng bài SVG mới |
| `src/spider-ui.js`, `src/spider-tap.js` | Tự ghép theo cột từ trái sang phải, rung nhẹ khi bị chặn; renderer tùy chỉnh |
| `src/spider-core.js`, `cores/spider.wasm` | Bộ luật gốc |
| `src/card-table.js` | Kéo thả, cảm ứng và vòng đời animation |
| `src/card-motion.js` | Đồng hồ khung hình dùng chung cho animation trên iOS WebKit |
| `src/spider-deals.js`, `src/spider-deals-data.js` | Chọn bàn theo số chất/mức khó, tránh lặp bàn gần đây; danh sách seed nhỏ cho trình duyệt |
| `data/spider-ranked-deals.json` | Chứng cứ lời giải và điểm xếp hạng, chỉ dùng lúc phát triển |
| `scripts/rank-spider-deals.c`, `scripts/build-ranked-deals.mjs`, `scripts/add-hell-deals.mjs` | Tìm bàn trước khi phát hành và kiểm chứng lời giải bằng WASM |
| `scripts/build-modern.mjs` | Build riêng cho Spider, tạo service worker theo hash |

Mở bằng `?deal=42&suits=1` để chia cùng một bàn bài. Link chia sẻ mô tả bàn ban đầu, không chứa tiến trình đang chơi. Ván lưu trong localStorage của origin hiện tại; không đồng bộ giữa trình duyệt hoặc thiết bị.

PWA cache giao diện, JS và WASM để chơi offline sau khi đã mở thành công. Cài đặt PWA tùy trình duyệt; iOS dùng Share → Add to Home Screen.

## Độ khó bàn chia

- Số chất và mức bàn chia là hai lựa chọn độc lập: 1/2/4 chất × Dễ/Vừa/Khó/Địa ngục. Bấm nút số chất trên bàn, chọn hai mục rồi **Chia bàn mới**. Hủy ở bước xác nhận sẽ giữ nguyên ván hiện tại.
- Dễ/Vừa/Khó mỗi mức có 32 bàn cho mỗi số chất; Địa ngục có thêm 16 bàn cho mỗi số chất. Tổng cộng 336 bàn trong 12 nhóm, tất cả được kiểm chứng có lời giải. Bộ chọn tránh 12 bàn gần nhất trong cùng nhóm và không lặp ngay bàn vừa chơi.
- Nhớ mức đã chọn riêng cho từng số chất. Ván mới, lưu/khôi phục và link chia sẻ giữ đúng bàn/mức. Ván cũ hoặc seed tự nhập ngoài danh sách hiển thị **Tự do**; tiến trình chơi vẫn được giữ.
- Điểm xếp hạng là ước lượng tương đối trong cùng số chất, dựa trên khả năng giải bằng chiến lược đơn giản, lượng tìm kiếm và độ dài lời giải tìm được. Đây không phải lời giải tối ưu hay thước đo đã hiệu chỉnh bằng người chơi. Luật, tự ghép, gợi ý và hoàn tác giữ nguyên.
- Tìm và xếp hạng chạy trước khi phát hành. Chỉ danh sách seed được đưa lên trình duyệt; solver và lời giải không nằm trong gói triển khai. Bộ tìm không giải được trong ngân sách không đồng nghĩa ván vô nghiệm: những trường hợp đó không được đưa vào danh sách.

Kiểm chứng và tạo lại danh sách trình duyệt từ các chứng cứ đã lưu (chỉ cần Node):

```bash
npm run verify:deals
```

Để mở rộng nhóm Địa ngục, công cụ native dùng cùng `cores/spider.c`. Ví dụ dưới đây cần GCC và có thể chạy lâu; build/deploy thường ngày không cần compiler. Cần ít nhất 16 ứng viên mới đạt ngưỡng cho từng số chất, có thể tăng phạm vi seed nếu chưa đủ:

```bash
gcc -O3 -fno-builtin scripts/rank-spider-deals.c -o /tmp/rank-spider-deals
/tmp/rank-spider-deals 1 1 2000 1000000 > /tmp/hell-1.jsonl
/tmp/rank-spider-deals 2 1 1200 1000000 > /tmp/hell-2.jsonl
/tmp/rank-spider-deals 4 1 2000 5000000 beam > /tmp/hell-4.jsonl
node scripts/add-hell-deals.mjs /tmp/hell-1.jsonl /tmp/hell-2.jsonl /tmp/hell-4.jsonl
npm test
node scripts/build-modern.mjs
```

1/2 chất dùng tìm kiếm theo gợi ý có quay lui; 4 chất dùng beam search trên nước đi hợp lệ. Mọi chứng cứ được chạy lại qua WASM thật và phải hoàn thành đủ 8 bộ trước khi được đưa vào danh sách. Ba mức ban đầu được lấy từ ba phần của tập ứng viên thắng; riêng 1 chất · Khó còn yêu cầu chiến lược đơn giản không thắng và tìm kiếm cần ít nhất 10.000 lượt thử.

Địa ngục giữ cùng cách chấm điểm và chiến lược tìm kiếm, nhưng chỉ nhận seed mới mà chiến lược đơn giản không thắng, điểm cao hơn **toàn bộ** nhóm Khó cùng số chất, đồng thời cần hơn 100.000 lượt thử (1/2 chất) hoặc 1.500.000 lượt thử (4 chất). Giữ nguyên phân hạng của 288 bàn ban đầu để ván lưu và link cũ không đổi mức. Điểm vẫn là ước lượng của bộ tìm, không đảm bảo mọi người chơi sẽ cảm nhận độ khó giống nhau.

## Cách chơi bằng chạm

- Chạm một lá hoặc đầu một dãy cùng chất hợp lệ để tự ghép vào lá lớn hơn đúng một bậc. Duyệt cột từ trái sang phải, bỏ qua cột đang chứa lá đó; không ưu tiên chất khi có nhiều đích hợp lệ.
- Không có đích phù hợp thì lá bài lắc nhẹ, điểm và bố cục giữ nguyên. Máy rung ngắn nếu trình duyệt hỗ trợ; tôn trọng tùy chọn giảm chuyển động.
- Các lá ngửa phía trên dãy giảm dần cùng chất có thể nhấc lên được làm tối. Dãy hợp lệ bên dưới giữ sáng. Trạng thái tự cập nhật sau di chuyển, chia bài, hoàn tác, khôi phục và ván mới; bài úp và các dãy đã hoàn thành giữ nguyên.
- Tự ghép không dùng cột trống. Kéo thả để chọn cột khác hoặc đưa bài sang cột trống.
- Bố cục dùng `100dvh`, flex và kích thước bài theo vùng còn lại. Chỉ hộp thoại trợ giúp/cài đặt được cuộn khi cần.

## Animation trên điện thoại

- Cache trạng thái có thể di chuyển một lần cho mỗi lần vẽ, thay vì dựng lại toàn bộ trạng thái cho từng lá bài; tính khoảng cách xếp bài một lần cho mỗi cột.
- Làm tối bằng lớp phủ thay cho CSS filter trên mặt bài SVG.
- Di chuyển, lật bài và rung dùng transform; chỉ các lá đang chuyển động được gợi ý tạo layer. Hủy native animation đã hoàn tất và bỏ layer tạm sau mỗi hiệu ứng.
- Trên iOS WebKit, di bài/lật/rung chạy bằng một vòng `requestAnimationFrame` chung, nhận diện qua hỗ trợ `-webkit-touch-callout`. Khung hình đầu tiên là mốc thời gian 0: việc chuẩn bị DOM không ăn vào đoạn đầu đường bay. Vị trí inline luôn là vị trí hiện tại; ngắt/đổi hướng lấy lại đúng vị trí đang nhìn thấy. Chrome/Android tiếp tục dùng native Web Animations.
- Giữ sẵn hai bề mặt trước/sau của lá bài và chuẩn bị SVG trước khi chạy hiệu ứng; không thay SVG giữa lúc bay/lật. Chỉ chuyển các lá thực sự đổi cột sang cha mới trong DOM, giữ nguyên các lá còn lại.
- Giữ giao diện và ghi localStorage ngoài lúc animation đang chạy; chỉ ghi lại chữ/nút khi giá trị thay đổi. Ván được lưu sau nước đi, mỗi 5 giây khi rảnh và khi ẩn/đóng trang.
- Giữ đầy đủ hiệu ứng thu bài, chia bài, di chuyển, hoàn tác, lật bài và rung. Tôn trọng cài đặt giảm chuyển động của hệ thống.
- Mục tiêu là giảm tải cho PWA Safari trên iPhone 14 Plus, iOS 17.5.1. Chưa đo FPS hoặc thử trực tiếp trên thiết bị này; cần kiểm tra thực tế sau cập nhật.

## Kiểm chứng

- `npm test`: 34 test đã qua, bao gồm bất biến qua 1.500 bàn bài, undo/replay, solver, 5 kiểm tra tự ghép, 5 kiểm tra đồng hồ animation và 8 kiểm tra phân hạng bàn. Cả 336 lời giải trong danh sách đều được chạy lại qua WASM thật.
- `node --check modern/app.js`: đã qua.
- `npx wrangler@4 deploy --dry-run`: cấu hình đã qua với Wrangler 4.171.0 khi thiết lập. Bản hiện tại được triển khai trực tiếp bằng gói file tĩnh.
- Đã publish bản cập nhật ngày 07/12/2026: https://spider.hieuintech.com/. Build `72cb3fd8d4b2`, deployment `8655e256`. Cloudflare xác nhận Worker chỉ phục vụ static assets và không tính phí lượt tải.
- Đã thử đủ 12 lựa chọn 1/2/4 chất × Dễ/Vừa/Khó/Địa ngục bằng Chrome: seed khớp nhóm, Ván mới giữ mức và tránh bàn trước, hủy đổi mức giữ ván cũ, lưu/khôi phục giữ mức/seed/số nước. Mở link `deal=498&suits=4&level=hell` nhận đúng 4 chất · Địa ngục, bàn #498 và 0 nước. Bản chính đã thử 1 chất · Địa ngục, Ván mới đổi bàn #491 → #1.141 và giữ mức. Lời giải và dữ liệu xếp hạng không gửi lên thiết bị. Viewport 390×844 và 320×568 không cuộn; hộp chọn mức bố trí 2×2, có thể cuộn trên màn hình thấp. Mũi tên chọn mức dùng SVG 12×12 căn giữa, không phụ thuộc đường cơ sở của ký tự.
- Đã thử bằng Chrome: chạm 2 ghép vào 3 đầu tiên, từ chối khi không có đích, kéo sang đích khác và giữ ván đã lưu. Viewport 320×568, 360×740, 390×844, 844×390, 568×320 và desktop: trang không tràn, thanh điều khiển và bài đều nằm trong vùng chơi.
- Đã kiểm tra phản hồi hiển thị bằng Chrome: đặt 3 bích lên 4 cơ làm tối lá 4 cơ đang bị kẹt; hoàn tác làm lá đó sáng lại.
- Kiểm tra bằng Chrome ở 428×926 cho cả driver native và driver khung hình: chạm tự ghép, hoàn tác, rung, chia hàng, thu/chia ván mới đều kết thúc với 0 animation/layer tạm còn sót. Trong 2,1 giây rảnh chỉ có 2 thay đổi DOM ở giao diện game. Di một lá chỉ reparent đúng một lá; không dựng lại SVG khi chia hàng đang bay.
- Kiểm tra trực tiếp driver khung hình bằng `tests/motion-check.html`: sau khi cố ý chặn luồng 180 ms trước khung hình đầu, đường bay vẫn bắt đầu từ 0, có 7 mẫu ở giữa và kết thúc ở 1. Ngắt và đổi hướng giữa đường có độ nhảy tại điểm nối bằng 0 px; giảm chuyển động cũng qua. Đây là kiểm tra tính liên tục và vòng đời, không phải phép đo FPS hoặc kiểm chứng hiệu năng trên iPhone thật. Môi trường trình duyệt thử nghiệm có thể giới hạn nhịp khung hình.
- Kéo sang cột chọn thủ công và thả sai để trả bài đều qua; mở lại game khôi phục đúng nước đi đã lưu. Kiểm tra thêm 926×428: kích thước trang bằng viewport, không cuộn.
- `tests/viewport-check.html`, `tests/animation-check.html`, `tests/motion-check.html` và `tests/difficulty-check.html` là các trang kiểm tra để phục vụ cùng origin với game khi phát triển, không đưa vào bản triển khai chính thức. Khi chạy animation-check, phục vụ thêm bản `index.html` tại `/__frame_game.html` với thuộc tính `data-motion-driver="frame"` trên phần tử `html` để ép cùng đường chạy iOS trên Chrome. Rung phần cứng cần thử thêm trên điện thoại hỗ trợ.
- Một phiên Chrome mở sẵn khi triển khai còn trộn HTML mới với module cũ, khiến chưa chọn được Địa ngục; tải lại đã nhận đủ mã mới và kiểm tra thành công. Khi cập nhật PWA từ bản cũ, tải lại hoặc đóng/mở lại trước khi chọn mức mới; không cần xóa dữ liệu ván.
- Service worker mới tự kích hoạt sau khi cache thành công. Nếu trình duyệt còn giữ phiên bản cũ, tải lại hoặc đóng và mở lại trang/PWA để nhận bản mới; ván đang chơi vẫn lưu trong localStorage.

Giữ `LICENSE`, `credits.txt` và đường dẫn ghi công upstream trong mọi bản phân phối. MIT cho phép sửa đổi và tự host theo các điều kiện trong giấy phép đi kèm.
