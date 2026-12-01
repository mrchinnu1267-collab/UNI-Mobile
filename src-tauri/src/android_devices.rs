use serde::{Deserialize, Serialize};
use std::env;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AndroidDevice {
    pub serial: String,
    pub state: String,
    pub model: Option<String>,
    pub product: Option<String>,
    pub device: Option<String>,
    pub transport_id: Option<String>,
    pub authorized: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbScanResult {
    pub adb_available: bool,
    pub adb_path: Option<String>,
    pub adb_version: Option<String>,
    pub devices: Vec<AndroidDevice>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AdbForwardEntry {
    pub serial: String,
    pub local: String,
    pub remote: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbForwardResult {
    pub success: bool,
    pub serial: String,
    pub local_port: u16,
    pub remote_port: u16,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompanionCapabilities {
    pub screen_capture: bool,
    pub input_injection: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompanionHandshakeAck {
    pub r#type: String,
    pub protocol_version: u32,
    pub companion_version: String,
    pub capabilities: CompanionCapabilities,
    #[serde(default)]
    pub message: Option<String>,
}

fn push_candidate(candidates: &mut Vec<PathBuf>, path: PathBuf) {
    if !candidates.iter().any(|existing| existing == &path) {
        candidates.push(path);
    }
}

pub fn resolve_adb_path() -> Option<PathBuf> {
    // 1. `adb` on PATH (existing behavior)
    if let Some(path_value) = env::var_os("PATH") {
        for directory in env::split_paths(&path_value) {
            let candidate = directory.join("adb.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
            let candidate_unix = directory.join("adb");
            if candidate_unix.is_file() {
                return Some(candidate_unix);
            }
        }
    }

    if let Ok(android_home) = env::var("ANDROID_HOME") {
        let candidate = PathBuf::from(android_home)
            .join("platform-tools")
            .join("adb.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    if let Ok(sdk_root) = env::var("ANDROID_SDK_ROOT") {
        let candidate = PathBuf::from(sdk_root)
            .join("platform-tools")
            .join("adb.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    // 2. %LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        let candidate = PathBuf::from(local_app_data)
            .join("Android")
            .join("Sdk")
            .join("platform-tools")
            .join("adb.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    // 3. %USERPROFILE%\AppData\Local\Android\Sdk\platform-tools\adb.exe
    if let Ok(user_profile) = env::var("USERPROFILE") {
        let candidate = PathBuf::from(user_profile)
            .join("AppData")
            .join("Local")
            .join("Android")
            .join("Sdk")
            .join("platform-tools")
            .join("adb.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    // Installed application package resources & dev fallbacks
    if let Ok(exe) = env::current_exe() {
        if let Some(parent) = exe.parent() {
            let candidate = parent.join("resources").join("platform-tools").join("adb.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
            let candidate2 = parent.join("platform-tools").join("adb.exe");
            if candidate2.is_file() {
                return Some(candidate2);
            }
        }
    }

    if let Ok(cwd) = env::current_dir() {
        let candidate = cwd.join("src-tauri").join("resources").join("platform-tools").join("adb.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    None
}

static CACHED_ADB_PATH: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();

pub fn find_adb() -> Option<PathBuf> {
    CACHED_ADB_PATH.get_or_init(resolve_adb_path).clone()
}

fn create_adb_command(adb_path: &Path) -> Command {
    let mut cmd = Command::new(adb_path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

fn run_adb_args<I, S>(adb_path: &Path, args: I) -> Result<Output, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
{
    let mut cmd = create_adb_command(adb_path);
    cmd.args(args);
    cmd.output()
        .map_err(|e| format!("Failed to start ADB process: {e}"))
}

fn clean_value(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.replace('_', " "))
    }
}

pub fn parse_device_line(line: &str) -> Option<AndroidDevice> {
    let mut fields = line.split_whitespace();
    let serial = fields.next()?;
    let state = fields.next()?;

    if serial == "List" || serial.starts_with('*') || serial == "daemon" {
        return None;
    }

    let mut model = None;
    let mut product = None;
    let mut device = None;
    let mut transport_id = None;

    for field in fields {
        if let Some((key, value)) = field.split_once(':') {
            match key {
                "model" => model = clean_value(value),
                "product" => product = clean_value(value),
                "device" => device = clean_value(value),
                "transport_id" => transport_id = clean_value(value),
                _ => {}
            }
        }
    }

    Some(AndroidDevice {
        serial: serial.to_string(),
        state: state.to_string(),
        authorized: state == "device",
        model,
        product,
        device,
        transport_id,
    })
}

pub fn parse_forward_line(line: &str) -> Option<AdbForwardEntry> {
    let mut parts = line.split_whitespace();
    let serial = parts.next()?;
    let local = parts.next()?;
    let remote = parts.next()?;

    if serial.starts_with('*') || serial == "List" {
        return None;
    }

    Some(AdbForwardEntry {
        serial: serial.to_string(),
        local: local.to_string(),
        remote: remote.to_string(),
    })
}

fn empty_result(message: impl Into<String>) -> AdbScanResult {
    AdbScanResult {
        adb_available: false,
        adb_path: None,
        adb_version: None,
        devices: Vec::new(),
        message: message.into(),
    }
}

fn path_for_display(path: &Path) -> String {
    let comps: Vec<_> = path.components().map(|c| c.as_os_str().to_string_lossy()).collect();
    if comps.len() > 3 {
        let last_three = &comps[comps.len() - 3..];
        let mut truncated = String::from("…");
        for comp in last_three {
            truncated.push(std::path::MAIN_SEPARATOR);
            truncated.push_str(comp.as_ref());
        }
        truncated
    } else {
        path.to_string_lossy().into_owned()
    }
}

/// Finds Android Debug Bridge and lists USB or already-paired wireless devices.
#[tauri::command]
pub fn scan_android_devices() -> AdbScanResult {
    let Some(adb_path) = resolve_adb_path() else {
        return empty_result(
            "ADB not found on PATH or in the default Android SDK location.",
        );
    };

    let adb_version_output = match run_adb_args(&adb_path, ["version"]) {
        Ok(output) if output.status.success() => output,
        Ok(output) => {
            let err_raw = String::from_utf8_lossy(&output.stderr);
            let trimmed = err_raw.trim();
            let details: String = trimmed.chars().take(200).collect();
            return AdbScanResult {
                adb_available: false,
                adb_path: Some(path_for_display(&adb_path)),
                adb_version: None,
                devices: Vec::new(),
                message: format!("ADB was found but could not report its version: {}", details),
            };
        }
        Err(error) => {
            let details: String = error.chars().take(200).collect();
            return AdbScanResult {
                adb_available: false,
                adb_path: Some(path_for_display(&adb_path)),
                adb_version: None,
                devices: Vec::new(),
                message: format!("Could not start ADB: {}", details),
            };
        }
    };

    let version_text = String::from_utf8_lossy(&adb_version_output.stdout);
    let adb_version = version_text.lines().next().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);

    let device_output = match run_adb_args(&adb_path, ["devices", "-l"]) {
        Ok(output) if output.status.success() => output,
        Ok(output) => {
            let err_raw = String::from_utf8_lossy(&output.stderr);
            let trimmed = err_raw.trim();
            let details: String = trimmed.chars().take(200).collect();
            return AdbScanResult {
                adb_available: true,
                adb_path: Some(path_for_display(&adb_path)),
                adb_version,
                devices: Vec::new(),
                message: format!("ADB is installed, but device listing failed: {}", details),
            };
        }
        Err(error) => {
            let details: String = error.chars().take(200).collect();
            return AdbScanResult {
                adb_available: true,
                adb_path: Some(path_for_display(&adb_path)),
                adb_version,
                devices: Vec::new(),
                message: format!("ADB is installed, but could not scan devices: {}", details),
            };
        }
    };

    let output_text = String::from_utf8_lossy(&device_output.stdout);
    let devices: Vec<AndroidDevice> = output_text.lines().filter_map(parse_device_line).collect();

    let message = if devices.is_empty() {
        "ADB is ready. No Android devices were detected. Check the USB cable, USB debugging and the phone's authorization prompt. Previously paired wireless devices can also appear here.".to_string()
    } else {
        format!("ADB detected {} Android device(s).", devices.len())
    };

    AdbScanResult {
        adb_available: true,
        adb_path: Some(path_for_display(&adb_path)),
        adb_version,
        devices,
        message,
    }
}

/// Lists all active ADB port forwards, optionally filtered by device serial.
#[tauri::command]
pub fn list_adb_forwards(serial: Option<String>) -> Result<Vec<AdbForwardEntry>, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    let output = run_adb_args(&adb_path, ["forward", "--list"])?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Failed to list port forwards: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let forwards: Vec<AdbForwardEntry> = stdout
        .lines()
        .filter_map(parse_forward_line)
        .filter(|entry| {
            if let Some(ref target_serial) = serial {
                &entry.serial == target_serial
            } else {
                true
            }
        })
        .collect();

    Ok(forwards)
}

/// Verifies whether a specific device is still connected and authorized.
#[tauri::command]
pub fn verify_device_connection(serial: String) -> Result<AndroidDevice, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    let output = run_adb_args(&adb_path, ["devices", "-l"])?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Failed to inspect device state: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let device = stdout
        .lines()
        .filter_map(parse_device_line)
        .find(|d| d.serial == serial);

    match device {
        Some(dev) if dev.authorized => Ok(dev),
        Some(dev) => Err(format!(
            "Device {} is in '{}' state. Please unlock the phone and approve USB debugging.",
            dev.serial, dev.state
        )),
        None => Err(format!("Device {} is disconnected or not recognized by ADB.", serial)),
    }
}

/// Starts an ADB port forward from desktop port to Android companion port.
#[tauri::command]
pub fn start_adb_forward(serial: String, local_port: u16, remote_port: u16) -> Result<AdbForwardResult, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    verify_device_connection(serial.clone())?;

    let local_spec = format!("tcp:{}", local_port);
    let remote_spec = format!("tcp:{}", remote_port);

    let output = run_adb_args(
        &adb_path,
        ["-s", &serial, "forward", &local_spec, &remote_spec],
    )?;

    if output.status.success() {
        Ok(AdbForwardResult {
            success: true,
            serial,
            local_port,
            remote_port,
            message: format!("Forwarded local {} to device {}", local_spec, remote_spec),
        })
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("ADB forward failed: {}", stderr.trim()))
    }
}

/// Removes a specific ADB port forward on the target device.
#[tauri::command]
pub fn stop_adb_forward(serial: String, local_port: u16) -> Result<AdbForwardResult, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    let local_spec = format!("tcp:{}", local_port);
    let output = run_adb_args(
        &adb_path,
        ["-s", &serial, "forward", "--remove", &local_spec],
    )?;

    if output.status.success() {
        Ok(AdbForwardResult {
            success: true,
            serial,
            local_port,
            remote_port: 0,
            message: format!("Removed forward for {}", local_spec),
        })
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("ADB remove forward failed: {}", stderr.trim()))
    }
}

/// Removes all active ADB port forwards for the target device.
#[tauri::command]
pub fn stop_all_adb_forwards(serial: String) -> Result<String, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    let output = run_adb_args(
        &adb_path,
        ["-s", &serial, "forward", "--remove-all"],
    )?;

    if output.status.success() {
        Ok(format!("Removed all ADB forwards for device {}", serial))
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("ADB remove-all forward failed: {}", stderr.trim()))
    }
}

/// Installs the companion APK on the target device via ADB.
#[tauri::command]
pub fn install_companion_apk(serial: String, apk_path: Option<String>) -> Result<String, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    let resolved_path = if let Some(path) = apk_path {
        PathBuf::from(path)
    } else {
        let mut candidates = Vec::new();

        // 1. Check relative to current executable (installed application package)
        if let Ok(exe) = env::current_exe() {
            if let Some(parent) = exe.parent() {
                push_candidate(&mut candidates, parent.join("resources").join("app-debug.apk"));
                push_candidate(&mut candidates, parent.join("resources").join("companion-app.apk"));
                push_candidate(&mut candidates, parent.join("app-debug.apk"));
            }
        }

        // 2. Check current working directory & development locations
        if let Ok(cwd) = env::current_dir() {
            push_candidate(&mut candidates, cwd.join("src-tauri").join("resources").join("app-debug.apk"));
            push_candidate(&mut candidates, cwd.join("resources").join("app-debug.apk"));
            push_candidate(&mut candidates, cwd.join("android-companion").join("app").join("build").join("outputs").join("apk").join("debug").join("app-debug.apk"));
            push_candidate(&mut candidates, cwd.join("app-debug.apk"));
        }

        push_candidate(&mut candidates, PathBuf::from("android-companion/app/build/outputs/apk/debug/app-debug.apk"));
        push_candidate(&mut candidates, PathBuf::from("../android-companion/app/build/outputs/apk/debug/app-debug.apk"));
        push_candidate(&mut candidates, PathBuf::from("app-debug.apk"));

        candidates
            .into_iter()
            .find(|p| p.is_file())
            .ok_or_else(|| {
                "Companion APK not found in bundled resources or build output directory.".to_string()
            })?
    };

    if !resolved_path.is_file() {
        return Err(format!("APK file does not exist at: {}", resolved_path.display()));
    }

    verify_device_connection(serial.clone())?;

    let path_str = resolved_path.to_string_lossy().to_string();
    let output = run_adb_args(&adb_path, ["-s", &serial, "install", "-r", &path_str])?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);

    if output.status.success() && stdout.contains("Success") {
        Ok(format!("Companion APK installed successfully on {}.", serial))
    } else {
        let combined = format!("{} {}", stdout.trim(), stderr.trim());
        Err(format!("Installation failed: {}", combined.trim()))
    }
}

/// Launches the companion app on the target device using Android Activity Manager.
#[tauri::command]
pub fn launch_companion_app(serial: String) -> Result<String, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;

    verify_device_connection(serial.clone())?;

    let output = run_adb_args(
        &adb_path,
        [
            "-s",
            &serial,
            "shell",
            "am",
            "start",
            "-n",
            "com.unicontrols.companion/.MainActivity",
        ],
    )?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);

    if stdout.contains("Error:") || stderr.contains("Error:") {
        Err(format!(
            "Failed to launch app: {}. Ensure the companion APK is installed on the device.",
            stdout.trim()
        ))
    } else {
        Ok("UNI Mobile Companion launched on device.".to_string())
    }
}

/// Performs the Phase 2 TCP handshake over the forwarded local port.
#[tauri::command]
pub fn perform_companion_handshake(local_port: u16) -> Result<CompanionHandshakeAck, String> {
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpStream;
    use std::time::Duration;

    let target_addr = format!("127.0.0.1:{}", local_port);
    let socket_addr = target_addr
        .parse()
        .map_err(|e| format!("Invalid loopback address {target_addr}: {e}"))?;

    let mut stream = match TcpStream::connect_timeout(&socket_addr, Duration::from_secs(3)) {
        Ok(s) => s,
        Err(e) => {
            return Err(format!(
                "Connection failed on {target_addr}: {e}. Ensure ADB port forwarding is enabled (tcp:{local_port}) and the companion server is started on the phone."
            ));
        }
    };

    stream
        .set_read_timeout(Some(Duration::from_secs(3)))
        .map_err(|e| format!("Failed to set socket read timeout: {e}"))?;
    stream
        .set_write_timeout(Some(Duration::from_secs(3)))
        .map_err(|e| format!("Failed to set socket write timeout: {e}"))?;

    // Desktop sends newline-delimited JSON hello message
    let handshake_payload = "{\"type\":\"hello\",\"protocolVersion\":1}\n";
    stream
        .write_all(handshake_payload.as_bytes())
        .map_err(|e| format!("Failed to send hello to companion: {e}"))?;
    stream
        .flush()
        .map_err(|e| format!("Failed to flush stream: {e}"))?;

    let mut reader = BufReader::new(stream);
    let mut response_line = String::new();
    reader
        .read_line(&mut response_line)
        .map_err(|e| format!("Failed to read handshake response from companion: {e}"))?;

    let trimmed = response_line.trim();
    if trimmed.is_empty() {
        return Err("Companion server returned an empty response.".to_string());
    }

    let parsed: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("Malformed JSON from companion: {e} (Raw: {trimmed})"))?;

    if let Some(msg_type) = parsed.get("type").and_then(|t| t.as_str()) {
        if msg_type == "error" {
            let error_msg = parsed.get("message").and_then(|m| m.as_str()).unwrap_or("Unknown error");
            let error_code = parsed.get("code").and_then(|c| c.as_str()).unwrap_or("UNKNOWN");
            return Err(format!("Companion server rejected handshake [{error_code}]: {error_msg}"));
        }
    }

    let ack: CompanionHandshakeAck = serde_json::from_str(trimmed)
        .map_err(|e| format!("Invalid handshake response structure: {e} (Raw: {trimmed})"))?;

    if ack.r#type != "hello_ack" {
        return Err(format!("Expected message type 'hello_ack', received '{}'", ack.r#type));
    }

    if ack.protocol_version != 1 {
        return Err(format!("Incompatible companion protocol version: {}", ack.protocol_version));
    }

    COMPANION_VERIFIED.store(true, std::sync::atomic::Ordering::Relaxed);
    Ok(ack)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InputAckResponse {
    pub r#type: String,
    pub action: String,
    pub success: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundAppResponse {
    pub r#type: String,
    pub package_name: String,
}

#[tauri::command]
pub fn send_input_tap(port: Option<u16>, x: f32, y: f32, duration: Option<u64>) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_tap",
        "x": x,
        "y": y,
        "duration": duration.unwrap_or(50)
    });
    send_companion_command(target_port, &payload.to_string())
}

#[tauri::command]
pub fn send_input_swipe(
    port: Option<u16>,
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
    duration: Option<u64>,
) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_swipe",
        "startX": start_x,
        "startY": start_y,
        "endX": end_x,
        "endY": end_y,
        "duration": duration.unwrap_or(200)
    });
    send_companion_command(target_port, &payload.to_string())
}

#[tauri::command]
pub fn send_relative_pan(
    delta_x: f64,
    delta_y: f64,
    viewport_w: f64,
    viewport_h: f64,
    sensitivity_x: f64,
    sensitivity_y: f64,
    invert_y: bool,
    responsiveness: u32,
    port: Option<u16>,
) -> Result<InputAckResponse, String> {
    if let Some(vector) = crate::coordinate_mapping::calculate_relative_pan(
        delta_x,
        delta_y,
        viewport_w,
        viewport_h,
        sensitivity_x,
        sensitivity_y,
        invert_y,
        responsiveness,
    ) {
        send_input_swipe(
            port,
            vector.start_x,
            vector.start_y,
            vector.end_x,
            vector.end_y,
            Some(vector.duration_ms),
        )
    } else {
        // Stationary or within deadzone
        Ok(InputAckResponse {
            r#type: "ack".to_string(),
            action: "relative_pan_stationary".to_string(),
            success: true,
        })
    }
}

#[tauri::command]
pub fn send_input_drag(
    port: Option<u16>,
    points: Vec<serde_json::Value>,
    duration: Option<u64>,
) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_drag",
        "points": points,
        "duration": duration.unwrap_or(300)
    });
    send_companion_command(target_port, &payload.to_string())
}

#[tauri::command]
pub fn send_input_long_press(
    port: Option<u16>,
    x: f32,
    y: f32,
    duration: Option<u64>,
) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_long_press",
        "x": x,
        "y": y,
        "duration": duration.unwrap_or(600)
    });
    send_companion_command(target_port, &payload.to_string())
}



#[tauri::command]
pub fn send_input_key(port: Option<u16>, key_code: Option<i64>, key: Option<String>) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_key",
        "keyCode": key_code,
        "key": key
    });
    let serialized = payload.to_string();
    match send_companion_command(target_port, &serialized) {
        Ok(ack) if ack.success => Ok(ack),
        _ => dispatch_adb_input_fallback(&serialized),
    }
}

#[tauri::command]
pub fn send_input_zoom(port: Option<u16>, zoom_in: bool, center_x: Option<f32>, center_y: Option<f32>, duration: Option<u64>) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_zoom",
        "zoomIn": zoom_in,
        "centerX": center_x.unwrap_or(0.5),
        "centerY": center_y.unwrap_or(0.5),
        "duration": duration.unwrap_or(150)
    });
    send_companion_command(target_port, &payload.to_string())
}

#[tauri::command]
pub fn send_input_touch_down(port: Option<u16>, x: f32, y: f32) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_down",
        "x": x,
        "y": y
    });
    let serialized = payload.to_string();
    match send_companion_command(target_port, &serialized) {
        Ok(ack) if ack.success => Ok(ack),
        _ => dispatch_adb_input_fallback(&serialized),
    }
}

#[tauri::command]
pub fn send_input_touch_up(port: Option<u16>, x: f32, y: f32) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_up",
        "x": x,
        "y": y
    });
    let serialized = payload.to_string();
    match send_companion_command(target_port, &serialized) {
        Ok(ack) if ack.success => Ok(ack),
        _ => dispatch_adb_input_fallback(&serialized),
    }
}

#[tauri::command]
pub fn send_input_touch_move(port: Option<u16>, x: f32, y: f32) -> Result<InputAckResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "input_move",
        "x": x,
        "y": y
    });
    let serialized = payload.to_string();
    match send_companion_command(target_port, &serialized) {
        Ok(ack) if ack.success => Ok(ack),
        _ => dispatch_adb_input_fallback(&serialized),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDisplayInfo {
    pub width: u32,
    pub height: u32,
    pub rotation: u32,
    pub is_landscape: bool,
}

#[tauri::command]
pub fn get_device_display_info(serial: Option<String>) -> Result<DeviceDisplayInfo, String> {
    // 1. Fast cache check (30s TTL) to avoid blocking input injection with synchronous dumpsys
    {
        let cache = CACHED_DISPLAY_INFO.lock().unwrap();
        if let Some((ref info, ref timestamp)) = *cache {
            if timestamp.elapsed() < std::time::Duration::from_secs(30) {
                return Ok(info.clone());
            }
        }
    }

    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = {
        let mut cache = CACHED_ADB_SERIAL.lock().unwrap();
        if let Some(ref s) = serial {
            *cache = Some(s.clone());
            Some(s.clone())
        } else if let Some(ref s) = *cache {
            Some(s.clone())
        } else {
            let found = scan_android_devices().devices.into_iter().find(|d| d.authorized).map(|d| d.serial);
            if let Some(ref f) = found {
                *cache = Some(f.clone());
            }
            found
        }
    };

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Some(ref s) = target_serial {
        cmd.args(["-s", s]);
    }
    cmd.args(["shell", "dumpsys", "display"]);

    let output = cmd.output().map_err(|e| format!("Failed to query dumpsys display: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);

    // Check mCurrentOrientation first (1 = 90 deg landscape, 3 = 270 deg landscape)
    let mut current_orient = None;
    for line in stdout.lines() {
        if line.contains("mCurrentOrientation=") {
            if let Some(val_str) = line.split("mCurrentOrientation=").nth(1) {
                if let Some(digit) = val_str.trim().chars().next().and_then(|c| c.to_digit(10)) {
                    current_orient = Some(digit);
                }
            }
        }
    }

    // Prioritize mOverrideDisplayInfo as it reflects the currently active window/game rotation
    let mut parsed_info = None;
    for line in stdout.lines() {
        if line.contains("mOverrideDisplayInfo") {
            if let Some(info) = parse_display_info_line(line, current_orient) {
                parsed_info = Some(info);
                break;
            }
        }
    }

    // Fall back to DisplayDeviceInfo if mOverrideDisplayInfo was absent
    if parsed_info.is_none() {
        for line in stdout.lines() {
            if line.contains("DisplayDeviceInfo") {
                if let Some(info) = parse_display_info_line(line, current_orient) {
                    parsed_info = Some(info);
                    break;
                }
            }
        }
    }

    let result = parsed_info.unwrap_or_else(|| {
        let is_land = current_orient == Some(1) || current_orient == Some(3);
        DeviceDisplayInfo {
            width: if is_land { 2712 } else { 1220 },
            height: if is_land { 1220 } else { 2712 },
            rotation: current_orient.unwrap_or(0),
            is_landscape: is_land,
        }
    });

    // Update cache
    {
        let mut cache = CACHED_DISPLAY_INFO.lock().unwrap();
        *cache = Some((result.clone(), std::time::Instant::now()));
    }

    Ok(result)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamFramerateResponse {
    pub success: bool,
    pub target_fps: u32,
    pub measured_display_fps: f32,
}

#[tauri::command]
pub fn set_stream_framerate(fps: u32, port: Option<u16>) -> Result<StreamFramerateResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "set_stream_framerate",
        "fps": fps
    });

    let mut stream = TcpStream::connect(format!("127.0.0.1:{target_port}"))
        .map_err(|e| format!("Failed to connect to companion at 127.0.0.1:{target_port}: {e}"))?;

    stream
        .set_read_timeout(Some(Duration::from_millis(1500)))
        .map_err(|e| format!("Failed to set read timeout: {e}"))?;
    stream
        .set_write_timeout(Some(Duration::from_millis(1500)))
        .map_err(|e| format!("Failed to set write timeout: {e}"))?;

    let message = format!("{}\n", payload.to_string());
    stream
        .write_all(message.as_bytes())
        .map_err(|e| format!("Failed to write command to companion: {e}"))?;
    stream.flush().map_err(|e| format!("Failed to flush stream: {e}"))?;

    let mut reader = BufReader::new(stream);
    let mut response_line = String::new();
    reader
        .read_line(&mut response_line)
        .map_err(|e| format!("Failed to read response from companion: {e}"))?;

    let trimmed = response_line.trim();
    let parsed: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("Failed to parse response JSON '{trimmed}': {e}"))?;

    let success = parsed.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
    let target_fps = parsed.get("targetFps").and_then(|v| v.as_u64()).unwrap_or(fps as u64) as u32;
    let measured_display_fps = parsed.get("measuredDisplayFps").and_then(|v| v.as_f64()).unwrap_or(60.0) as f32;

    Ok(StreamFramerateResponse {
        success,
        target_fps,
        measured_display_fps,
    })
}

#[tauri::command]
pub fn request_stream_keyframe(app_handle: AppHandle, port: Option<u16>) -> Result<bool, String> {
    if crate::video_receiver::dispatch_cached_keyframe(&app_handle) {
        return Ok(true);
    }

    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "request_keyframe"
    });

    let mut stream = TcpStream::connect(format!("127.0.0.1:{target_port}"))
        .map_err(|e| format!("Failed to connect to companion at 127.0.0.1:{target_port}: {e}"))?;

    stream
        .set_read_timeout(Some(Duration::from_millis(1500)))
        .map_err(|e| format!("Failed to set read timeout: {e}"))?;
    stream
        .set_write_timeout(Some(Duration::from_millis(1500)))
        .map_err(|e| format!("Failed to set write timeout: {e}"))?;

    let message = format!("{}\n", payload.to_string());
    stream
        .write_all(message.as_bytes())
        .map_err(|e| format!("Failed to write command to companion: {e}"))?;
    stream.flush().map_err(|e| format!("Failed to flush stream: {e}"))?;

    let mut reader = BufReader::new(stream);
    let mut response_line = String::new();
    reader
        .read_line(&mut response_line)
        .map_err(|e| format!("Failed to read response from companion: {e}"))?;

    let trimmed = response_line.trim();
    let parsed: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("Failed to parse response JSON '{trimmed}': {e}"))?;

    let success = parsed.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
    Ok(success)
}

#[tauri::command]
pub fn get_foreground_app(port: Option<u16>, serial: Option<String>) -> Result<ForegroundAppResponse, String> {
    let target_port = port.unwrap_or(28100);
    let payload = serde_json::json!({
        "type": "get_foreground_app"
    });

    // 1. Try companion TCP query first (low latency, official AccessibilityService)
    if let Ok(mut stream) = TcpStream::connect(format!("127.0.0.1:{target_port}")) {
        let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
        let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
        let message = format!("{}\n", payload.to_string());
        if stream.write_all(message.as_bytes()).is_ok() {
            let mut reader = BufReader::new(stream);
            let mut response_line = String::new();
            if reader.read_line(&mut response_line).is_ok() {
                let trimmed = response_line.trim();
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(trimmed) {
                    if let Some(pkg) = parsed.get("packageName").and_then(|p| p.as_str()) {
                        if pkg != "unknown" && !pkg.is_empty() && !pkg.starts_with("com.motorola.gamemode") && !pkg.starts_with("com.android.systemui") {
                            return Ok(ForegroundAppResponse {
                                r#type: "foreground_app_ack".to_string(),
                                package_name: pkg.to_string(),
                            });
                        }
                    }
                }
            }
        }
    }

    // 2. Fallback to ADB inspection if companion doesn't know yet
    if let Some(s) = serial {
        if let Some(adb_path) = find_adb() {
            if let Ok(output) = run_adb_args(&adb_path, ["-s", &s, "shell", "dumpsys", "window"]) {
                let stdout = String::from_utf8_lossy(&output.stdout);
                for line in stdout.lines() {
                    if line.contains("mCurrentFocus") || line.contains("mFocusedApp") {
                        if let Some(part) = line.split("u0 ").nth(1) {
                            if let Some(pkg) = part.split('/').next() {
                                let clean_pkg = pkg.trim();
                                if !clean_pkg.is_empty() && !clean_pkg.starts_with('{') {
                                    return Ok(ForegroundAppResponse {
                                        r#type: "foreground_app_ack".to_string(),
                                        package_name: clean_pkg.to_string(),
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(ForegroundAppResponse {
        r#type: "foreground_app_ack".to_string(),
        package_name: "unknown".to_string(),
    })
}

/// Connects to a wireless Android device using ADB over TCP/IP (e.g., 192.168.1.50:5555).
#[tauri::command]
pub fn connect_wireless_device(address: String) -> Result<String, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;
    let target = address.trim();
    if target.is_empty() {
        return Err("IP address or host:port cannot be empty".to_string());
    }
    let full_address = if target.contains(':') {
        target.to_string()
    } else {
        format!("{}:5555", target)
    };

    let output = run_adb_args(&adb_path, ["connect", &full_address])?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{} {}", stdout.trim(), stderr.trim());

    if combined.contains("connected to") || combined.contains("already connected") {
        Ok(format!("Successfully connected to wireless device at {}", full_address))
    } else {
        Err(format!("Wireless connection failed: {}", combined.trim()))
    }
}

/// Disconnects a wireless Android device using ADB.
#[tauri::command]
pub fn disconnect_wireless_device(address: String) -> Result<String, String> {
    let adb_path = find_adb().ok_or_else(|| "ADB executable was not found.".to_string())?;
    let target = address.trim();
    let output = run_adb_args(&adb_path, ["disconnect", target])?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(format!("Disconnected: {}", stdout.trim()))
}

static COMPANION_CLIENT: Mutex<Option<TcpStream>> = Mutex::new(None);
static COMPANION_VERIFIED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static CACHED_ADB_SERIAL: Mutex<Option<String>> = Mutex::new(None);
static CACHED_DISPLAY_INFO: Mutex<Option<(DeviceDisplayInfo, std::time::Instant)>> = Mutex::new(None);

pub struct AdbShellStream {
    child: Option<std::process::Child>,
    stdin: Option<std::process::ChildStdin>,
    serial: Option<String>,
}

impl AdbShellStream {
    pub const fn new() -> Self {
        Self {
            child: None,
            stdin: None,
            serial: None,
        }
    }

    pub fn execute(&mut self, adb: &Path, serial: Option<&str>, command: &str) -> Result<(), String> {
        let current_serial = serial.map(|s| s.to_string());
        let needs_spawn = self.stdin.is_none() || self.serial != current_serial;

        if needs_spawn {
            self.close();
            let mut cmd = Command::new(adb);
            if let Some(s) = serial {
                cmd.args(["-s", s]);
            }
            cmd.args(["shell"]);
            cmd.stdin(std::process::Stdio::piped());
            cmd.stdout(std::process::Stdio::null());
            cmd.stderr(std::process::Stdio::null());

            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            }

            let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn adb shell: {e}"))?;
            let stdin = child.stdin.take().ok_or_else(|| "Failed to capture shell stdin".to_string())?;

            self.child = Some(child);
            self.stdin = Some(stdin);
            self.serial = current_serial;
        }

        if let Some(ref mut stdin) = self.stdin {
            let line = format!("{}\n", command.trim());
            if let Err(e) = stdin.write_all(line.as_bytes()).and_then(|_| stdin.flush()) {
                self.close();
                return Err(format!("ADB shell write error: {e}"));
            }
            Ok(())
        } else {
            Err("ADB shell stdin not available".to_string())
        }
    }

    pub fn close(&mut self) {
        if let Some(mut stdin) = self.stdin.take() {
            let _ = stdin.write_all(b"exit\n");
            let _ = stdin.flush();
        }
        if let Some(ref mut child) = self.child {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.child = None;
        self.stdin = None;
        self.serial = None;
    }
}

static ADB_SHELL_STREAM: Mutex<AdbShellStream> = Mutex::new(AdbShellStream::new());

#[tauri::command]
pub fn close_adb_shell_stream() {
    if let Ok(mut stream) = ADB_SHELL_STREAM.lock() {
        stream.close();
    }
}

pub fn parse_display_info_line(line: &str, current_orient: Option<u32>) -> Option<DeviceDisplayInfo> {
    let mut width = 0u32;
    let mut height = 0u32;
    let mut rotation = current_orient.unwrap_or(0);

    if let Some(real_idx) = line.find("real ") {
        let after = &line[real_idx + 5..];
        if let Some((w_str, rest)) = after.split_once(" x ") {
            if let Ok(w) = w_str.trim().parse::<u32>() {
                width = w;
                if let Some(h_end) = rest.find(|c: char| !c.is_ascii_digit()) {
                    if let Ok(h) = rest[..h_end].trim().parse::<u32>() {
                        height = h;
                    }
                } else if let Ok(h) = rest.trim().parse::<u32>() {
                    height = h;
                }
            }
        }
    } else if let Some(idx) = line.find(" x ") {
        let before = &line[..idx];
        let after = &line[idx + 3..];
        if let Some(w_start) = before.rfind(|c: char| !c.is_ascii_digit()) {
            if let Ok(w) = before[w_start + 1..].trim().parse::<u32>() {
                width = w;
            }
        }
        if let Some(h_end) = after.find(|c: char| !c.is_ascii_digit()) {
            if let Ok(h) = after[..h_end].trim().parse::<u32>() {
                height = h;
            }
        } else if let Ok(h) = after.trim().parse::<u32>() {
            height = h;
        }
    }

    if let Some(rot_idx) = line.find("rotation ") {
        let after = &line[rot_idx + 9..];
        if let Some(rot_char) = after.chars().next() {
            if let Some(digit) = rot_char.to_digit(10) {
                rotation = digit;
            }
        }
    }

    if width > 0 && height > 0 {
        let is_landscape = current_orient == Some(1) || current_orient == Some(3) || rotation == 1 || rotation == 3 || width > height;
        let (final_w, final_h) = if is_landscape {
            (width.max(height), width.min(height))
        } else {
            (width.min(height), width.max(height))
        };
        let final_rot = if is_landscape {
            if rotation == 1 || rotation == 3 { rotation } else { current_orient.unwrap_or(1) }
        } else {
            if rotation == 0 || rotation == 2 { rotation } else { current_orient.unwrap_or(0) }
        };

        Some(DeviceDisplayInfo {
            width: final_w,
            height: final_h,
            rotation: final_rot,
            is_landscape,
        })
    } else {
        None
    }
}

#[tauri::command]
pub fn open_screen_viewer(app: AppHandle) -> Result<(), String> {
    let _ = crate::video_receiver::start_video_stream(app.clone(), None, Some(crate::video_receiver::VIDEO_PORT), None, None);

    if let Some(window) = app.get_webview_window("screen-viewer") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(&app, "screen-viewer", WebviewUrl::App("index.html?view=viewer#viewer".into()))
        .title("UNI Mobile — Screen Viewer")
        .inner_size(900.0, 750.0)
        .min_inner_size(400.0, 400.0)
        .background_color(tauri::utils::config::Color(5, 7, 12, 255))
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to create viewer window: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn open_gaming_viewer(app: AppHandle) -> Result<(), String> {
    let _ = crate::video_receiver::start_video_stream(app.clone(), None, Some(crate::video_receiver::VIDEO_PORT), None, None);

    if let Some(window) = app.get_webview_window("gaming-viewer") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(&app, "gaming-viewer", WebviewUrl::App("index.html?view=gaming#gaming".into()))
        .title("UNI Mobile — Gaming Screen")
        .inner_size(1280.0, 720.0)
        .min_inner_size(600.0, 400.0)
        .background_color(tauri::utils::config::Color(5, 7, 12, 255))
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to create gaming window: {e}"))?;

    Ok(())
}

fn send_companion_command(port: u16, json_str: &str) -> Result<InputAckResponse, String> {
    // If companion handshake has not succeeded, immediately dispatch to ADB fallback
    // to avoid a 500ms TCP read_line hang on forwarded ports where no companion is listening.
    if !COMPANION_VERIFIED.load(std::sync::atomic::Ordering::Relaxed) {
        return dispatch_adb_input_fallback(json_str);
    }

    let mut client_lock = COMPANION_CLIENT.lock().unwrap();

    let mut stream = if let Some(s) = client_lock.take() {
        s
    } else {
        match TcpStream::connect(format!("127.0.0.1:{port}")) {
            Ok(s) => {
                let _ = s.set_nodelay(true);
                let _ = s.set_read_timeout(Some(Duration::from_millis(50)));
                let _ = s.set_write_timeout(Some(Duration::from_millis(50)));
                s
            }
            Err(_) => {
                COMPANION_VERIFIED.store(false, std::sync::atomic::Ordering::Relaxed);
                return dispatch_adb_input_fallback(json_str);
            }
        }
    };

    let message = format!("{json_str}\n");
    let send_success = stream.write_all(message.as_bytes()).and_then(|_| stream.flush()).is_ok();

    if !send_success {
        COMPANION_VERIFIED.store(false, std::sync::atomic::Ordering::Relaxed);
        return dispatch_adb_input_fallback(json_str);
    }

    let mut reader = BufReader::new(&stream);
    let mut response_line = String::new();
    let read_res = reader.read_line(&mut response_line);

    if read_res.is_err() || response_line.trim().is_empty() {
        COMPANION_VERIFIED.store(false, std::sync::atomic::Ordering::Relaxed);
        return dispatch_adb_input_fallback(json_str);
    }

    // Keep active stream alive in pool for next low-latency command
    *client_lock = Some(stream);

    let trimmed = response_line.trim();
    let parsed: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("Malformed JSON response: {e} (Raw: {trimmed})"))?;

    if let Some(msg_type) = parsed.get("type").and_then(|t| t.as_str()) {
        if msg_type == "error" {
            let msg = parsed.get("message").and_then(|m| m.as_str()).unwrap_or("Unknown error");
            return Err(msg.to_string());
        }
    }

    let ack: InputAckResponse = serde_json::from_str(trimmed)
        .map_err(|e| format!("Invalid input ack structure: {e}"))?;

    Ok(ack)
}

fn get_required_coord(val: &serde_json::Value, keys: &[&str]) -> Result<f64, String> {
    for k in keys {
        if let Some(num) = val.get(*k).and_then(|v| v.as_f64()) {
            if num.is_finite() {
                return Ok(num);
            }
        }
    }
    Err(format!("Missing or invalid numeric coordinate field (expected one of: {:?})", keys))
}

fn dispatch_adb_input_fallback(json_str: &str) -> Result<InputAckResponse, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found for input injection".to_string())?;
    let parsed: serde_json::Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Invalid JSON: {e}"))?;

    let cmd_type = parsed.get("type").and_then(|t| t.as_str()).unwrap_or("");
    let mut adb_cmd = Command::new(&adb);

    // Retrieve or cache target serial to avoid running synchronous `adb devices -l` on every single input event
    let target_serial = {
        let mut cache = CACHED_ADB_SERIAL.lock().unwrap();
        if let Some(ref s) = *cache {
            Some(s.clone())
        } else {
            let found = scan_android_devices().devices.into_iter().find(|d| d.authorized).map(|d| d.serial);
            if let Some(ref f) = found {
                *cache = Some(f.clone());
            }
            found
        }
    };

    let serial = match target_serial {
        Some(s) => s,
        None => return Err("Device not connected: No authorized Android device detected over USB.".to_string()),
    };
    adb_cmd.args(["-s", &serial]);

    let disp_info = get_device_display_info(Some(serial.clone())).unwrap_or(DeviceDisplayInfo {
        width: 1220,
        height: 2712,
        rotation: 0,
        is_landscape: false,
    });
    let max_w = disp_info.width as f64;
    let max_h = disp_info.height as f64;

    let start_inst = std::time::Instant::now();
    let epoch_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();

    // Parse coordinates strictly without fallback defaults to prevent phantom touches
    let shell_command = match cmd_type {
        "input_tap" => {
            let x = get_required_coord(&parsed, &["x", "norm_x"])?.clamp(0.0, 1.0);
            let y = get_required_coord(&parsed, &["y", "norm_y"])?.clamp(0.0, 1.0);
            let target_w = max_w.max(1.0);
            let target_h = max_h.max(1.0);
            let px = ((x * target_w).round() as i32).clamp(0, (target_w as i32) - 1);
            let py = ((y * target_h).round() as i32).clamp(0, (target_h as i32) - 1);
            Some(format!("input tap {} {}", px, py))
        }
        "input_down" | "touch_down" => {
            let x = get_required_coord(&parsed, &["x", "norm_x"])?.clamp(0.0, 1.0);
            let y = get_required_coord(&parsed, &["y", "norm_y"])?.clamp(0.0, 1.0);
            let px = (x * max_w).round() as i32;
            let py = (y * max_h).round() as i32;
            Some(format!("input motionevent DOWN {} {}", px, py))
        }
        "input_up" | "touch_up" => {
            let x = get_required_coord(&parsed, &["x", "norm_x"])?.clamp(0.0, 1.0);
            let y = get_required_coord(&parsed, &["y", "norm_y"])?.clamp(0.0, 1.0);
            let px = (x * max_w).round() as i32;
            let py = (y * max_h).round() as i32;
            Some(format!("input motionevent UP {} {}", px, py))
        }
        "input_move" | "touch_move" => {
            let x = get_required_coord(&parsed, &["x", "norm_x"])?.clamp(0.0, 1.0);
            let y = get_required_coord(&parsed, &["y", "norm_y"])?.clamp(0.0, 1.0);
            let px = (x * max_w).round() as i32;
            let py = (y * max_h).round() as i32;
            Some(format!("input motionevent MOVE {} {}", px, py))
        }
        "input_swipe" => {
            let start_x = get_required_coord(&parsed, &["startX", "start_x", "x1"])?.clamp(0.0, 1.0);
            let start_y = get_required_coord(&parsed, &["startY", "start_y", "y1"])?.clamp(0.0, 1.0);
            let end_x = get_required_coord(&parsed, &["endX", "end_x", "x2"])?.clamp(0.0, 1.0);
            let end_y = get_required_coord(&parsed, &["endY", "end_y", "y2"])?.clamp(0.0, 1.0);
            let sx = (start_x * max_w).round() as i32;
            let sy = (start_y * max_h).round() as i32;
            let ex = (end_x * max_w).round() as i32;
            let ey = (end_y * max_h).round() as i32;

            // Zero-distance guard: drop swipes that don't move to avoid unwanted center taps/holds
            if (sx - ex).abs() <= 1 && (sy - ey).abs() <= 1 {
                return Ok(InputAckResponse {
                    r#type: "ack".to_string(),
                    action: "zero_distance_swipe_dropped".to_string(),
                    success: true,
                });
            }
            let dur = parsed.get("duration").and_then(|v| v.as_u64()).unwrap_or(120).clamp(20, 1000);
            Some(format!("input swipe {} {} {} {} {}", sx, sy, ex, ey, dur))
        }
        "input_long_press" => {
            let x = get_required_coord(&parsed, &["x", "norm_x"])?.clamp(0.0, 1.0);
            let y = get_required_coord(&parsed, &["y", "norm_y"])?.clamp(0.0, 1.0);
            let px = (x * max_w).round() as i32;
            let py = (y * max_h).round() as i32;
            let dur = parsed.get("duration").and_then(|v| v.as_u64()).unwrap_or(600).clamp(200, 2000);
            Some(format!("input swipe {} {} {} {} {}", px, py, px, py, dur))
        }
        "input_key" | "keyevent" => {
            if let Some(code) = parsed.get("keyCode").and_then(|v| v.as_i64()) {
                Some(format!("input keyevent {}", code))
            } else if let Some(key) = parsed.get("key").and_then(|v| v.as_str()) {
                Some(format!("input keyevent {}", key))
            } else {
                return Err("Missing key or keyCode in keyevent payload".to_string());
            }
        }
        "input_drag" => {
            if let Some(pts) = parsed.get("points").and_then(|p| p.as_array()) {
                if let Some(first) = pts.first() {
                    let x = get_required_coord(first, &["x", "norm_x"])?.clamp(0.0, 1.0);
                    let y = get_required_coord(first, &["y", "norm_y"])?.clamp(0.0, 1.0);
                    let px = (x * max_w).round() as i32;
                    let py = (y * max_h).round() as i32;
                    Some(format!("input tap {} {}", px, py))
                } else {
                    return Err("Empty points array in input_drag".to_string());
                }
            } else {
                return Err("Missing points array in input_drag".to_string());
            }
        }
        "input_zoom" => {
            let zoom_in = parsed.get("zoomIn").and_then(|v| v.as_bool()).unwrap_or(true);
            let cx = (parsed.get("centerX").and_then(|v| v.as_f64()).unwrap_or(0.5).clamp(0.0, 1.0) * max_w).round() as i32;
            let cy = (parsed.get("centerY").and_then(|v| v.as_f64()).unwrap_or(0.5).clamp(0.0, 1.0) * max_h).round() as i32;
            let offset = 220;
            let dur = parsed.get("duration").and_then(|v| v.as_u64()).unwrap_or(150);
            if zoom_in {
                Some(format!("input swipe {} {} {} {} {}", cx, cy - 40, cx, cy - offset, dur))
            } else {
                Some(format!("input swipe {} {} {} {} {}", cx, cy - offset, cx, cy - 40, dur))
            }
        }
        _ => return Err(format!("Unsupported input type: {cmd_type}")),
    };

    if let Some(ref cmd) = shell_command {
        if let Ok(mut stream) = ADB_SHELL_STREAM.lock() {
            if stream.execute(&adb, Some(&serial), cmd).is_ok() {
                let elapsed = start_inst.elapsed().as_millis();
                println!("[INPUT_AUDIT] timestamp={} source=AdbShellStream action={} cmd='{}' latency={}ms status=SUCCESS",
                    epoch_ms, cmd_type, cmd, elapsed);
                return Ok(InputAckResponse {
                    r#type: "ack".to_string(),
                    action: cmd_type.to_string(),
                    success: true,
                });
            }
        }
    }

    if let Some(ref cmd) = shell_command {
        adb_cmd.args(["shell"]);
        for part in cmd.split_whitespace() {
            adb_cmd.arg(part);
        }
    } else {
        return Err(format!("No executable shell command constructed for {cmd_type}"));
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        adb_cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = adb_cmd.output().map_err(|e| {
        if let Ok(mut cache) = CACHED_ADB_SERIAL.lock() {
            *cache = None;
        }
        format!("ADB input failed to start: {e}")
    })?;

    let elapsed = start_inst.elapsed().as_millis();
    if !output.status.success() {
        if let Ok(mut cache) = CACHED_ADB_SERIAL.lock() {
            *cache = None;
        }
        if let Ok(mut cache_disp) = CACHED_DISPLAY_INFO.lock() {
            *cache_disp = None;
        }
        let stderr = String::from_utf8_lossy(&output.stderr);
        let err_detail = if stderr.trim().is_empty() {
            format!("exit code {:?}", output.status.code())
        } else {
            stderr.trim().to_string()
        };
        println!("[INPUT_AUDIT] timestamp={} source=AdbProcess action={} latency={}ms status=FAILED err='{}'",
            epoch_ms, cmd_type, elapsed, err_detail);
        return Err(format!("ADB command failed ({err_detail})"));
    }

    println!("[INPUT_AUDIT] timestamp={} source=AdbProcess action={} latency={}ms status=SUCCESS",
        epoch_ms, cmd_type, elapsed);

    Ok(InputAckResponse {
        r#type: "input_ack".into(),
        success: true,
        action: cmd_type.into(),
    })
}

pub fn bytes_to_base64(data: &[u8]) -> String {
    const CHARSET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(CHARSET[((n >> 18) & 63) as usize] as char);
        out.push(CHARSET[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(CHARSET[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(CHARSET[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatteryInfo {
    pub level: u32,
    pub scale: u32,
    pub status: String,
    pub health: String,
    pub present: bool,
    pub temperature_c: f32,
    pub voltage_mv: u32,
    pub plugged: String,
}

pub fn parse_battery_dumpsys(stdout: &str) -> BatteryInfo {
    let mut level = 100u32;
    let mut scale = 100u32;
    let mut status_code = 1u32;
    let mut health_code = 1u32;
    let mut present = true;
    let mut temp_raw = 250i32;
    let mut voltage = 4000u32;
    let mut ac = false;
    let mut usb = false;
    let mut wireless = false;

    for line in stdout.lines() {
        let trimmed = line.trim();
        if let Some(v) = trimmed.strip_prefix("level:") {
            if let Ok(l) = v.trim().parse() { level = l; }
        } else if let Some(v) = trimmed.strip_prefix("scale:") {
            if let Ok(s) = v.trim().parse() { scale = s; }
        } else if let Some(v) = trimmed.strip_prefix("status:") {
            if let Ok(s) = v.trim().parse() { status_code = s; }
        } else if let Some(v) = trimmed.strip_prefix("health:") {
            if let Ok(h) = v.trim().parse() { health_code = h; }
        } else if let Some(v) = trimmed.strip_prefix("present:") {
            present = v.trim() == "true";
        } else if let Some(v) = trimmed.strip_prefix("temperature:") {
            if let Ok(t) = v.trim().parse() { temp_raw = t; }
        } else if let Some(v) = trimmed.strip_prefix("voltage:") {
            if let Ok(volt) = v.trim().parse() { voltage = volt; }
        } else if let Some(v) = trimmed.strip_prefix("AC powered:") {
            ac = v.trim() == "true";
        } else if let Some(v) = trimmed.strip_prefix("USB powered:") {
            usb = v.trim() == "true";
        } else if let Some(v) = trimmed.strip_prefix("Wireless powered:") {
            wireless = v.trim() == "true";
        }
    }

    let status = match status_code {
        2 => "Charging",
        3 => "Discharging",
        4 => "Not Charging",
        5 => "Full",
        _ => "Unknown",
    }.to_string();

    let health = match health_code {
        2 => "Good",
        3 => "Overheat",
        4 => "Dead",
        5 => "Over Voltage",
        7 => "Cold",
        _ => "Normal",
    }.to_string();

    let plugged = if ac { "AC Power" } else if usb { "USB Cable" } else if wireless { "Wireless" } else { "Battery" }.to_string();

    BatteryInfo {
        level,
        scale,
        status,
        health,
        present,
        temperature_c: (temp_raw as f32) / 10.0,
        voltage_mv: voltage,
        plugged,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtendedDeviceInfo {
    pub serial: String,
    pub model: String,
    pub manufacturer: String,
    pub brand: String,
    pub android_version: String,
    pub sdk_level: u32,
    pub build_id: String,
    pub battery: Option<BatteryInfo>,
    pub display: Option<DeviceDisplayInfo>,
}

#[tauri::command]
pub fn get_device_battery_info(serial: Option<String>) -> Result<BatteryInfo, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = serial.or_else(|| {
        CACHED_ADB_SERIAL.lock().unwrap().clone()
    });

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Some(ref s) = target_serial {
        cmd.args(["-s", s]);
    }
    cmd.args(["shell", "dumpsys", "battery"]);

    let output = cmd.output().map_err(|e| format!("Failed to read battery: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(parse_battery_dumpsys(&stdout))
}

#[tauri::command]
pub fn get_extended_device_info(serial: Option<String>) -> Result<ExtendedDeviceInfo, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = serial.clone().or_else(|| {
        CACHED_ADB_SERIAL.lock().unwrap().clone()
    }).unwrap_or_else(|| "device".to_string());

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if target_serial != "device" {
        cmd.args(["-s", &target_serial]);
    }
    cmd.args(["shell", "getprop"]);

    let output = cmd.output().map_err(|e| format!("Failed to read device props: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);

    let mut model = "Android Device".to_string();
    let mut manufacturer = "Generic".to_string();
    let mut brand = "Android".to_string();
    let mut android_version = "14.0".to_string();
    let mut sdk_level = 34u32;
    let mut build_id = "".to_string();

    for line in stdout.lines() {
        if let Some((k, v)) = line.split_once("]: [") {
            let key = k.trim().trim_start_matches('[');
            let val = v.trim().trim_end_matches(']');
            match key {
                "ro.product.model" => model = val.to_string(),
                "ro.product.manufacturer" => manufacturer = val.to_string(),
                "ro.product.brand" => brand = val.to_string(),
                "ro.build.version.release" => android_version = val.to_string(),
                "ro.build.version.sdk" => {
                    if let Ok(s) = val.parse() { sdk_level = s; }
                }
                "ro.build.display.id" | "ro.build.id" => {
                    if build_id.is_empty() { build_id = val.to_string(); }
                }
                _ => {}
            }
        }
    }

    let battery = get_device_battery_info(Some(target_serial.clone())).ok();
    let display = get_device_display_info(Some(target_serial.clone())).ok();

    Ok(ExtendedDeviceInfo {
        serial: target_serial,
        model,
        manufacturer,
        brand,
        android_version,
        sdk_level,
        build_id,
        battery,
        display,
    })
}

#[tauri::command]
pub fn take_device_screenshot(serial: Option<String>) -> Result<String, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = serial.or_else(|| {
        CACHED_ADB_SERIAL.lock().unwrap().clone()
    });

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Some(ref s) = target_serial {
        cmd.args(["-s", s]);
    }
    cmd.args(["exec-out", "screencap", "-p"]);

    let output = cmd.output().map_err(|e| format!("Failed to capture device screenshot: {e}"))?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err("Screenshot output was empty or failed".to_string());
    }

    Ok(format!("data:image/png;base64,{}", bytes_to_base64(&output.stdout)))
}

#[tauri::command]
pub fn adjust_device_volume(action: String, _serial: Option<String>) -> Result<String, String> {
    let key_code = match action.to_lowercase().as_str() {
        "up" | "volume_up" => 24,
        "down" | "volume_down" => 25,
        "mute" | "volume_mute" => 164,
        _ => return Err("Invalid volume action. Must be 'up', 'down', or 'mute'".to_string()),
    };

    let _ = send_input_key(None, Some(key_code), None)?;
    Ok(format!("Volume action '{}' executed", action))
}

#[tauri::command]
pub fn get_device_clipboard(serial: Option<String>) -> Result<String, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = serial.or_else(|| CACHED_ADB_SERIAL.lock().unwrap().clone());

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Some(ref s) = target_serial {
        cmd.args(["-s", s]);
    }
    cmd.args(["shell", "cmd", "clipboard", "get", "text"]);

    let output = cmd.output().map_err(|e| format!("Failed to read clipboard: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(stdout.trim().to_string())
}

#[tauri::command]
pub fn set_device_clipboard(text: String, serial: Option<String>) -> Result<String, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = serial.or_else(|| CACHED_ADB_SERIAL.lock().unwrap().clone());

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Some(ref s) = target_serial {
        cmd.args(["-s", s]);
    }
    cmd.args(["shell", "cmd", "clipboard", "set", "text", &text]);

    let output = cmd.output().map_err(|e| format!("Failed to set clipboard: {e}"))?;
    if !output.status.success() {
        // Fallback: input text
        let mut fallback = Command::new(&adb);
        #[cfg(windows)]
        {
            fallback.creation_flags(CREATE_NO_WINDOW);
        }
        if let Some(ref s) = target_serial {
            fallback.args(["-s", s]);
        }
        let safe_text = text.replace(' ', "%s");
        fallback.args(["shell", "input", "text", &safe_text]);
        let _ = fallback.output();
    }

    Ok("Clipboard synchronized with Android device".to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAndroidApp {
    pub package_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSharedFile {
    pub path: String,
    pub file_name: String,
    pub folder: String,
}

fn resolve_requested_serial(serial: Option<String>) -> Result<String, String> {
    if let Some(value) = serial.filter(|s| !s.trim().is_empty()) {
        *CACHED_ADB_SERIAL.lock().map_err(|e| e.to_string())? = Some(value.clone());
        return Ok(value);
    }
    if let Some(value) = CACHED_ADB_SERIAL.lock().map_err(|e| e.to_string())?.clone() {
        return Ok(value);
    }
    let value = scan_android_devices()
        .devices
        .into_iter()
        .find(|device| device.authorized)
        .map(|device| device.serial)
        .ok_or_else(|| "No authorized Android device is connected.".to_string())?;
    *CACHED_ADB_SERIAL.lock().map_err(|e| e.to_string())? = Some(value.clone());
    Ok(value)
}

fn valid_package_name(package_name: &str) -> bool {
    let parts: Vec<&str> = package_name.split('.').collect();
    parts.len() >= 2
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
        })
}

fn valid_shared_storage_path(path: &str) -> bool {
    let allowed_roots = ["DCIM", "Pictures", "Movies", "Music", "Download", "Documents"];
    if !path.starts_with("/sdcard/") || path.contains('\\') {
        return false;
    }
    let parts: Vec<&str> = path.split('/').collect();
    if parts.iter().any(|part| *part == ".." || *part == ".") {
        return false;
    }
    parts.get(2).map(|root| allowed_roots.contains(root)).unwrap_or(false)
}

/// Lists user-installed Android packages. The returned package IDs can be launched
/// while the existing screen-mirror stream is active.
#[tauri::command]
pub fn list_installed_apps(serial: Option<String>) -> Result<Vec<InstalledAndroidApp>, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = resolve_requested_serial(serial)?;
    let output = run_adb_args(
        &adb,
        ["-s", target_serial.as_str(), "shell", "pm", "list", "packages", "-3"],
    )?;
    if !output.status.success() {
        return Err(format!(
            "Could not list installed apps: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    let mut apps: Vec<InstalledAndroidApp> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.trim().strip_prefix("package:"))
        .map(str::trim)
        .filter(|package| valid_package_name(package))
        .map(|package| InstalledAndroidApp { package_name: package.to_string() })
        .collect();
    apps.sort_by(|a, b| a.package_name.to_lowercase().cmp(&b.package_name.to_lowercase()));
    apps.dedup_by(|a, b| a.package_name == b.package_name);
    Ok(apps)
}

/// Launches an installed app on the Android phone; the phone's mirrored display
/// shows the app running on the laptop.
#[tauri::command]
pub fn launch_android_app(package_name: String, serial: Option<String>) -> Result<String, String> {
    if !valid_package_name(&package_name) {
        return Err("Invalid Android package name.".to_string());
    }
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = resolve_requested_serial(serial)?;
    let output = run_adb_args(
        &adb,
        [
            "-s",
            target_serial.as_str(),
            "shell",
            "monkey",
            "-p",
            package_name.as_str(),
            "-c",
            "android.intent.category.LAUNCHER",
            "1",
        ],
    )?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() || stdout.contains("No activities found") {
        return Err(format!(
            "Could not launch {package_name}: {} {}",
            stdout.trim(),
            stderr.trim()
        ));
    }
    Ok(format!("Launch request sent to {package_name}"))
}

/// Lists files only from Android shared-storage folders. Private app data is
/// intentionally excluded because Android protects it from ordinary ADB access.
#[tauri::command]
pub fn list_shared_storage_files(
    folder: String,
    serial: Option<String>,
) -> Result<Vec<DeviceSharedFile>, String> {
    let allowed_roots = ["DCIM", "Pictures", "Movies", "Music", "Download", "Documents"];
    if !allowed_roots.contains(&folder.as_str()) {
        return Err("Choose DCIM, Pictures, Movies, Music, Download, or Documents.".to_string());
    }
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = resolve_requested_serial(serial)?;
    let remote_root = format!("/sdcard/{folder}");
    let output = run_adb_args(
        &adb,
        [
            "-s",
            target_serial.as_str(),
            "shell",
            "find",
            remote_root.as_str(),
            "-maxdepth",
            "3",
            "-type",
            "f",
        ],
    )?;
    if !output.status.success() {
        return Err(format!(
            "Could not list /sdcard/{folder}: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    let mut files = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let remote_path = line.trim();
        if remote_path.is_empty() || !valid_shared_storage_path(remote_path) {
            continue;
        }
        let file_name = remote_path.rsplit('/').next().unwrap_or("").to_string();
        if file_name.is_empty() {
            continue;
        }
        files.push(DeviceSharedFile {
            path: remote_path.to_string(),
            file_name,
            folder: folder.clone(),
        });
        if files.len() >= 2000 {
            break;
        }
    }
    files.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    Ok(files)
}

/// Copies one selected shared-storage file into the current user's Downloads folder.
#[tauri::command]
pub fn download_shared_storage_file(
    remote_path: String,
    serial: Option<String>,
) -> Result<String, String> {
    if !valid_shared_storage_path(&remote_path) {
        return Err("Only files inside DCIM, Pictures, Movies, Music, Download, or Documents can be copied.".to_string());
    }
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = resolve_requested_serial(serial)?;
    let file_name = std::path::Path::new(&remote_path)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| "Invalid file name in device path.".to_string())?;

    let home = env::var_os("USERPROFILE")
        .or_else(|| env::var_os("HOME"))
        .ok_or_else(|| "Could not resolve the current user's home folder.".to_string())?;
    let downloads = PathBuf::from(home).join("Downloads").join("UNI Mobile");
    std::fs::create_dir_all(&downloads)
        .map_err(|e| format!("Could not create Downloads folder: {e}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let destination = downloads.join(format!("{stamp}_{file_name}"));

    let output = run_adb_args(
        &adb,
        [
            "-s".to_string(),
            target_serial,
            "pull".to_string(),
            remote_path,
            destination.to_string_lossy().into_owned(),
        ],
    )?;
    if !output.status.success() || !destination.is_file() {
        return Err(format!(
            "File transfer failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(destination.to_string_lossy().into_owned())
}

/// Sends a single printable ASCII character to the focused Android text field.
/// This is intentionally limited to letters, digits, and spaces; callers should use
/// send_input_key for navigation and editing keys.
#[tauri::command]
pub fn send_input_text(text: String, serial: Option<String>) -> Result<String, String> {
    if text.is_empty() || text.len() > 8 {
        return Err("Text input must contain 1 to 8 characters.".to_string());
    }
    if !text.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == ' ') {
        return Err("For safety, direct text input supports only ASCII letters, digits, and spaces.".to_string());
    }

    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = resolve_requested_serial(serial)?;
    let encoded = text.replace(' ', "%s");
    let output = run_adb_args(
        &adb,
        ["-s", target_serial.as_str(), "shell", "input", "text", encoded.as_str()],
    )?;
    if !output.status.success() {
        return Err(format!(
            "Android text input failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok("Text sent to the focused Android app.".to_string())
}

#[tauri::command]
pub fn install_apk_file(apk_path: String, serial: Option<String>) -> Result<String, String> {
    let adb = find_adb().ok_or_else(|| "ADB executable not found".to_string())?;
    let target_serial = serial.or_else(|| CACHED_ADB_SERIAL.lock().unwrap().clone());

    let path = std::path::Path::new(&apk_path);
    if !path.is_file() {
        return Err(format!("APK file does not exist at path: {}", apk_path));
    }

    let mut cmd = Command::new(&adb);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Some(ref s) = target_serial {
        cmd.args(["-s", s]);
    }
    cmd.args(["install", "-r", &apk_path]);

    let output = cmd.output().map_err(|e| format!("Failed to run adb install: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);

    if output.status.success() && stdout.contains("Success") {
        Ok("APK installed successfully on device".to_string())
    } else {
        Err(format!("APK installation failed: {} {}", stdout.trim(), stderr.trim()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_find_adb_finds_file() {
        let adb = find_adb();
        assert!(adb.is_some(), "ADB executable should be found on system");
        let path = adb.unwrap();
        assert!(path.is_file(), "Found ADB path must be a valid file");
    }

    #[test]
    fn test_parse_authorized_device_line() {
        let line = "192.168.1.100:5555 device product:husky model:Pixel_8 device:husky transport_id:1";
        let dev = parse_device_line(line).expect("Should parse authorized device line");
        assert_eq!(dev.serial, "192.168.1.100:5555");
        assert_eq!(dev.state, "device");
        assert!(dev.authorized);
        assert_eq!(dev.model.as_deref(), Some("Pixel 8"));
        assert_eq!(dev.product.as_deref(), Some("husky"));
        assert_eq!(dev.transport_id.as_deref(), Some("1"));
    }

    #[test]
    fn test_parse_unauthorized_device_line() {
        let line = "R58M123456X unauthorized usb:1-1 transport_id:4";
        let dev = parse_device_line(line).expect("Should parse unauthorized device line");
        assert_eq!(dev.serial, "R58M123456X");
        assert_eq!(dev.state, "unauthorized");
        assert!(!dev.authorized);
    }

    #[test]
    fn test_parse_header_line_returns_none() {
        assert!(parse_device_line("List of devices attached").is_none());
        assert!(parse_device_line("* daemon not running; starting now at tcp:5037").is_none());
    }

    #[test]
    fn test_parse_forward_line() {
        let line = "emulator-5554 tcp:28100 tcp:28100";
        let forward = parse_forward_line(line).expect("Should parse forward line");
        assert_eq!(forward.serial, "emulator-5554");
        assert_eq!(forward.local, "tcp:28100");
        assert_eq!(forward.remote, "tcp:28100");
    }

    #[test]
    fn test_parse_valid_handshake_ack_json() {
        let json_str = r#"{"type":"hello_ack","protocolVersion":1,"companionVersion":"0.1.0","capabilities":{"screenCapture":false,"inputInjection":false}}"#;
        let ack: CompanionHandshakeAck = serde_json::from_str(json_str).expect("Valid handshake ack JSON should parse");
        assert_eq!(ack.r#type, "hello_ack");
        assert_eq!(ack.protocol_version, 1);
        assert_eq!(ack.companion_version, "0.1.0");
        assert!(!ack.capabilities.screen_capture);
        assert!(!ack.capabilities.input_injection);
    }

    #[test]
    fn test_parse_error_handshake_json() {
        let json_str = r#"{"type":"error","code":"UNSUPPORTED_PROTOCOL","message":"Protocol version 2 is not supported."}"#;
        let parsed: serde_json::Value = serde_json::from_str(json_str).expect("Should parse error JSON");
        assert_eq!(parsed["type"], "error");
        assert_eq!(parsed["code"], "UNSUPPORTED_PROTOCOL");
    }

    #[test]
    fn test_parse_display_info_landscape() {
        let line = r#"mOverrideDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, real 2712 x 1220, rotation 1}"#;
        let info = parse_display_info_line(line, Some(1)).expect("Should parse landscape display info");
        assert_eq!(info.width, 2712);
        assert_eq!(info.height, 1220);
        assert_eq!(info.rotation, 1);
        assert!(info.is_landscape);
    }

    #[test]
    fn test_parse_display_info_portrait() {
        let line = r#"DisplayDeviceInfo{"Built-in Screen": 1220 x 2712, rotation 0}"#;
        let info = parse_display_info_line(line, Some(0)).expect("Should parse portrait display info");
        assert_eq!(info.width, 1220);
        assert_eq!(info.height, 2712);
        assert_eq!(info.rotation, 0);
        assert!(!info.is_landscape);
    }

    #[test]
    fn test_bytes_to_base64() {
        assert_eq!(bytes_to_base64(b""), "");
        assert_eq!(bytes_to_base64(b"f"), "Zg==");
        assert_eq!(bytes_to_base64(b"fo"), "Zm8=");
        assert_eq!(bytes_to_base64(b"foo"), "Zm9v");
        assert_eq!(bytes_to_base64(b"hello world"), "aGVsbG8gd29ybGQ=");
    }

    #[test]
    fn test_parse_battery_dumpsys() {
        let dump = r#"Current Battery Service state:
  AC powered: false
  USB powered: true
  Wireless powered: false
  status: 2
  health: 2
  present: true
  level: 85
  scale: 100
  voltage: 4150
  temperature: 312
  technology: Li-ion"#;
        let batt = parse_battery_dumpsys(dump);
        assert_eq!(batt.level, 85);
        assert_eq!(batt.scale, 100);
        assert_eq!(batt.status, "Charging");
        assert_eq!(batt.health, "Good");
        assert_eq!(batt.plugged, "USB Cable");
        assert_eq!(batt.voltage_mv, 4150);
        assert!((batt.temperature_c - 31.2).abs() < 0.01);
    }
}
