mod android_devices;
pub mod coordinate_mapping;
mod input_engine;
mod scrcpy_bridge;
mod video_receiver;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(input_engine::InputEngine::new())
        .invoke_handler(tauri::generate_handler![
            greet,
            android_devices::scan_android_devices,
            android_devices::list_adb_forwards,
            android_devices::start_adb_forward,
            android_devices::stop_adb_forward,
            android_devices::stop_all_adb_forwards,
            android_devices::verify_device_connection,
            android_devices::install_companion_apk,
            android_devices::launch_companion_app,
            android_devices::perform_companion_handshake,
            android_devices::send_input_tap,
            android_devices::send_input_touch_down,
            android_devices::send_input_touch_up,
            android_devices::send_input_touch_move,
            android_devices::send_input_swipe,
            android_devices::send_relative_pan,
            android_devices::send_input_drag,
            android_devices::send_input_long_press,
            android_devices::send_input_key,
            android_devices::send_input_zoom,
            android_devices::get_device_display_info,
            android_devices::get_foreground_app,
            android_devices::set_stream_framerate,
            android_devices::request_stream_keyframe,
            android_devices::connect_wireless_device,
            android_devices::disconnect_wireless_device,
            android_devices::close_adb_shell_stream,
            android_devices::open_screen_viewer,
            android_devices::open_gaming_viewer,
            android_devices::take_device_screenshot,
            android_devices::get_device_clipboard,
            android_devices::set_device_clipboard,
            android_devices::adjust_device_volume,
            android_devices::get_device_battery_info,
            android_devices::get_extended_device_info,
            android_devices::install_apk_file,
            android_devices::list_installed_apps,
            android_devices::launch_android_app,
            android_devices::list_shared_storage_files,
            android_devices::download_shared_storage_file,
            android_devices::send_input_text,
            video_receiver::start_video_stream,
            video_receiver::start_usb_screen_capture,
            video_receiver::stop_video_stream,
            video_receiver::log_frontend_pipeline,
            scrcpy_bridge::scrcpy_start,
            scrcpy_bridge::scrcpy_stop,
            input_engine::input_tap,
            input_engine::input_touch_down,
            input_engine::input_touch_move,
            input_engine::input_touch_up,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
