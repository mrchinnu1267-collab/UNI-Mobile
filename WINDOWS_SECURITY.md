# UNI Mobile — Windows Security & Code Signing Architecture

This document outlines the security architecture, Code Integrity compliance, Authenticode digital signing roadmap, and Microsoft Smart App Control / SmartScreen requirements for **UNI Mobile**.

---

## 1. Windows Security Systems Overview

Modern Windows 11 and Windows 10 installations utilize multiple layered security mechanisms to protect end users against unverified and malicious executables:

### 1. Microsoft Defender SmartScreen
SmartScreen performs cloud-based reputation checks on downloaded executables and installers. Unsigned binaries or binaries signed with newly issued certificates initially lack download reputation, triggering an informational warning:
> *"Windows protected your PC — Microsoft Defender SmartScreen prevented an unrecognized app from starting."*

### 2. Windows Smart App Control (SAC)
Smart App Control is an advanced Windows 11 security feature powered by Microsoft Defender cloud intelligence and Code Integrity policies. When SAC is in **Enforcement Mode (ON)**:
- Executables and dynamic-link libraries (.dll / .node) must be cryptographically signed by a trusted certificate, or
- Known to Microsoft's cloud telemetry as safe.
- Unsigned, unrecognized local binaries are prevented from executing (Code Integrity Event 3077).

---

## 2. Secure Development Architecture

To respect Windows security policies without modifying or weakening system defenses:

1. **Zero Policy Tampering:** UNI Mobile development does not disable SAC, disable Code Integrity enforcement, or tamper with Windows Defender policies.
2. **Local Component Isolation:** Frontend UI prototyping, TypeScript analysis, unit test suites, and Webpack/Vite production bundling execute cleanly in user-space Node.js without requiring unsigned native modules.
3. **Cloud-Hosted CI Compilation:** Native Rust compilation, link-time optimization (LTO), and NSIS/MSI installer packaging are executed inside clean, official Microsoft-managed GitHub Actions runners (`windows-latest`).

---

## 3. Code Signing Production Roadmap

For consumer and enterprise distribution, all desktop binaries (`uni-mobile.exe`, `uni-mobile_*_x64-setup.exe`, `uni-mobile_*_x64_en-US.msi`) must be digitally signed with a valid Microsoft Authenticode certificate.

### Recommended Signing Solutions

#### Solution A: Azure Trusted Signing (Microsoft Cloud HSM) — *Recommended*
Azure Trusted Signing is Microsoft's fully managed, cloud-native code signing service integrated directly with Windows Defender SmartScreen:
- **Zero Hardware Tokens:** Keys are stored in FIPS 140-2 Level 3 HSMs in Microsoft cloud.
- **Immediate SmartScreen Trust:** Rapidly accumulates reputation across Windows 11 and Windows 10 installations.
- **Native CI/CD Integration:** Integrates seamlessly into GitHub Actions via `azure/trusted-signing-action`.
- **Cost-Effective:** Pay-per-signature model rather than expensive annual physical token hardware leases.

#### Solution B: Standard or EV Hardware Token Authenticode
- Issued by trusted CAs (DigiCert, Sectigo, GlobalSign).
- Requires a FIPS-compliant USB crypto token (e.g. YubiKey 5 FIPS) or cloud HSM (Azure Key Vault).
- Signs binaries using Microsoft `signtool.exe` with SHA-256 digest and RFC 3161 timestamping.

---

## 4. GitHub Actions Automated Signing Integration

When release signing credentials are ready, add them to **GitHub Repository Secrets**:
- `AZURE_TENANT_ID`
- `AZURE_CLIENT_ID`
- `AZURE_CLIENT_SECRET`
- `ENDPOINT`
- `CODE_SIGNING_ACCOUNT_NAME`
- `CERTIFICATE_PROFILE_NAME`

### SignTool Command Syntax
```powershell
signtool.exe sign `
  /v `
  /fd SHA256 `
  /tr "http://timestamp.digicert.com" `
  /td SHA256 `
  /d "UNI Mobile" `
  /du "https://github.com/your-org/uni-mobile" `
  "path\to\uni-mobile.exe"
```

---

## 5. QA Verification of Unsigned Testing Builds

During initial pre-release and QA testing before the formal commercial certificate is applied:

### Verifying File Integrity via SHA-256
Every build artifact produced by the GitHub Actions pipeline is published with an accompanying `SHA256SUMS.txt`. Always verify the cryptographic digest before testing:
```powershell
Get-FileHash -Algorithm SHA256 .\uni-mobile_0.1.0_x64-setup.exe
```
Compare the output against the published hash in `SHA256SUMS.txt`.

### Unblocking Downloaded Web Artifacts
When downloaded via web browsers (Chrome, Edge), Windows attaches a "Mark of the Web" (Zone.Identifier) alternate data stream:
```powershell
# Inspect Zone.Identifier stream:
Get-Item .\uni-mobile_0.1.0_x64-setup.exe -Stream Zone.Identifier

# Remove Mark of the Web for legitimate internal testing:
Unblock-File -Path .\uni-mobile_0.1.0_x64-setup.exe
```
Alternatively, right-click the file in Windows File Explorer > **Properties** > check **Unblock** > click **Apply**.
