# UNI Mobile

**UNI Mobile** is a modern, high-performance Windows desktop application for Android device management, real-time screen mirroring, and emulator-grade gaming input control.

Built with **Tauri 2**, **Rust**, **React 19**, **TypeScript**, and **Vite**, UNI Mobile mirrors physical Android devices over USB (or Wi-Fi) with low-latency hardware H.264 video decoding and precise mouse, keyboard, and virtual touch injection.

This is an independent desktop application adapted from the UNI Controls architecture with an isolated application identity (`com.unimobile.desktop`), unique storage keys, and dedicated packaging.

---

## Key Features

- **High-Performance Screen Mirroring:** Hardware-accelerated H.264 video streaming via WebCodecs with dynamic bitrate and framerate control.
- **Physical Device USB & Wireless Connectivity:** Seamless device discovery, automatic ADB port forwarding, and pairing over USB and Wi-Fi.
- **Emulator-Grade Free Look & Relative Navigation:** Fullscreen-only cursor lock with smooth mouse navigation, inactivity damping, and an independent physical `F1` activation toggle.
- **On-Screen HUD Interaction Editor:** Visual touch overlay editor with normalized coordinates, custom key bindings, opacity controls, and profile persistence.
- **Zero-Second Emulator Overhead:** Operates directly on physical hardware without virtual machine or emulator latency.
- **Non-Conflicting Coexistence:** Fully decoupled data directories, registry entries, and local storage prefixes (`unimobile_*`) allowing side-by-side execution with UNI Controls.

---

## Application Architecture

```mermaid
graph TD
    subgraph Frontend ["Frontend (React 19 + TypeScript + Vite)"]
        UI["Main Desktop UI (App.tsx)"]
        CANVAS["WebCodecs H.264 Player (LiveMirrorCanvas.tsx)"]
        HUD["HUD Overlay & Controls Editor (HudInteractionEditor.tsx)"]
        INPUT_ENGINE["Relative Navigation & Click Engine"]
    end

    subgraph Backend ["Backend (Tauri 2 + Rust)"]
        CORE["Tauri Core & Command Router (lib.rs)"]
        ADB["ADB Manager & Discovery (android_devices.rs)"]
        STREAM["Video Stream Demuxer (video_receiver.rs)"]
        MAPPING["Coordinate Mapping Engine (coordinate_mapping.rs)"]
    end

    subgraph Device ["Android Phone (Physical Device)"]
        PHONE["Android OS (MediaProjection + Accessibility)"]
        COMPANION["UNI Mobile Companion Service (APK)"]
    end

    UI --> CORE
    CANVAS --> STREAM
    INPUT_ENGINE --> CORE
    CORE --> ADB
    ADB -->|USB / TCP Forward| PHONE
    STREAM -->|H.264 Packets| CANVAS
    CORE -->|Binary TCP Events| COMPANION
```

---

## Project Structure

```
UNI Mobile/
├── .github/
│   └── workflows/
│       └── windows-build.yml       # Automated GitHub Actions Windows CI/CD
├── public/                         # Static assets and icons
├── src/                            # React 19 frontend source code
│   ├── components/                 # Emulator toolbar, HUD editor, panels
│   ├── utils/                      # Navigation, click, coordinate & auth engines
│   ├── App.tsx                     # Main 3-zone application layout
│   ├── GamingViewerWindow.tsx      # Low-latency popout gaming viewport
│   ├── LiveMirrorCanvas.tsx        # WebCodecs canvas renderer
│   └── ScreenViewerWindow.tsx      # Standard mirror viewport
├── src-tauri/                      # Rust backend source code
│   ├── resources/                  # Bundled Google ADB tools & companion APK
│   ├── src/                        # Rust modules (ADB, video, coordinates)
│   ├── Cargo.toml                  # Rust package manifest (uni-mobile)
│   └── tauri.conf.json             # Tauri 2 configuration (com.unimobile.desktop)
├── BUILD.md                        # Compilation and development guide
├── INSTALLATION.md                 # User installation and setup guide
├── WINDOWS_SECURITY.md             # Code signing & Smart App Control architecture
├── RELEASE.md                      # Release lifecycle and checksums
└── DEPENDENCIES.md                 # Complete bill of materials & licenses
```

---

## Documentation Quick Links

- [BUILD.md](BUILD.md): Step-by-step instructions for local development and hosted CI.
- [INSTALLATION.md](INSTALLATION.md): Installation options, shortcuts, and troubleshooting.
- [WINDOWS_SECURITY.md](WINDOWS_SECURITY.md): Authenticode signing, Smart App Control, and SmartScreen documentation.
- [RELEASE.md](RELEASE.md): Release packaging, SHA-256 verification, and distribution.
- [DEPENDENCIES.md](DEPENDENCIES.md): Dependency audit and license declarations.
