# UNI Mobile — Release & Distribution Guide

This document defines the release lifecycle, version synchronization, automated artifact generation, SHA-256 checksum verification, and release checklists for **UNI Mobile**.

---

## 1. Release Lifecycle & Semantic Versioning

UNI Mobile follows **Semantic Versioning 2.0.0** (`MAJOR.MINOR.PATCH`):
- **MAJOR:** Breaking changes, fundamental architectural revisions, or major protocol overhauls.
- **MINOR:** New user features, newly supported devices, additional gaming mapping features.
- **PATCH:** Bug fixes, performance tuning, stability improvements, security updates.

### Synchronized Version Manifests
Before publishing a release, the version number must be updated across all 4 manifests:
1. `package.json`: `"version": "0.1.0"`
2. `package-lock.json`: `"version": "0.1.0"`
3. `src-tauri/Cargo.toml`: `version = "0.1.0"`
4. `src-tauri/tauri.conf.json`: `"version": "0.1.0"`

---

## 2. Triggering a Release Build

### Option A: Git Tag Trigger (Recommended)
Creating and pushing a Git tag starting with `v*` initiates the automated GitHub Actions release workflow:
```powershell
git tag -a v0.1.0 -m "Release v0.1.0: UNI Mobile independent desktop release"
git push origin v0.1.0
```

### Option B: Manual Workflow Dispatch
1. Open the repository on GitHub.
2. Navigate to **Actions** > **Build Windows Release**.
3. Click **Run workflow** > Select branch (`main`) > Click **Run workflow**.

---

## 3. Automated Packaging & Output Artifacts

The GitHub Actions workflow packages the application into three release variants and generates cryptographic digests:

```
Release Artifacts (uni-mobile-windows-build)
â”œâ”€â”€ uni-mobile_0.1.0_x64-setup.exe     # NSIS Windows Setup (Consumer Recommended)
â”œâ”€â”€ uni-mobile_0.1.0_x64_en-US.msi     # WiX Enterprise MSI Installer
â”œâ”€â”€ uni-mobile.exe                     # Standalone Portable Executable
â””â”€â”€ SHA256SUMS.txt                    # SHA-256 Cryptographic Hashes
```

---

## 4. Cryptographic Checksum Verification

Every released artifact is cryptographically hashed with SHA-256 during build time. Users and administrators can independently verify file integrity prior to installation.

### Example Contents of `SHA256SUMS.txt`:
```
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  uni-mobile_0.1.0_x64-setup.exe
4a8a08f09d37b73795649038408b5f330029b9f3ab15ef617300c19b02fa1e7a  uni-mobile_0.1.0_x64_en-US.msi
2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae  uni-mobile.exe
```

### Verification Script (PowerShell)
Run the following command in the directory containing the downloaded files:
```powershell
Get-FileHash -Algorithm SHA256 * | Format-Table Algorithm, Hash, Path
```
Compare against `SHA256SUMS.txt` to confirm that the downloaded files match the build output byte-for-byte.

---

## 5. Release QA Checklist

Before marking a GitHub Release as public:

- [ ] **Clean Installation:** Run `uni-mobile_*_x64-setup.exe` on a clean Windows 10/11 system.
- [ ] **Shortcuts:** Confirm that `UNI Mobile.lnk` appears on the Desktop and in the Start Menu.
- [ ] **Device Discovery:** Connect a physical Android phone over USB and verify immediate detection.
- [ ] **Video Stream:** Verify H.264 hardware decoding launches with smooth frame rates.
- [ ] **Free Look Navigation:** Press `F1` in Fullscreen mode. Verify pointer lock locks cursor and mouse movement smoothly rotates view. Press `F1` again to release.
- [ ] **Zero Phantom Touch:** Verify that entering/exiting Free Look does not trigger unwanted center-screen taps.
- [ ] **Coexistence:** If UNI Controls is installed on the same system, verify that launching UNI Mobile does not interfere with UNI Controls settings or running instances.
- [ ] **Clean Uninstallation:** Uninstall via Windows Settings and verify that shortcuts and executable files are removed.
