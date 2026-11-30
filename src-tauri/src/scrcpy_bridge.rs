// Pushes scrcpy-server.jar to the device, starts it, and wires its control
// socket into InputEngine. Does NOT implement video streaming.

use crate::input_engine::InputEngine;
use std::process::Command;
use std::net::TcpStream;
use std::time::Duration;
use tauri::State;

const SCRCPY_SERVER_LOCAL: &str = "resources/scrcpy-server.jar";
const SCRCPY_SERVER_REMOTE: &str = "/data/local/tmp/scrcpy-server.jar";
const CONTROL_PORT: u16 = 27183;

#[cfg(windows)]
fn new_cmd(program: &str) -> Command {
    let mut c = Command::new(program);
    use std::os::windows::process::CommandExt;
    c.creation_flags(0x08000000);
    c
}
#[cfg(not(windows))]
fn new_cmd(program: &str) -> Command { Command::new(program) }

fn run_adb(adb: &str, args: &[&str]) -> Result<String, String> {
    let out = new_cmd(adb).args(args).output().map_err(|e| format!("adb failed: {e}"))?;
    if !out.status.success() {
        return Err(format!("adb {:?} failed: {}", args, String::from_utf8_lossy(&out.stderr)));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

#[tauri::command]
pub fn scrcpy_start(adb_path: String, engine: State<InputEngine>) -> Result<String, String> {
    let devices = run_adb(&adb_path, &["devices"])?;
    let has_device = devices.lines().skip(1).any(|l| l.trim().ends_with("\tdevice"));
    if !has_device { return Err("no authorized Android device connected".into()); }

    run_adb(&adb_path, &["push", SCRCPY_SERVER_LOCAL, SCRCPY_SERVER_REMOTE])?;
    run_adb(&adb_path, &["forward", &format!("tcp:{CONTROL_PORT}"), "localabstract:scrcpy"])?;

    let _ = run_adb(&adb_path, &[
        "shell",
        "CLASSPATH=/data/local/tmp/scrcpy-server.jar",
        "app_process", "/",
        "com.genymobile.scrcpy.Server",
        "2.4",
        "log_level=error",
        "tunnel_forward=true",
        "control=true",
        "audio=false",
        "video=false",
    ]);

    std::thread::sleep(Duration::from_millis(700));

    let stream = TcpStream::connect(("127.0.0.1", CONTROL_PORT))
        .map_err(|e| format!("could not connect to scrcpy control socket: {e}"))?;
    engine.attach(stream)?;
    Ok(format!("scrcpy control channel ready on 127.0.0.1:{CONTROL_PORT}"))
}

#[tauri::command]
pub fn scrcpy_stop(adb_path: String, engine: State<InputEngine>) -> Result<(), String> {
    engine.detach();
    let _ = run_adb(&adb_path, &["forward", "--remove", &format!("tcp:{CONTROL_PORT}")]);
    let _ = run_adb(&adb_path, &["shell", "pkill", "-f", "com.genymobile.scrcpy.Server"]);
    Ok(())
}
