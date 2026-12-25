# AMRCV — Vision-Guided Mobile Robot Control

> **Academic project.** This repository contains student work developed as part of an academic robotics/vision project. It is shared for demonstration and educational purposes.

AMRCV is a web-based control station for a small differential-drive mobile robot. A YOLO26n gesture detector runs entirely in the browser (ONNX Runtime Web / WASM) on the webcam feed, maps hand gestures to movement commands, animates a 3D rover simulation, and sends each command over HTTP to an ESP32 wired to an L298N motor driver.

## Features

- **On-device gesture recognition**: `code/public/models/weights.onnx` (exported from `code/weights.pt`) runs locally in the browser — no server-side inference or cloud dependency.
- **7-class gesture mapping**:

  | Class | Rover command |
  |---|---|
  | 0 | Backward |
  | 1 | Forward-right |
  | 2 | Forward-left |
  | 5 | Forward |
  | no gestures of above | Stop |

  When no gesture is detected above the confidence threshold, the rover stops.
- **3D rover simulation** with manual controls (buttons or keyboard: `↓`, `Q`, `↑`, `E`, `←`, `→`, `Space`), an auto/AI mode, live detection overlays, and a command activity log.
- **ESP32 hardware link**: commands are POSTed as `{"command": "..."}` to `http://<esp32-ip>/command`, with an editable address and online/offline indicator in the header.
- **FreeRTOS firmware** for the ESP32 with dedicated Wi-Fi, HTTP server, and motor tasks plus a 1.2 s command watchdog fail-safe.

## Repository structure

- `code/` — React + Vite + Tailwind CSS v4 web application
  - `src/App.tsx` — UI, 3D rover simulation, command center, activity log
  - `src/yolo.ts` — ONNX Runtime Web inference and gesture-to-command mapping
  - `src/robotLink.ts` — ESP32 HTTP command sender
  - `public/models/weights.onnx` — browser-ready YOLO26n model
  - `public/ort/ort-wasm-simd-threaded.jsep.wasm` — ONNX Runtime Web WASM backend
  - `weights.pt` — source PyTorch weights
  - `esp32/` — PlatformIO firmware (`src/main.cpp`, `include/secrets.h`)
- `runs/` — sample prediction recordings

## Getting started

### Web app

```bash
cd code
pnpm install
pnpm dev
```

Open `http://localhost:8443`, click **Use webcam**, and allow camera access. Manual controls work without a webcam or ESP32.

To re-export the ONNX model from the PyTorch weights (requires Ultralytics, `onnx`, `onnxslim`):

```bash
cd code
python -c "from ultralytics import YOLO; YOLO('weights.pt').export(format='onnx', imgsz=640, simplify=True, dynamic=False, opset=17, end2end=True)"
```

### ESP32 + L298N

1. Fill in `WIFI_SSID` and `WIFI_PASSWORD` in `code/esp32/include/secrets.h`.
2. Wire the L298N to the ESP32 (defaults in `code/esp32/src/main.cpp`):
   - Motor A (left): `IN1=26`, `IN2=27`, `ENA=14`
   - Motor B (right): `IN3=25`, `IN4=33`, `ENB=12`
   - Common ground between ESP32 and L298N; external motor supply on L298N `+12V`.
3. Flash with PlatformIO:

   ```bash
   cd code/esp32
   pio run -t upload
   pio device monitor
   ```

4. Enter the IP printed in Serial into the ESP32 address field in the web UI.

## Notes

This is an academic prototype; it is not intended for safety-critical or production use. Always keep a clear area around the robot during testing.
