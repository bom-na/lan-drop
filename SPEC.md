# TECHNICAL SPECIFICATION: LAN-Drop (MVP v1.0)

## 1. Tổng quan & Mục tiêu
Ứng dụng Desktop siêu nhẹ chạy trên Windows và macOS giúp chia sẻ Text và File tức thời trong mạng nội bộ (LAN) giữa các máy có cùng "Mã Phòng" (Room Key), không cần Server trung gian trên Internet.

- **Stack:** Tauri v2, Rust (Tokio async), React + TypeScript + TailwindCSS.
- **Kích thước cửa sổ mặc định:** `380x540`, hỗ trợ nút Ghim nổi trên cùng (`Always on Top`), thu nhỏ xuống System Tray / Menu Bar.

## 2. Kiến trúc Mạng Nội Bộ (100% P2P LAN)
Để tránh lỗi kết nối phức tạp và giữ code Rust đơn giản, sử dụng kiến trúc **mDNS + HTTP/WebSocket nội bộ**:

1. **Định danh & Bảo mật phòng:**
   - Người dùng nhập `room_key` (VD: `my-work-99`) và `device_name` (VD: `MacBook-Pro`).
   - Rust băm `room_key` bằng SHA-256, lấy 12 ký tự đầu làm `room_hash`. Chỉ những máy có cùng `room_hash` mới nhận diện và nói chuyện với nhau.
   - Mỗi máy tự sinh một `device_id` (UUID v4) khi khởi động.

2. **Khám phá thiết bị (mDNS Discovery - `mdns-sd`):**
   - Mỗi máy khi bấm "Kết nối" sẽ khởi chạy 1 Axum HTTP/WebSocket Server ở một cổng ngẫu nhiên còn trống (VD: `port 51234`), lắng nghe trên `0.0.0.0`.
   - Đăng ký dịch vụ mDNS loại `_landrop._tcp.local.` với TXT properties:
     - `id`: `<device_id>`
     - `name`: `<device_name>`
     - `room`: `<room_hash>`
     - `port`: `<server_port>`
   - Đồng thời lắng nghe (browse) `_landrop._tcp.local.`: Lọc bỏ `device_id` của chính mình, chỉ lưu vào danh sách `peers` những thiết bị có `room == room_hash` của mình.

3. **Giao thức truyền Text & Metadata File (HTTP POST nội bộ):**
   - Thay vì duy trì kết nối WebSocket 2 chiều dễ bị đứt khi máy sleep, mỗi máy mở sẵn endpoint `POST /api/message` trên Axum Server của mình.
   - Khi Máy A gửi 1 thẻ (Text hoặc thông báo có File mới), Máy A gửi song song `POST http://<peer_ip>:<peer_port>/api/message` (kèm header `X-Room-Hash` để xác thực) tới tất cả các máy trong danh sách `peers`.
   - Máy B nhận được JSON từ endpoint `/api/message` sẽ gọi `app_handle.emit("new-item", payload)` đẩy thẳng lên giao diện React ngay lập tức.

4. **Giao thức tải File tốc độ cao (HTTP Stream - `axum`):**
   - Khi Máy A chọn/kéo thả 1 file: Máy A KHÔNG đọc toàn bộ file vào RAM. Máy A chỉ lưu ánh xạ `file_id -> PathBuf` (đường dẫn gốc trên ổ cứng) vào `AppState`, sau đó bắn thông tin thẻ File (`file_id`, `file_name`, `file_size`, `sender_ip`, `sender_port`) sang Máy B qua `/api/message`.
   - Máy A mở endpoint `GET /api/file/:file_id` (kiểm tra query/header `room_hash`) và stream trực tiếp file từ ổ cứng ra HTTP response.
   - Trên Máy B, khi người dùng bấm `[Lưu file]`, Rust trên Máy B tải stream từ `http://<sender_ip>:<sender_port>/api/file/<file_id>` và ghi thẳng xuống đường dẫn người dùng chọn, đồng thời emit sự kiện `download-progress` (%) lên UI.

## 3. Cấu trúc Dữ liệu (Shared Payload)
```json
{
  "id": "uuid-v4",
  "item_type": "text | file",
  "sender_name": "MacBook-Pro",
  "sender_ip": "192.168.1.10",
  "sender_port": 51234,
  "timestamp": "14:32",
  "text_content": "Nội dung chữ nếu là text",
  "file_id": "uuid-file",
  "file_name": "baocao.xlsx",
  "file_size": 2457600
}
4. Tauri Commands (Frontend gọi xuống Rust)
connect_room(room_key: String, device_name: String) -> Result<ConnectionInfo, String>

disconnect_room() -> Result<(), String>

send_text(content: String) -> Result<SharedItem, String>

share_files(file_paths: Vec<String>) -> Result<Vec<SharedItem>, String>

download_file(item: SharedItem, save_path: String) -> Result<(), String>

toggle_always_on_top(enable: bool) -> Result<(), String>

5. Tauri Events (Rust bắn lên Frontend)
peers-updated: Trả về danh sách các máy đang cùng phòng Vec<PeerInfo>.

item-received: Trả về SharedItem mới nhận được từ máy khác.

download-progress: Trả về { id: String, progress: u8 } (0 -> 100).