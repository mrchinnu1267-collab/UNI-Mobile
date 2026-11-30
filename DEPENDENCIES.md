# UNI Mobile — Dependency Audit & Bill of Materials

This document provides a comprehensive inventory of all third-party libraries, native dependencies, tools, and license declarations for **UNI Mobile**.

---

## 1. Architecture Stack Summary

| Layer | Primary Technology | Version | Purpose | License |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop Shell** | Tauri Core | 2.3.0 | Desktop windowing, IPC, system integration | MIT / Apache 2.0 |
| **Backend Runtime** | Rust | 1.78+ (MSVC) | Native systems performance, ADB communication, stream demuxing | MIT / Apache 2.0 |
| **Frontend Framework** | React | 19.0.0 | Declarative reactive UI | MIT |
| **Language & Typings**| TypeScript | 5.8.2 | Static type safety and contract enforcement | Apache 2.0 |
| **Frontend Tooling** | Vite | 6.2.0 | Development server, HMR, production bundler | MIT |
| **Styling Engine** | Tailwind CSS | 4.0.0 | Utility-first CSS styling | MIT |
| **Iconography** | Lucide React | 1.16.0 | Modern SVG iconography | ISC |
| **External Service** | Supabase JS | 2.49.1 | Optional cloud profile synchronization | MIT |
| **External Binary** | Google ADB | v35+ | Android Debug Bridge communication | Apache 2.0 |

---

## 2. Frontend Dependencies (`package.json`)

### Production Dependencies (`dependencies`)
```json
{
  "@supabase/supabase-js": "^2.49.1",
  "@tauri-apps/api": "^2.3.0",
  "@tauri-apps/plugin-process": "^2.2.0",
  "@tauri-apps/plugin-shell": "^2.2.0",
  "lucide-react": "^1.16.0",
  "react": "^19.0.0",
  "react-dom": "^19.0.0"
}
```

### Development Tooling (`devDependencies`)
```json
{
  "@tailwindcss/vite": "^4.0.0",
  "@tauri-apps/cli": "^2.3.0",
  "@types/node": "^22.13.10",
  "@types/react": "^19.0.10",
  "@types/react-dom": "^19.0.4",
  "@vitejs/plugin-react": "^4.3.4",
  "tailwindcss": "^4.0.0",
  "tsx": "^4.19.3",
  "typescript": "~5.8.2",
  "vite": "^6.2.0"
}
```

---

## 3. Rust Backend Dependencies (`src-tauri/Cargo.toml`)

```toml
[dependencies]
tauri = { version = "2.3.0", features = [] }
tauri-plugin-shell = "2"
tauri-plugin-process = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
base64 = "0.22"
image = { version = "0.25", default-features = false, features = ["jpeg", "png"] }

[build-dependencies]
tauri-build = { version = "2", features = [] }
```

---

## 4. Bundled External Binaries

Located in `src-tauri/resources/`:

### 1. Google Android Debug Bridge (`adb.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll`)
- **Origin:** Official Google Android SDK Platform-Tools
- **License:** Apache License 2.0
- **Purpose:** Manages USB and Wi-Fi socket communication with the physical Android device, executes companion APK installation, and handles port forwarding (`adb forward tcp:...`).
- **Attribution:** Android Open Source Project (AOSP), Google LLC.

### 2. UNI Mobile Companion Service (`uni-companion.apk` / `app-debug.apk`)
- **Origin:** Custom internal Android APK
- **Purpose:** Runs on the Android device to capture screen frames via `MediaProjection` API, encode them via hardware `MediaCodec`, and receive high-speed touch input events.

---

## 5. Security & Supply Chain Management

- **Lockfile Pinning:** All npm dependencies are strictly pinned in `package-lock.json` (Lockfile Version 3) with cryptographic integrity hashes (`sha512`).
- **Deterministic Installs:** CI and production builds utilize `npm ci` rather than `npm install` to prevent unreviewed package drift.
- **Cargo Dependency Pinning:** Rust dependencies are tracked in `src-tauri/Cargo.lock`.
- **License Compatibility:** All utilized libraries are permissible for distribution under permissive open-source licenses (MIT, Apache 2.0, ISC, BSD).
