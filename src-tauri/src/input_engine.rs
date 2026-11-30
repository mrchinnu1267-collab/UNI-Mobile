use std::io::Write;
use std::net::TcpStream;
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;

const ACTION_DOWN: u8 = 0;
const ACTION_UP: u8 = 1;
const ACTION_MOVE: u8 = 2;
const VIDEO_WIDTH: u32 = 1080;
const VIDEO_HEIGHT: u32 = 1920;

pub struct InputEngine {
    socket: Mutex<Option<TcpStream>>,
}

impl InputEngine {
    pub fn new() -> Self {
        Self { socket: Mutex::new(None) }
    }

    pub fn attach(&self, stream: TcpStream) -> Result<(), String> {
        stream.set_nodelay(true).map_err(|e| format!("set_nodelay failed: {e}"))?;
        let mut guard = self.socket.lock().map_err(|e| e.to_string())?;
        *guard = Some(stream);
        Ok(())
    }

    #[allow(dead_code)]
    pub fn is_connected(&self) -> bool {
        self.socket.lock().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn detach(&self) {
        if let Ok(mut guard) = self.socket.lock() { *guard = None; }
    }

    fn write_message(&self, bytes: &[u8]) -> Result<(), String> {
        let mut guard = self.socket.lock().map_err(|e| e.to_string())?;
        let stream = guard.as_mut().ok_or_else(|| "input engine not connected".to_string())?;
        stream.write_all(bytes).map_err(|e| format!("socket write failed: {e}"))?;
        stream.flush().map_err(|e| format!("flush failed: {e}"))?;
        Ok(())
    }

    fn build_touch_message(action: u8, pointer_id: u64, x: u32, y: u32, pressure: u16) -> Vec<u8> {
        let mut out = Vec::with_capacity(32);
        out.push(0x02);
        out.push(action);
        out.extend_from_slice(&pointer_id.to_be_bytes());
        out.extend_from_slice(&x.to_be_bytes());
        out.extend_from_slice(&y.to_be_bytes());
        out.extend_from_slice(&(VIDEO_WIDTH as u16).to_be_bytes());
        out.extend_from_slice(&(VIDEO_HEIGHT as u16).to_be_bytes());
        out.extend_from_slice(&pressure.to_be_bytes());
        out.extend_from_slice(&0u32.to_be_bytes());
        out.extend_from_slice(&0u32.to_be_bytes());
        out
    }

    pub fn touch_down(&self, pointer_id: u64, x: u32, y: u32) -> Result<(), String> {
        self.write_message(&Self::build_touch_message(ACTION_DOWN, pointer_id, x, y, 0xFFFF))
    }
    
    pub fn touch_move(&self, pointer_id: u64, x: u32, y: u32) -> Result<(), String> {
        self.write_message(&Self::build_touch_message(ACTION_MOVE, pointer_id, x, y, 0xFFFF))
    }
    
    pub fn touch_up(&self, pointer_id: u64) -> Result<(), String> {
        self.write_message(&Self::build_touch_message(ACTION_UP, pointer_id, 0, 0, 0))
    }

    pub fn tap(&self, pointer_id: u64, x: u32, y: u32, hold_ms: u64) -> Result<(), String> {
        self.touch_down(pointer_id, x, y)?;
        std::thread::sleep(Duration::from_millis(hold_ms.max(30)));
        self.touch_up(pointer_id)
    }
}

#[tauri::command]
pub fn input_touch_down(engine: State<InputEngine>, pointer_id: u64, x: u32, y: u32) -> Result<(), String> { engine.touch_down(pointer_id, x, y) }
#[tauri::command]
pub fn input_touch_move(engine: State<InputEngine>, pointer_id: u64, x: u32, y: u32) -> Result<(), String> { engine.touch_move(pointer_id, x, y) }
#[tauri::command]
pub fn input_touch_up(engine: State<InputEngine>, pointer_id: u64) -> Result<(), String> { engine.touch_up(pointer_id) }
#[tauri::command]
pub fn input_tap(engine: State<InputEngine>, pointer_id: u64, x: u32, y: u32) -> Result<(), String> { engine.tap(pointer_id, x, y, 50) }
