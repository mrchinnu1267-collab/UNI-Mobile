//! Coordinate Mapping Engine for UNI Mobile
//!
//! Provides mathematically verified conversions between:
//! 1. Client cursor coordinates in desktop container
//! 2. Active rendered video rectangle (Fit, Fill, Stretch)
//! 3. Normalized [0.0, 1.0] device-independent coordinates
//! 4. Physical Android display coordinates across Portrait and Landscape

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScaleMode {
    Fit,
    Fill,
    Stretch,
}

impl ScaleMode {
    pub fn from_str(s: &str) -> Self {
        match s.to_ascii_lowercase().as_str() {
            "fill" => ScaleMode::Fill,
            "stretch" => ScaleMode::Stretch,
            _ => ScaleMode::Fit,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct VideoRect {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ClickMappingResult {
    pub is_inside: bool,
    pub norm_x: f64,
    pub norm_y: f64,
    pub device_x: u32,
    pub device_y: u32,
}

/// Computes the exact rendered video rectangle inside container based on display scale mode.
pub fn calculate_video_rect(
    container_w: f64,
    container_h: f64,
    video_w: f64,
    video_h: f64,
    scale_mode: ScaleMode,
) -> VideoRect {
    if container_w <= 0.0 || container_h <= 0.0 || video_w <= 0.0 || video_h <= 0.0 {
        return VideoRect {
            left: 0.0,
            top: 0.0,
            width: container_w.max(0.0),
            height: container_h.max(0.0),
        };
    }

    match scale_mode {
        ScaleMode::Stretch => VideoRect {
            left: 0.0,
            top: 0.0,
            width: container_w,
            height: container_h,
        },
        ScaleMode::Fill => {
            let container_aspect = container_w / container_h;
            let video_aspect = video_w / video_h;

            if container_aspect > video_aspect {
                let width = container_w;
                let height = container_w / video_aspect;
                let top = (container_h - height) / 2.0;
                VideoRect {
                    left: 0.0,
                    top,
                    width,
                    height,
                }
            } else {
                let height = container_h;
                let width = container_h * video_aspect;
                let left = (container_w - width) / 2.0;
                VideoRect {
                    left,
                    top: 0.0,
                    width,
                    height,
                }
            }
        }
        ScaleMode::Fit => {
            let container_aspect = container_w / container_h;
            let video_aspect = video_w / video_h;

            if container_aspect > video_aspect {
                // Pillarbox: vertical black bars left and right
                let height = container_h;
                let width = container_h * video_aspect;
                let left = (container_w - width) / 2.0;
                VideoRect {
                    left,
                    top: 0.0,
                    width,
                    height,
                }
            } else {
                // Letterbox: horizontal black bars top and bottom
                let width = container_w;
                let height = container_w / video_aspect;
                let top = (container_h - height) / 2.0;
                VideoRect {
                    left: 0.0,
                    top,
                    width,
                    height,
                }
            }
        }
    }
}

/// Checks whether a click relative to the container falls strictly inside the rendered video content.
pub fn is_point_inside_video(
    rel_x: f64,
    rel_y: f64,
    container_w: f64,
    container_h: f64,
    video_rect: &VideoRect,
    scale_mode: ScaleMode,
) -> bool {
    // Basic container bounds check
    if rel_x < 0.0 || rel_x > container_w || rel_y < 0.0 || rel_y > container_h {
        return false;
    }

    match scale_mode {
        ScaleMode::Fit => {
            // In fit mode, click must fall within the letterbox/pillarbox video rectangle
            rel_x >= video_rect.left
                && rel_x <= (video_rect.left + video_rect.width)
                && rel_y >= video_rect.top
                && rel_y <= (video_rect.top + video_rect.height)
        }
        ScaleMode::Fill | ScaleMode::Stretch => {
            // In fill or stretch mode, the visible video fills the container (cropped or stretched)
            true
        }
    }
}

/// Maps client cursor coordinates to physical Android device pixels.
pub fn map_click_to_device(
    client_x: f64,
    client_y: f64,
    container_left: f64,
    container_top: f64,
    container_w: f64,
    container_h: f64,
    video_w: f64,
    video_h: f64,
    scale_mode: ScaleMode,
    device_w: u32,
    device_h: u32,
    is_landscape: bool,
) -> ClickMappingResult {
    let rel_x = client_x - container_left;
    let rel_y = client_y - container_top;

    let vrect = calculate_video_rect(container_w, container_h, video_w, video_h, scale_mode);
    let inside = is_point_inside_video(rel_x, rel_y, container_w, container_h, &vrect, scale_mode);

    if !inside || vrect.width <= 0.0 || vrect.height <= 0.0 {
        return ClickMappingResult {
            is_inside: false,
            norm_x: 0.0,
            norm_y: 0.0,
            device_x: 0,
            device_y: 0,
        };
    }

    let norm_x = ((rel_x - vrect.left) / vrect.width).clamp(0.0, 1.0);
    let norm_y = ((rel_y - vrect.top) / vrect.height).clamp(0.0, 1.0);

    let (target_w, target_h) = if is_landscape {
        (device_w.max(device_h), device_w.min(device_h))
    } else {
        (device_w.min(device_h), device_w.max(device_h))
    };

    let max_x = target_w.saturating_sub(1);
    let max_y = target_h.saturating_sub(1);

    let dev_x = ((norm_x * (target_w as f64)).round() as u32).min(max_x);
    let dev_y = ((norm_y * (target_h as f64)).round() as u32).min(max_y);

    ClickMappingResult {
        is_inside: true,
        norm_x,
        norm_y,
        device_x: dev_x,
        device_y: dev_y,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct RelativePanVector {
    pub start_x: f32,
    pub start_y: f32,
    pub end_x: f32,
    pub end_y: f32,
    pub duration_ms: u64,
}

/// Calculates bounded, single-flight relative pan swipe coordinates for general-purpose navigation.
/// Returns None when movement is within stationary deadzone.
pub fn calculate_relative_pan(
    delta_x: f64,
    delta_y: f64,
    viewport_w: f64,
    viewport_h: f64,
    sensitivity_x: f64,
    sensitivity_y: f64,
    invert_y: bool,
    responsiveness: u32,
) -> Option<RelativePanVector> {
    if viewport_w <= 0.0 || viewport_h <= 0.0 {
        return None;
    }

    let norm_dx = (delta_x * sensitivity_x) / viewport_w;
    let norm_dy = (delta_y * sensitivity_y * if invert_y { -1.0 } else { 1.0 }) / viewport_h;

    // Stationary deadzone: ignore negligible micro-movements
    let magnitude = (norm_dx * norm_dx + norm_dy * norm_dy).sqrt();
    if magnitude < 0.003 {
        return None;
    }

    // Bound maximum normalized delta per single gesture to [-0.35, 0.35]
    let bounded_dx = norm_dx.clamp(-0.35, 0.35);
    let bounded_dy = norm_dy.clamp(-0.35, 0.35);

    // Dedicated camera look anchor on right-hand side (0.70, 0.50)
    // CRITICAL: Avoids (0.5, 0.5) which sits on the player crosshair / HUD center
    let anchor_x = 0.70f32;
    let anchor_y = 0.50f32;

    let half_dx = (bounded_dx * 0.5) as f32;
    let half_dy = (bounded_dy * 0.5) as f32;

    let start_x = (anchor_x - half_dx).clamp(0.05, 0.95);
    let start_y = (anchor_y - half_dy).clamp(0.05, 0.95);
    let end_x = (anchor_x + half_dx).clamp(0.05, 0.95);
    let end_y = (anchor_y + half_dy).clamp(0.05, 0.95);

    // Ensure swipe has meaningful distance; zero-distance swipes act as taps on Android
    let distance = ((end_x - start_x).powi(2) + (end_y - start_y).powi(2)).sqrt();
    if distance < 0.005 {
        return None;
    }

    // Duration dynamically tuned by responsiveness (1..=10)
    let resp = responsiveness.clamp(1, 10) as u64;
    let duration_ms = (120 - (resp * 6)).clamp(40, 120);

    Some(RelativePanVector {
        start_x,
        start_y,
        end_x,
        end_y,
        duration_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_corners_and_center_portrait_fit() {
        // Container: 500x1000, Video: 720x1440 (aspect 1:2)
        // Device: 1080x2160 portrait
        let (cw, ch) = (500.0, 1000.0);
        let (vw, vh) = (720.0, 1440.0);
        let (dw, dh) = (1080, 2160);

        // 1. Top-Left corner of container = top-left of video
        let tl = map_click_to_device(0.0, 0.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(tl.is_inside);
        assert_eq!(tl.norm_x, 0.0);
        assert_eq!(tl.norm_y, 0.0);
        assert_eq!(tl.device_x, 0);
        assert_eq!(tl.device_y, 0);

        // 2. Top-Right corner
        let tr = map_click_to_device(cw, 0.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(tr.is_inside);
        assert_eq!(tr.norm_x, 1.0);
        assert_eq!(tr.norm_y, 0.0);
        assert_eq!(tr.device_x, dw - 1);
        assert_eq!(tr.device_y, 0);

        // 3. Bottom-Left corner
        let bl = map_click_to_device(0.0, ch, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(bl.is_inside);
        assert_eq!(bl.norm_x, 0.0);
        assert_eq!(bl.norm_y, 1.0);
        assert_eq!(bl.device_x, 0);
        assert_eq!(bl.device_y, dh - 1);

        // 4. Bottom-Right corner
        let br = map_click_to_device(cw, ch, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(br.is_inside);
        assert_eq!(br.norm_x, 1.0);
        assert_eq!(br.norm_y, 1.0);
        assert_eq!(br.device_x, dw - 1);
        assert_eq!(br.device_y, dh - 1);

        // 5. Center
        let center = map_click_to_device(250.0, 500.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(center.is_inside);
        assert_eq!(center.norm_x, 0.5);
        assert_eq!(center.norm_y, 0.5);
        assert_eq!(center.device_x, dw / 2);
        assert_eq!(center.device_y, dh / 2);
    }

    #[test]
    fn test_fit_letterbox_ignores_black_bars() {
        // Container: 600x1000, Video: 600x600 (aspect 1:1)
        // Video rect will be 600x600, top: 200, bottom: 800
        let (cw, ch) = (600.0, 1000.0);
        let (vw, vh) = (600.0, 600.0);
        let (dw, dh) = (1080, 1080);

        // Click at y=100 (in top black bar)
        let top_bar = map_click_to_device(300.0, 100.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(!top_bar.is_inside, "Click in top letterbox bar must be ignored");

        // Click at y=900 (in bottom black bar)
        let bot_bar = map_click_to_device(300.0, 900.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(!bot_bar.is_inside, "Click in bottom letterbox bar must be ignored");

        // Click at y=200 (exact top edge of video)
        let video_top = map_click_to_device(300.0, 200.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(video_top.is_inside);
        assert_eq!(video_top.norm_y, 0.0);

        // Click at y=800 (exact bottom edge of video)
        let video_bot = map_click_to_device(300.0, 800.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(video_bot.is_inside);
        assert_eq!(video_bot.norm_y, 1.0);
    }

    #[test]
    fn test_fit_pillarbox_ignores_side_bars() {
        // Container: 1000x500, Video: 500x500 (aspect 1:1)
        // Video rect will be 500x500, left: 250, right: 750
        let (cw, ch) = (1000.0, 500.0);
        let (vw, vh) = (500.0, 500.0);
        let (dw, dh) = (1080, 1080);

        // Click at x=100 (in left pillarbox bar)
        let left_bar = map_click_to_device(100.0, 250.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(!left_bar.is_inside, "Click in left pillarbox bar must be ignored");

        // Click at x=900 (in right pillarbox bar)
        let right_bar = map_click_to_device(900.0, 250.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(!right_bar.is_inside, "Click in right pillarbox bar must be ignored");

        // Click at x=250 (exact left edge of video)
        let video_left = map_click_to_device(250.0, 250.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fit, dw, dh, false);
        assert!(video_left.is_inside);
        assert_eq!(video_left.norm_x, 0.0);
    }

    #[test]
    fn test_landscape_orientation_mapping() {
        // Device: 1080x2400 (physical), in landscape: target is 2400x1080
        // Video: 1600x720, Container: 1920x1080 in fullscreen
        let (cw, ch) = (1920.0, 1080.0);
        let (vw, vh) = (1600.0, 720.0);
        let (dw, dh) = (1080, 2400);

        let center = map_click_to_device(960.0, 540.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Stretch, dw, dh, true);
        assert!(center.is_inside);
        assert_eq!(center.norm_x, 0.5);
        assert_eq!(center.norm_y, 0.5);
        assert_eq!(center.device_x, 2400 / 2);
        assert_eq!(center.device_y, 1080 / 2);
    }

    #[test]
    fn test_fill_mode_crops_correctly() {
        // Container: 500x500, Video: 500x1000 (aspect 1:2)
        // Fill will scale width to 500, height to 1000, top = (500-1000)/2 = -250
        let (cw, ch) = (500.0, 500.0);
        let (vw, vh) = (500.0, 1000.0);
        let (dw, dh) = (1080, 2160);

        // Center of container (250, 250) corresponds to video center
        let center = map_click_to_device(250.0, 250.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fill, dw, dh, false);
        assert!(center.is_inside);
        assert_eq!(center.norm_x, 0.5);
        assert_eq!(center.norm_y, 0.5);

        // Clicks outside container bounds are rejected
        let outside = map_click_to_device(-10.0, 250.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Fill, dw, dh, false);
        assert!(!outside.is_inside);
    }

    #[test]
    fn test_stretch_mode_mapping() {
        let (cw, ch) = (800.0, 600.0);
        let (vw, vh) = (1080.0, 2400.0);
        let (dw, dh) = (1080, 2400);

        let p = map_click_to_device(200.0, 450.0, 0.0, 0.0, cw, ch, vw, vh, ScaleMode::Stretch, dw, dh, false);
        assert!(p.is_inside);
        assert_eq!(p.norm_x, 0.25);
        assert_eq!(p.norm_y, 0.75);
        assert_eq!(p.device_x, (0.25f64 * 1080.0).round() as u32);
        assert_eq!(p.device_y, (0.75f64 * 2400.0).round() as u32);
    }

    #[test]
    fn test_relative_pan_stationary_ignored() {
        // Delta 0 or tiny micro-jitter (e.g. 0.5px on 1920x1080)
        let pan = calculate_relative_pan(0.5, 0.2, 1920.0, 1080.0, 1.0, 1.0, false, 5);
        assert!(pan.is_none(), "Micro-movement within deadzone must return None");
    }

    #[test]
    fn test_relative_pan_invert_y() {
        let normal = calculate_relative_pan(0.0, 50.0, 1000.0, 1000.0, 1.0, 1.0, false, 5).unwrap();
        let inverted = calculate_relative_pan(0.0, 50.0, 1000.0, 1000.0, 1.0, 1.0, true, 5).unwrap();

        // Normal dy positive moves end_y higher than start_y
        assert!(normal.end_y > normal.start_y);
        // Inverted dy moves in opposite direction
        assert!(inverted.end_y < inverted.start_y);
    }

    #[test]
    fn test_relative_pan_bounded_clamp() {
        // Massive mouse jump (10,000 pixels)
        let pan = calculate_relative_pan(10000.0, 10000.0, 1920.0, 1080.0, 2.0, 2.0, false, 5).unwrap();
        // Clamped to max delta 0.35, so span between start and end cannot exceed 0.35
        let span_x = (pan.end_x - pan.start_x).abs();
        let span_y = (pan.end_y - pan.start_y).abs();
        assert!(span_x <= 0.351, "Pan span X must be bounded: actual {}", span_x);
        assert!(span_y <= 0.351, "Pan span Y must be bounded: actual {}", span_y);
        assert!(pan.start_x >= 0.05 && pan.end_x <= 0.95);
        assert!(pan.start_y >= 0.05 && pan.end_y <= 0.95);
    }

    #[test]
    fn test_relative_pan_sensitivity_scaling() {
        let low_sens = calculate_relative_pan(100.0, 0.0, 1000.0, 1000.0, 0.5, 0.5, false, 5).unwrap();
        let high_sens = calculate_relative_pan(100.0, 0.0, 1000.0, 1000.0, 1.5, 1.5, false, 5).unwrap();
        let low_span = (low_sens.end_x - low_sens.start_x).abs();
        let high_span = (high_sens.end_x - high_sens.start_x).abs();
        assert!(high_span > low_span * 2.5, "Higher sensitivity must produce larger pan vector");
    }
}
