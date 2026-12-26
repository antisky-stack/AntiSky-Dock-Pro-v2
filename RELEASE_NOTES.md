## 🧠 Tự phân tầng cấu hình máy cho AI tách nền Siêu nét (v2.3.29)

- **Tự nhận diện cấu hình máy (`isStrongAiHardware`):**
  - **Máy mạnh** (có WebGPU + `>= 8` luồng CPU + `>= 8GB RAM` + không bật Chế độ máy yếu): tự chạy **`1280px + isnet_fp16`** (xuất mask tới 1920px) trên WebGPU + Web Worker (`proxyToWorker: true`) — sắc nét tối đa mà không đứng UI.
  - **Máy trung bình / yếu** (hoặc khi fallback sang CPU WASM): tự hạ sang **`768px + isnet_quint8`** trên Web Worker — nhanh hơn 3–4×, nhẹ RAM 50%, chạy mượt không đứng hình.
