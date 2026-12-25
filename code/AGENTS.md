# AMRCV Control Station

React + Vite + Tailwind CSS v4 web app for vision-guided rover control. A YOLO26n
ONNX model detects hand gestures from the webcam, maps them to rover commands,
animates a 3D rover simulation, and sends each command over HTTP to an ESP32
wired to an L298N motor driver.

## Development Server

Run `pnpm dev` (Vite serves on `$PORT`, default 8443). Hot reload updates source
changes immediately. `pnpm build` produces the production bundle in `dist/`.

## Project Structure

- `src/main.tsx` - React entrypoint; imports `src/index.css` and mounts `src/App.tsx`
- `src/App.tsx` - Main UI: camera feed, YOLO overlay, 3D rover, command center, activity log
- `src/yolo.ts` - ONNX Runtime Web inference and class-to-command mapping
- `src/robotLink.ts` - HTTP command sender and ESP32 address/status handling
- `src/index.css` - Global CSS and Tailwind v4 theme tokens
- `public/models/weights.onnx` - Exported YOLO26n gesture detector (7 classes)
- `public/ort/ort-wasm-simd-threaded.jsep.wasm` - ONNX Runtime Web WASM backend
- `weights.pt` - Source PyTorch weights used to export `weights.onnx`
- `esp32/` - PlatformIO firmware (FreeRTOS tasks, HTTP server, L298N driver)
- `index.html`, `package.json`, `vite.config.ts` - Vite shell and config

## Dependencies

- Runtime: React 19, React DOM 19, onnxruntime-web 1.31.1
- Styling: Tailwind CSS v4 via `@tailwindcss/vite`
- Build tooling: Vite 8, TypeScript 5.7, `@vitejs/plugin-react`
- Formatting: oxfmt

## Styling

Tailwind CSS v4 is imported in `src/index.css` with `@import 'tailwindcss';`.
Use utility classes in JSX and keep theme customization in `src/index.css`.
Put global element styles inside `@layer base` so utility classes still apply.

## Code quality

- Use double quotes for strings containing apostrophes, or escape them in single-quoted strings.
- Ensure JSX tags are closed and braces are balanced.
- Export components as default exports.
