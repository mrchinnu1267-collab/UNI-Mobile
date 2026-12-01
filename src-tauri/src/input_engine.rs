use std::io::Write;
use std::net::TcpStream;
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;

const ACTION_DOWN: u8 = 0;
const ACTION_UP: u8 = 1;
const ACTION_MOVE: u8 = 2;

/// Native scrcpy control-channel writer. Coordinates and dimensions are supplied
/// by the active display session; never assume a particular phone resolution.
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

    pub fn is_connected(&self) -> bool {
        self.socket.lock().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn detach(&self) {
        if let Ok(mut guard) = self.socket.lock() {
            *guard = None;
        }
    }

    fn write_message(&self, bytes: &[u8]) -> Result<(), String> {
        let mut guard = self.socket.lock().map_err(|e| e.to_string())?;
        let stream = guard.as_mut().ok_or_else(|| "input engine not connected".to_string())?;
        stream.write_all(bytes).map_err(|e| format!("socket write failed: {e}"))?;
        stream.flush().map_err(|e| format!("flush failed: {e}"))?;
        Ok(())
    }

    fn validate_display_point(x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
        if width == 0 || height == 0 || width > u16::MAX as u32 || height > u16::MAX as u32 {
            return Err(format!("invalid display dimensions: {width}x{height}"));
        }
        if x >= width || y >= height {
            return Err(format!("touch point ({x},{y}) is outside display bounds {width}x{height}"));
        }
        Ok(())
    }

    fn build_touch_message(
        action: u8,
        pointer_id: u64,
        x: u32,
        y: u32,
        pressure: u16,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, String> {
        Self::validate_display_point(x, y, width, height)?;
        let mut out = Vec::with_capacity(32);
        out.push(0x02);
        out.push(action);
        out.extend_from_slice(&pointer_id.to_be_bytes());
        out.extend_from_slice(&x.to_be_bytes());
        out.extend_from_slice(&y.to_be_bytes());
        out.extend_from_slice(&(width as u16).to_be_bytes());
        out.extend_from_slice(&(height as u16).to_be_bytes());
        out.extend_from_slice(&pressure.to_be_bytes());
        out.extend_from_slice(&0u32.to_be_bytes());
        out.extend_from_slice(&0u32.to_be_bytes());
        Ok(out)
    }

    pub fn touch_down(&self, pointer_id: u64, x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
        let packet = Self::build_touch_message(ACTION_DOWN, pointer_id, x, y, 0xFFFF, width, height)?;
        self.write_message(&packet)
    }

    pub fn touch_move(&self, pointer_id: u64, x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
        let packet = Self::build_touch_message(ACTION_MOVE, pointer_id, x, y, 0xFFFF, width, height)?;
        self.write_message(&packet)
    }

    pub fn touch_up(&self, pointer_id: u64, width: u32, height: u32) -> Result<(), String> {
        // scrcpy ignores coordinates for UP, but its protocol still carries the
        // current display dimensions. (0,0) is valid for every non-zero display.
        let packet = Self::build_touch_message(ACTION_UP, pointer_id, 0, 0, 0, width, height)?;
        self.write_message(&packet)
    }

    pub fn tap(&self, pointer_id: u64, x: u32, y: u32, width: u32, height: u32, hold_ms: u64) -> Result<(), String> {
        self.touch_down(pointer_id, x, y, width, height)?;
        std::thread::sleep(Duration::from_millis(hold_ms.max(30)));
        self.touch_up(pointer_id, width, height)
    }
}

#[tauri::command]
pub fn input_touch_down(engine: State<InputEngine>, pointer_id: u64, x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
    engine.touch_down(pointer_id, x, y, width, height)
}
#[tauri::command]
pub fn input_touch_move(engine: State<InputEngine>, pointer_id: u64, x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
    engine.touch_move(pointer_id, x, y, width, height)
}
#[tauri::command]
pub fn input_touch_up(engine: State<InputEngine>, pointer_id: u64, width: u32, height: u32) -> Result<(), String> {
    engine.touch_up(pointer_id, width, height)
}
#[tauri::command]
pub fn input_tap(engine: State<InputEngine>, pointer_id: u64, x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
    engine.tap(pointer_id, x, y, width, height, 50)
}

#[cfg(test)]
mod tests {
    use super::InputEngine;

    #[test]
    fn touch_packet_uses_active_display_dimensions() {
        let packet = InputEngine::build_touch_message(0, 7, 1279, 719, 0xFFFF, 1280, 720).unwrap();
        assert_eq!(&packet[18..20], &1280u16.to_be_bytes());
        assert_eq!(&packet[20..22], &720u16.to_be_bytes());
    }

    #[test]
    fn rejects_coordinates_outside_active_display() {
        assert!(InputEngine::build_touch_message(0, 1, 1280, 0, 0xFFFF, 1280, 720).is_err());
        assert!(InputEngine::build_touch_message(0, 1, 0, 720, 0xFFFF, 1280, 720).is_err());
    }

    #[test]
    fn rejects_dimensions_not_representable_by_scrcpy_protocol() {
        assert!(InputEngine::build_touch_message(0, 1, 0, 0, 0xFFFF, 0, 720).is_err());
        assert!(InputEngine::build_touch_message(0, 1, 0, 0, 0xFFFF, 70_000, 720).is_err());
    }
}
