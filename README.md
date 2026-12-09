# Spider Solitaire — Cloudflare Workers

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

Phiên bản trên màn hình tải và trong mục **Thông tin ứng dụng** lấy từ `package.json`. GitHub Actions tự thêm số lượt chạy và lần chạy lại, ví dụ `v0.1.0+build.42.1`. Mỗi lượt CI cho PR và mỗi lượt CI triển khai production có mã build riêng. Cùng một lượt CI dùng cùng phiên bản ở bước kiểm tra và bước deploy. Build ngoài GitHub Actions hiện phiên bản gốc.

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
| `scripts/rating/`, `scripts/rank-spider-deals.c`, `scripts/build-ranked-deals.mjs` | Tìm bàn trước khi phát hành và kiểm chứng lời giải bằng WASM |
| `scripts/build-modern.mjs` | Build riêng cho Spider, tạo service worker theo hash |

Mở bằng `?deal=42&suits=1` để chia cùng một bàn bài. Link chia sẻ mô tả bàn ban đầu, không chứa tiến trình đang chơi. Ván lưu trong localStorage của origin hiện tại; không đồng bộ giữa trình duyệt hoặc thiết bị.

PWA cache giao diện, JS và WASM để chơi offline sau khi đã mở thành công. Cài đặt PWA tùy trình duyệt; iOS dùng Share → Add to Home Screen.

Android/Chrome hiển thị splash hệ thống trước khi HTML chạy. Tên hiển thị là Spider Solitaire trên Home, manifest, iOS và Web Clip. Một ảnh nguồn `scripts/assets/app-icon.png` tạo favicon, icon 192/512 và maskable bằng `node scripts/build-launch-icons.mjs`; sau đó chạy `node scripts/build-splash.mjs` để cập nhật ảnh khởi động iOS. Icon maskable có khoảng đệm bảo vệ lá bài và con nhện khi launcher cắt hình tròn. Splash web dùng cùng icon, nền tím nhạt và bộ màu chung với Home. CSS bàn bài tải song song; chỉ khởi tạo bàn sau khi stylesheet sẵn sàng. Kích thước splash hệ thống tùy thiết bị. Giữ nguyên manifest id, URL, khóa lưu ván và identifier Web Clip để bản cập nhật tiếp tục dùng dữ liệu hiện có.

Sau khi sửa thiết kế, chạy `node scripts/build-launch-icons.mjs` và `node scripts/build-splash.mjs` với Playwright/Chromium đã cài để tạo lại icon Android và ảnh khởi động iOS. Các PNG được commit nên CI build không cần trình duyệt. Android có thể tiếp tục dùng icon cũ cho đến khi Chrome cập nhật WebAPK; tải lại trang hoặc cập nhật service worker không tự thay splash hệ thống. Xem https://web.dev/articles/manifest-updates.

## Độ khó bàn chia

- Số chất và mức bàn chia là hai lựa chọn độc lập: 1/2/4 chất × Dễ/Vừa/Khó/Địa ngục. Bấm nút số chất trên bàn, chọn hai mục rồi **Chia bàn mới**. Hủy ở bước xác nhận sẽ giữ nguyên ván hiện tại.
- Ván mới lấy seed từ nhóm đang hoạt động. Link chia sẻ và ván lưu tra cả nhóm đang hoạt động lẫn các seed đã ngừng phát mới. Ví dụ, link cũ của bàn 93 vẫn hiện Địa ngục.
- Mỗi bàn đang hoạt động có một chuỗi nước đi thắng đã chạy lại trên `cores/spider.wasm`. Trình duyệt chỉ tải danh sách seed và nhãn. Tất cả việc tìm lời giải và đánh giá độ khó chạy offline.

### Độ khó 1 chất trong catalog v4

Cả 512 bàn 1 chất được xếp lại sau khi người chơi thấy bàn #36332 dễ gỡ hơn nhiều so với #69222. Mỗi bàn có 32 lượt dùng để chọn mức và 32 lượt kiểm định với cách phá hòa khác. Khi mắc kẹt, bot có tối đa ba cơ hội hoàn tác, mỗi lần lùi tối đa sáu nước để thử hướng khác. Bot chỉ dùng các lá đang ngửa và những nước đã đi.

| Mức mới | Số bàn | Bot thắng trong các lượt kiểm định có hoàn tác |
| --- | ---: | ---: |
| Dễ | 125 | 95,2% |
| Vừa | 208 | 44,4% |
| Khó | 143 | 20,0% |
| Địa ngục | 36 | 3,4% |

Bàn #36332 chuyển từ Địa ngục xuống Vừa vì bot thường mở gần hết bài (trung bình còn 1,5 lá úp) và tìm được cột trống sau khoảng 24 nước. Bàn #69222 vẫn thuộc Địa ngục vì trung bình còn 36,5 lá úp và đã xác minh được 19 tình huống chia kho dẫn đến bế tắc. Đây là phản hồi từ hai bàn chơi thực tế. Các tỷ lệ trong bảng là kết quả của bot.

Để giữ nhãn Địa ngục, bàn phải qua vòng tuyển Địa ngục v3, có tối đa 4 lượt thắng trong 32 lượt có hoàn tác, còn trung bình ít nhất 18 lá úp và mất ít nhất 90 nước mới tạo được cột trống đầu tiên (quy ước 256 nếu chưa từng tạo được). Đồng thời, ít nhất 25% lượt phải hết nước hợp lệ hoặc phải có nhánh thua đã được chứng minh. Trong 128 bàn Địa ngục cũ có 36 bàn giữ mức, 60 bàn chuyển xuống Khó và 32 bàn xuống Vừa.

Bàn mới dùng nhãn v4. Link đã chia sẻ có nhãn lịch sử hợp lệ và ván lưu có nhãn cũ vẫn mở đúng bàn với nhãn đó. 2/4 chất tiếp tục dùng phân hạng v3. Chạy `python3 scripts/rating/recovery.py` rồi `npm run verify:deals` để tái tạo phép đo và catalog từ bộ bàn hiện có. [Dữ liệu từng seed](data/one-suit-recovery.csv).

### Phép tuyển bàn ban đầu (v3)

Tỷ lệ dưới đây áp dụng cho nhóm bot khi tuyển bàn, theo riêng từng số chất. Tỷ lệ thắng thực tế của người chơi cần được đo riêng.

| Số chất | Dễ | Vừa | Khó | Địa ngục |
| --- | --- | --- | --- | --- |
| 1 | ≥80% | 50 đến <80% | 15 đến <50% | ≤5% |
| 2 | ≥50% | 25 đến <50% | 10 đến <25% | ≤5% |
| 4 | ≥9% | 4,5 đến <9% | 1,5 đến <4,5% | ≤1/160 |

Bộ bot thắng khoảng một nửa số lượt ở nhóm Dễ 1 chất cũ, khoảng 12% ở 2 chất và dưới 1% ở 4 chất. Vì vậy mức Dễ của 4 chất chỉ có nghĩa là dễ hơn các bàn 4 chất khác. Các khoảng trống giữa Khó và Địa ngục được bỏ qua. Xem bảng trước/sau, phân bố điểm, kết quả từng chiến lược và số bàn còn thiếu trong [báo cáo benchmark](data/rating-benchmark.md). [Dữ liệu từng seed](data/rating-benchmark.csv).

Bộ đánh giá dùng tám chiến lược. Mỗi chiến lược ưu tiên một cách chơi khác nhau khi chọn nước đi, gồm ghép cùng chất, mở lá úp, tạo cột trống, nuôi dãy dài, quản lý lần chia tiếp theo, cân bằng, nhìn trước hai nước và thêm nhiễu vào điểm heuristic. Bot chỉ nhận mặt lá ngửa cùng số lá úp, số lá trong kho và số bộ đã hoàn thành. Khi nhìn trước, lá vừa được mở vẫn là một giá trị chưa biết. Nước chia kho kết thúc nhánh nhìn trước. Mỗi lượt chơi thật vẫn phải qua bộ luật C.

Một vòng dùng 4 biến thể phá hòa cho mỗi chiến lược. Vòng xác nhận dùng thêm 4 biến thể cho 1/2 chất hoặc 16 biến thể cho 4 chất. Các cặp lượt chơi phụ của bot cân bằng thử đổi một lựa chọn hoặc chia kho sớm, giữ nguyên cách phá hòa. Các chỉ số theo dõi số lá còn úp, lượt đầu tiên có cột trống, số quyết định có nhiều nước hứa hẹn, số lần tách dãy, bế tắc thực sự và lượt chạm giới hạn 256 nước. Cột chưa từng được giải phóng nhận giá trị kiểm duyệt 256. Một lựa chọn bị đánh giá là gây bất lợi khi bot từ thắng thành thua hoặc còn úp thêm ít nhất bốn lá.

Ở Địa ngục, bot nhìn trước phải thua tất cả lượt dùng để chọn bàn. Bàn còn phải có tình huống lựa chọn gây bất lợi, ít nhất một lần tách dãy, chia kho khi còn nước khác hoặc một nhánh thua được chứng minh trên đường thắng. Bộ kiểm tra thử các lựa chọn khác ở từng bước của lời giải. Chỉ kết luận một nhánh thua nếu mọi đường đi tiếp đều đã được chứng minh bế tắc. Tìm thấy đường thắng chứng minh có thể cứu vãn. Hết ngân sách được ghi là chưa xác định. Các phép đo này phụ thuộc chiến lược và đường thắng đã tìm được.

### Tái tạo benchmark và bổ sung bàn

Cần Python ≥3.10, trình biên dịch C và Node phiên bản trong `.node-version`. Chạy từ thư mục gốc. Các lệnh sau tái tạo đúng các batch đã dùng cho catalog. Có thể chỉnh `--jobs` theo số lõi CPU.

```bash
python3 scripts/rating/evaluate.py
python3 scripts/rating/sweep.py 1 5000 18000
python3 scripts/rating/sweep.py 1 23000 56000
python3 scripts/rating/sweep.py 2 5000 55000
python3 scripts/rating/sweep.py 2 60000 160000
python3 scripts/rating/sweep.py 4 5000 250000
python3 scripts/rating/sweep.py 4 255000 1000000
python3 scripts/rating/sweep.py 4 1255000 10000000 --opening
python3 scripts/rating/catalog.py
python3 scripts/rating/challenge.py
python3 scripts/rating/report.py
npm run verify:deals
npm test
npm run build
```

Để mở rộng, chạy `sweep.py SUITS FIRST COUNT` với một dải seed mới, sau đó chạy lại `catalog.py`, `report.py` và các bước kiểm tra. Tùy chọn `--opening` sàng lọc các bàn 4 chất có thể mở chín lá trong 24 nước đầu theo gợi ý trước lần chia kho đầu tiên. File checkpoint được ghi bằng phép đổi tên nguyên tử trong `.rating-cache`. Chạy lại cùng lệnh sau khi bị ngắt sẽ dùng lại kết quả từng batch và từng seed. Dùng `SPIDER_RATING_CACHE` để đặt cache trên ổ đĩa khác. Báo cáo dùng các biến thể phá hòa dành riêng cho kiểm định. Không dùng các lượt này để tuyển bàn. Build để triển khai chỉ cần Node.

Đo trên Node với 10.000 lần chọn bàn và tra nhãn mỗi batch, trung vị tăng từ 1,05 lên 1,13 µs. Gói production tăng từ 198.466 lên 208.091 byte. Riêng catalog gzip tăng từ 923 lên 5.316 byte. Đây là số đo trên máy build. Chưa đo FPS trên điện thoại cho thay đổi này.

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
- iOS dùng `src/card-motion-ios.js`. Các lá dùng chung một vòng `requestAnimationFrame` bắt đầu ở khung hình đầu tiên. Mỗi lá chờ tại kho cho tới lượt bay mới cập nhật transform. Android và desktop dùng Web Animations trong `src/card-motion-native.js`. Hai đường hiển thị dùng chung bàn bài, luật và dữ liệu ván.
- Mỗi lượt chia còn lại chỉ vẽ một lưng bài ở kho. Khi chia hàng hoặc hoàn tác, cả 10 lá vẫn có đường bay riêng. Các lá trong dãy di chuyển cùng lúc khi ghép cột.
- Đối chiếu cùng ván #8, 2 chất: một lần chạm ghép đo 11 vị trí lá bài (bản trước 104). Khi chia hàng đầu tiên, 4 lưng bài còn trong kho chạy hiệu ứng (bản trước 40). Đây là số thao tác hiển thị, chưa xác nhận 60 FPS trên iPhone thật.
- Trên macOS có Xcode và iPhone Simulator, chạy `npm run build && node scripts/test-ios-motion.mjs` để kiểm tra Safari và xem thời gian giữa các khung hình của từng thao tác.
- Giữ sẵn hai bề mặt trước/sau của lá bài và chuẩn bị SVG trước khi chạy hiệu ứng; không thay SVG giữa lúc bay/lật. Chỉ chuyển các lá thực sự đổi cột sang cha mới trong DOM, giữ nguyên các lá còn lại.
- Giữ giao diện và ghi localStorage ngoài lúc animation đang chạy; chỉ ghi lại chữ/nút khi giá trị thay đổi. Ván được lưu sau nước đi, mỗi 5 giây khi rảnh và khi ẩn/đóng trang.
- Giữ đầy đủ hiệu ứng thu bài, chia bài, di chuyển, hoàn tác, lật bài và rung. Tôn trọng cài đặt giảm chuyển động của hệ thống.
- Mục tiêu là giảm tải cho PWA Safari trên iPhone 14 Plus, iOS 17.5.1. Chưa đo FPS hoặc thử trực tiếp trên thiết bị này; cần kiểm tra thực tế sau cập nhật.

## Kiểm chứng

- `npm test` kiểm tra luật, undo/replay, tự ghép, animation, mọi chứng cứ WASM, tính tái lập và việc cách ly thông tin của bot.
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

## Cài Web Clip trên iOS

Nút tải riêng cạnh thông tin ứng dụng chỉ xuất hiện trên iPhone/iPad (kể cả iPad dùng user agent máy tính). Hộp cài đặt hiển thị icon `apple-touch-icon` và tên Spider Solitaire; profile nhúng cùng file `modern/icon-512.png`. Giữ nguyên UUID, identifier và URL tải để cập nhật profile cũ.

Safari tải profile trực tiếp; PWA và trình duyệt khác có liên kết mở trang `/?install=webclip` để tiếp tục bằng Safari. Nếu iOS chọn trình duyệt khác, hướng dẫn yêu cầu chép địa chỉ sang Safari. Sau khi bấm tải, các bước cài thủ công vẫn hiển thị và được mở lại nếu trang tải lại trong cùng phiên. Không suy ra tải/cài thành công từ sự kiện click. Chỉ iOS xác nhận cài đặt; cần thử profile thực tế trên iPhone.

Tham khảo luồng tải rồi xem hướng dẫn/minh họa của [JarhomChen/webclip](https://github.com/JarhomChen/webclip/blob/master/install.html) và giao diện tạo profile của [aolose/webClip](https://github.com/aolose/webClip). Phần hướng dẫn được viết riêng, đối chiếu [cách cài profile của Apple](https://support.apple.com/en-gb/102400); không dùng các bước cài chứng chỉ hay mobileprovision của dự án tham khảo.

### Hành trình (stage mode)

Home opens on every normal launch; Continue restores the saved mode and board.
Ván tự do keeps the existing suit/difficulty selection. Hành trình uses one suit,
starts at stage 1 with zero points, and banks earned points after each win without
adding the core's 500-point starting allowance again. Each move/undo still costs
one point and each completed run earns 100. Points never fall below zero.
A proven blocked board ends the journey, resets points and returns progression to
stage 1. A fresh journey also resets points; going Home or closing the app does not.

Stages 1–3 use easy deals, 4–6 medium, 7–9 hard, and 10+ hell. Within each tier,
consecutive stage bands increase recovery difficulty, hidden-card pressure and
time to an empty column. Stage 15 onward samples the hardest verified band.
Regenerate the compact ordered catalog after changing ratings with
`node scripts/build-journey-deals.mjs`.

Weekly best scores are local to this device, separate for each mode, and reset on
Monday in the device's local timezone. Time and move counts describe the current
stage; only points carry over. Stage mode locks undo after a win or a loss.
