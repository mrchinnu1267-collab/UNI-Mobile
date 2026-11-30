# UNI Mobile — Installation & Setup Guide

This guide details system requirements, installer options, device connection instructions, and uninstallation procedures for **UNI Mobile**.

---

## 1. System Requirements

### Host PC (Windows)
- **Operating System:** Windows 11 or Windows 10 (64-bit, Version 2004 / Build 19041 or later)
- **Processor:** Intel Core i3 / AMD Ryzen 3 or higher
- **Memory:** 4 GB RAM minimum (8 GB recommended for 120 FPS high-bitrate streaming)
- **Graphics:** Direct3D 11 capable GPU (Intel HD Graphics 500+, NVIDIA GeForce GTX 750+, AMD Radeon R7+)
- **Runtime:** Microsoft Edge WebView2 Runtime (pre-installed on all Windows 11 and up-to-date Windows 10 PCs; automatically installed if absent)
- **Connectivity:** USB 2.0 or USB 3.0 port (USB 3.0 recommended for minimum latency) or 5 GHz Wi-Fi network

### Target Device (Android)
- **Operating System:** Android 7.0 (API Level 24) or higher (Android 11–15 recommended)
- **Developer Options:** "USB Debugging" must be enabled
- **Vendor-Specific Settings (if applicable):**
  - **Xiaomi / HyperOS / MIUI:** Enable "USB debugging (Security settings)" and "Install via USB".
  - **OPPO / Realme / OnePlus:** Enable "Disable permission monitoring".
  - **Vivo / iQOO:** Enable "USB debugging (Security settings)".

---

## 2. Choosing an Installer

UNI Mobile provides two official installer formats and a portable binary:

| Format | File Name Pattern | Recommended For | Privilege Required | Default Installation Path |
| :--- | :--- | :--- | :--- | :--- |
| **NSIS Setup** *(Recommended)* | `uni-mobile_<version>_x64-setup.exe` | Standard individual users & gamers | Standard User (No admin UAC prompt needed) | `%LOCALAPPDATA%\Programs\UNI Mobile` |
| **WiX MSI** | `uni-mobile_<version>_x64_en-US.msi` | Enterprise, corporate, IT administration | Administrator | `%ProgramFiles%\UNI Mobile` |
| **Portable** | `uni-mobile.exe` | Quick testing without installation | Standard User | Run from anywhere |

### Features Included in NSIS Installer:
- Creates **Desktop Shortcut** (`UNI Mobile.lnk`).
- Creates **Start Menu Program Group** (`UNI Mobile`).
- Registers clean uninstaller in Windows Settings > Installed apps.
- Bundles Google ADB platform binaries in `resources/`.

---

## 3. Installation Steps

### Option A: Standard NSIS Installer (Recommended)
1. Download `uni-mobile_<version>_x64-setup.exe` from the latest release.
2. Double-click the installer to launch setup.
3. Choose the destination folder (defaults to `%LOCALAPPDATA%\Programs\UNI Mobile`).
4. Select shortcut preferences (Desktop shortcut and Start menu entry).
5. Click **Install**. Setup completes in seconds.
6. Check **Run UNI Mobile** and click **Finish**.

### Option B: Enterprise MSI Installer (Silent Deployments)
For system administrators managing multiple workstations via Intune, SCCM, or group policy:
```cmd
msiexec /i uni-mobile_<version>_x64_en-US.msi /quiet /norestart
```

---

## 4. Connecting Your Android Device

### Step 1: Enable USB Debugging on Android
1. Open **Settings** on your Android phone.
2. Navigate to **About Phone** and tap **Build Number** 7 times until you see the message *"You are now a developer!"*.
3. Go back to **Settings** > **System** (or **Additional Settings**) > **Developer Options**.
4. Scroll down and toggle on **USB Debugging**.

### Step 2: Connect Phone to Windows PC
1. Connect your Android phone to the PC using a USB data cable.
2. On your phone screen, a prompt will appear:
   > *"Allow USB debugging? The computer's RSA key fingerprint is: ... "*
3. Check the box **"Always allow from this computer"** and tap **Allow**.

### Step 3: Launch UNI Mobile
1. Launch **UNI Mobile** from your Desktop or Start Menu.
2. In the **Device Selector** header, your phone model (e.g. `SM-S928B`, `Pixel 8 Pro`, `Xiaomi 14`) will appear automatically.
3. Select your device and click **Connect**.
4. The live screen mirror will stream immediately with sub-20ms latency.
5. Press **F1** in Fullscreen mode to engage emulator-grade Free Look mouse navigation.

---

## 5. Non-Conflicting Coexistence with UNI Controls

UNI Mobile is fully decoupled from UNI Controls:
- **Application Bundle ID:** `com.unimobile.desktop`
- **Application Data Folder:** `%APPDATA%\com.unimobile.desktop`
- **Browser LocalStorage:** Prefixed with `uni-mobile-*`
- **Executable Name:** `uni-mobile.exe`
- **Shortcuts:** `UNI Mobile.lnk`

Both applications can be installed and run simultaneously on the same Windows machine without file locks, configuration overwrites, or port collisions.

---

## 6. Uninstallation

To remove UNI Mobile:
1. Open Windows **Settings** (`Win + I`) > **Apps** > **Installed apps**.
2. Search for **UNI Mobile**.
3. Click the three dots `...` and select **Uninstall**.
4. Follow the uninstaller prompts. All program files and shortcuts are cleanly removed.
5. *(Optional)* To delete saved profiles and cached settings, delete `%APPDATA%\com.unimobile.desktop`.
