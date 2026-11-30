# UNI Mobile — Build & Compilation Guide

This document provides instructions for compiling, testing, and building **UNI Mobile** for Windows.

---

## 1. Prerequisites & Environment

### Developer Workstation
- **Operating System:** Windows 10 (Build 19041+) or Windows 11 (x64)
- **Node.js:** v20.x or v22.x LTS (recommended: v22.12.0+)
- **Package Manager:** npm (v10+)
- **Rust Toolchain:** `stable-x86_64-pc-windows-msvc` (Rust 1.78+)
- **Build Tools:** Visual Studio 2022 with **Desktop development with C++** (MSVC compiler, CMake, Windows 10/11 SDK)
- **Git:** Git for Windows (v2.40+)

---

## 2. Local Development Workflow

Due to Windows Smart App Control (SAC) policies on development laptops, certain generated intermediate compiler binaries (`build_script_build.exe`) may be blocked locally if unsigned. 

The application is structured so that **100% of frontend development, UI prototyping, type validation, unit tests, and production bundling run locally** on Windows without triggering Code Integrity blocks.

### Step 1: Install Dependencies
```powershell
npm install
# or for clean deterministic installs:
npm ci
```

### Step 2: Run Frontend Development Server
To develop and inspect the React 19 UI with hot-module replacement (HMR):
```powershell
npm run dev
```
Accessible at: `http://localhost:5173`

### Step 3: Run Typecheck
Validate the entire TypeScript codebase across components, hooks, and utilities:
```powershell
npx.cmd tsc --noEmit
```

### Step 4: Run Input & Navigation Engine Tests
Execute the unit test suite verifying the 120Hz Free Look relative navigation engine, F1 keyboard toggle state isolation, and zero phantom touch injection:
```powershell
npx.cmd tsx src/utils/relativeNavigation.test.mjs
```

### Step 5: Bundle Frontend for Production
Generate the optimized production web assets in `dist/`:
```powershell
npm.cmd run build
```

---

## 3. Remote Desktop Build (GitHub Actions CI/CD)

The desktop binary (`uni-mobile.exe`) and Windows installers (NSIS `.exe` and WiX `.msi`) are compiled in an automated, clean, cloud-hosted environment using GitHub Actions.

### Workflow Configuration
Located at [`.github/workflows/windows-build.yml`](.github/workflows/windows-build.yml).

### Runner Environment
- **Runner OS:** `windows-latest` (clean Microsoft-managed environment without Smart App Control interference)
- **Node Version:** 22.x
- **Rust Target:** `x86_64-pc-windows-msvc`
- **WiX Toolset v3:** Pre-installed on Windows runner for MSI generation

### CI Pipeline Steps
1. **Repository Checkout:** Clones the `UNI Mobile` repository.
2. **Environment Setup:** Installs Node.js 22 and the stable Rust MSVC toolchain.
3. **Dependency Caching:** Rust Cargo registry, Git index, and target output caching.
4. **Clean Install:** Executes `npm ci` ensuring exact lockfile parity.
5. **Quality Gates:**
   - `npx.cmd tsc --noEmit` (TypeScript static analysis)
   - `npx.cmd tsx src/utils/relativeNavigation.test.mjs` (Free Look & input test suite)
   - `npm.cmd run build` (Vite frontend production build)
6. **Desktop Compilation:** Executes `npm run tauri build` to compile `src-tauri` with release optimizations (`opt-level = "z"`, LTO, strip).
7. **Checksum Generation:** Automatically computes SHA-256 hashes of all generated artifacts into `SHA256SUMS.txt`.
8. **Artifact Upload:** Bundles installers and checksums into downloadable GitHub Actions release artifacts.

### Generated Release Artifacts
When the GitHub Actions pipeline finishes, download the `uni-mobile-windows-build` artifact containing:
- `uni-mobile_<version>_x64-setup.exe` (NSIS Standard Installer)
- `uni-mobile_<version>_x64_en-US.msi` (WiX Enterprise Installer)
- `uni-mobile.exe` (Standalone Portable Binary)
- `SHA256SUMS.txt` (Cryptographic verification checksums)

---

## 4. Local Desktop Build (Unrestricted Windows Machines)

If developing on a Windows machine where Smart App Control is in Evaluation mode or developer code execution is permitted:

```powershell
# Compile and package release installers locally:
npm run tauri build
```

Generated files will be located in:
`src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`.
