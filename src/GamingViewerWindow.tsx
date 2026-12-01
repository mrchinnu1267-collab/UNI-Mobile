import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Gamepad2,
  Maximize2,
  Minimize2,
  X,
  Activity,
  Check,
  Layers,
} from "lucide-react";
import { LiveMirrorCanvas, type ScaleMode } from "./LiveMirrorCanvas";
import {
  ClickEngine,
  type ClickDiagnostics,
} from "./utils/clickEngine";
import {
  RelativeNavigationEngine,
  type RelativeNavDiagnostics,
} from "./utils/relativeNavigation";
import { type VideoRect } from "./utils/coordinates";
import { JoystickController } from "./utils/joystickController";
import { HudOverlayView } from "./components/HudInteractionEditor";
import { type ControlProfile } from "./App";

export function GamingViewerWindow() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [scaleMode, setScaleMode] = useState<ScaleMode>("fit");
  const [showHud, setShowHud] = useState(true);
  const [showOverlay, setShowOverlay] = useState(true);
  const [measuredFps, setMeasuredFps] = useState(0);

  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({ width: 1080, height: 1920 });
  const [liveOrientation, setLiveOrientation] = useState<"portrait" | "landscape">("portrait");
  const [videoRect, setVideoRect] = useState<VideoRect>({ left: 0, top: 0, width: 0, height: 0 });
  const [activeProfile, setActiveProfile] = useState<ControlProfile | null>(null);
  const [pressedKeys, setPressedKeys] = useState<string[]>([]);

  const [detectedHz, setDetectedHz] = useState<number>(144);
  const [renderFps, setRenderFps] = useState<number>(144);

  // Dedicated ClickEngine instance for reliable left-click touch input
  const clickEngineRef = useRef<ClickEngine | null>(null);
  if (!clickEngineRef.current) {
    clickEngineRef.current = new ClickEngine({
      mouseInputEnabled: true,
      leftClickEnabled: true,
      scaleMode: "fit",
    });
  }
  const clickEngine = clickEngineRef.current;

  const [diagnostics, setDiagnostics] = useState<ClickDiagnostics>(() => clickEngine.getDiagnostics());

  useEffect(() => {
    return clickEngine.subscribe((diag) => {
      setDiagnostics({ ...diag });
    });
  }, [clickEngine]);

  // Sync scaleMode into clickEngine
  useEffect(() => {
    clickEngine.updateSettings({ scaleMode });
  }, [clickEngine, scaleMode]);

  const relativeNavRef = useRef<RelativeNavigationEngine | null>(null);
  if (!relativeNavRef.current) {
    relativeNavRef.current = new RelativeNavigationEngine();
  }
  const relativeNav = relativeNavRef.current;
  const [relativeNavDiag, setRelativeNavDiag] = useState<RelativeNavDiagnostics>(() => relativeNav.getDiagnostics());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageDragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);

  useEffect(() => {
    return relativeNav.subscribe((diag) => {
      setRelativeNavDiag({ ...diag });
    });
  }, [relativeNav]);

  useEffect(() => {
    relativeNav.setFullscreen(isFullscreen);
  }, [relativeNav, isFullscreen]);

  // Measure host display refresh rate and render rate via requestAnimationFrame
  useEffect(() => {
    let frameCount = 0;
    let lastTime = performance.now();
    let animId: number;

    const measureFrame = (now: number) => {
      frameCount++;
      const elapsed = now - lastTime;
      if (elapsed >= 1000) {
        const measured = Math.round((frameCount * 1000) / elapsed);
        setRenderFps(measured);
        if (measured >= 135) setDetectedHz(144);
        else if (measured >= 110) setDetectedHz(120);
        else if (measured >= 80) setDetectedHz(90);
        else setDetectedHz(60);
        frameCount = 0;
        lastTime = now;
      }
      animId = requestAnimationFrame(measureFrame);
    };

    animId = requestAnimationFrame(measureFrame);
    return () => cancelAnimationFrame(animId);
  }, []);

  useEffect(() => {
    // Initialize fullscreen state accurately from window
    getCurrentWindow().isFullscreen().then(setIsFullscreen).catch(() => {});

    invoke("start_video_stream", { port: 28101, mode: "reuse" }).catch(() => {});
    invoke("request_stream_keyframe").catch(() => {});

    const handleKeyDown = async (e: KeyboardEvent) => {
      if (isFullscreen) {
        const handledByFreeLook = relativeNav.handleKeyDown(e, stageRef.current);
        if (handledByFreeLook) return;
      }

      if (e.key === "F11") {
        e.preventDefault();
        try {
          const win = getCurrentWindow();
          const cur = await win.isFullscreen();
          await win.setFullscreen(!cur);
          setIsFullscreen(!cur);
        } catch (_) {}
      } else if (e.key === "Escape") {
        try {
          const win = getCurrentWindow();
          const cur = await win.isFullscreen();
          if (cur) {
            await win.setFullscreen(false);
            setIsFullscreen(false);
          }
        } catch (_) {}
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Load active profile from localStorage for HUD display
  useEffect(() => {
    try {
      const raw = localStorage.getItem("uni-mobile-profiles-v2") || localStorage.getItem("uni-mobile-profiles-v1");
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          const active = list.find((p: any) => p.isDefault) || list[0];
          setActiveProfile(active);
          if (active.orientation) {
            setLiveOrientation(active.orientation === "Landscape" ? "landscape" : "portrait");
          }
        }
      }
    } catch (_) {}
  }, []);

  // Keyboard shortcut listener for active profile mappings in viewer window
  useEffect(() => {
    if (!activeProfile?.mappings) return;

    const movementControllers = new Map<number, JoystickController>();
    const movementGeometry = (m: ControlProfile["mappings"][number]) => ({
      x: Math.max(0, Math.min(1, m.x / 100)),
      y: Math.max(0, Math.min(1, m.y / 100)),
      radius: Math.max(0.04, Math.min(0.18, (Number(m.settings?.radius) || 72) / 1000)),
    });
    const directionForKey = (m: ControlProfile["mappings"][number], key: string): string | null => {
      const up = String(m.settings?.upKey ?? "W").toUpperCase();
      const down = String(m.settings?.downKey ?? "S").toUpperCase();
      const left = String(m.settings?.leftKey ?? "A").toUpperCase();
      const right = String(m.settings?.rightKey ?? "D").toUpperCase();
      if (key === up) return "W";
      if (key === down) return "S";
      if (key === left) return "A";
      if (key === right) return "D";
      return null;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) {
        e.preventDefault();
        return;
      }
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable)
      ) {
        return;
      }

      const keyUpper = e.key.toUpperCase();
      const normKey =
        e.code === "Space" ? "SPACE" :
        e.code === "Tab" ? "TAB" :
        e.code === "Escape" ? "ESC" :
        e.code === "Enter" ? "ENTER" :
        e.code === "Backspace" ? "BACKSPACE" :
        e.code.startsWith("Shift") ? "SHIFT" :
        keyUpper;

      const matched = activeProfile.mappings.filter((m) => {
        const mKey = m.key.toUpperCase();
        if (mKey === normKey || mKey === keyUpper) return true;
        if (m.kind === "dpad" || m.kind === "joystick") {
          const up = String(m.settings?.upKey ?? "W").toUpperCase();
          const down = String(m.settings?.downKey ?? "S").toUpperCase();
          const left = String(m.settings?.leftKey ?? "A").toUpperCase();
          const right = String(m.settings?.rightKey ?? "D").toUpperCase();
          return [up, down, left, right].includes(normKey);
        }
        return false;
      });

      if (matched.length > 0) {
        e.preventDefault();
        setPressedKeys((prev) => (prev.includes(normKey) ? prev : [...prev, normKey]));

        matched.forEach((m) => {
          const xNorm = m.x / 100;
          const yNorm = m.y / 100;

          if (m.kind === "tap" || m.kind === "customKey") {
            const actLower = m.action.toLowerCase();
            if (actLower.includes("back")) {
              invoke("send_input_key", { keyCode: 4 }).catch(() => {});
            } else if (actLower.includes("home")) {
              invoke("send_input_key", { keyCode: 3 }).catch(() => {});
            } else if (actLower.includes("recent") || actLower.includes("app switch")) {
              invoke("send_input_key", { keyCode: 187 }).catch(() => {});
            } else {
              invoke("send_input_tap", { x: xNorm, y: yNorm }).catch(() => {});
            }
          } else if (m.kind === "longPress") {
            const duration = Number(m.settings?.duration) || 600;
            invoke("send_input_long_press", { x: xNorm, y: yNorm, duration }).catch(() => {});
          } else if (m.kind === "repeat") {
            const count = Number(m.settings?.count) || 3;
            const interval = Number(m.settings?.interval) || 100;
            for (let i = 0; i < count; i++) {
              setTimeout(() => {
                invoke("send_input_tap", { x: xNorm, y: yNorm }).catch(() => {});
              }, i * interval);
            }
          } else if (m.kind === "scroll" || m.kind === "swipe") {
            const dir = String(m.settings?.direction ?? "Up");
            const rad = (Number(m.settings?.radius) || 50) / 100;
            const x1 = xNorm;
            const y1 = yNorm;
            let x2 = xNorm;
            let y2 = yNorm;
            if (dir === "Up") y2 = Math.max(0.05, y1 - rad);
            else if (dir === "Down") y2 = Math.min(0.95, y1 + rad);
            else if (dir === "Left") x2 = Math.max(0.05, x1 - rad);
            else if (dir === "Right") x2 = Math.min(0.95, x1 + rad);
            invoke("send_input_swipe", { startX: x1, startY: y1, endX: x2, endY: y2, duration: 150 }).catch(() => {});
          } else if (m.kind === "dpad" || m.kind === "joystick") {
            const direction = directionForKey(m, normKey);
            if (direction) {
              let controller = movementControllers.get(m.id);
              if (!controller) {
                controller = new JoystickController();
                movementControllers.set(m.id, controller);
              }
              controller.handleKeyDown(direction, movementGeometry(m));
            }
          }
        });
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const keyUpper = e.key.toUpperCase();
      const normKey =
        e.code === "Space" ? "SPACE" :
        e.code === "Tab" ? "TAB" :
        e.code === "Escape" ? "ESC" :
        e.code === "Enter" ? "ENTER" :
        e.code === "Backspace" ? "BACKSPACE" :
        e.code.startsWith("Shift") ? "SHIFT" :
        keyUpper;

      setPressedKeys((prev) => prev.filter((k) => k !== normKey && k !== keyUpper));
      activeProfile.mappings.forEach((m) => {
        if (m.kind !== "dpad" && m.kind !== "joystick") return;
        const direction = directionForKey(m, normKey);
        const controller = movementControllers.get(m.id);
        if (direction && controller) controller.handleKeyUp(direction, movementGeometry(m));
      });
    };

    const handleClear = () => {
      movementControllers.forEach((controller) => controller.releaseAll());
      movementControllers.clear();
      setPressedKeys([]);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleClear);
    document.addEventListener("visibilitychange", handleClear);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleClear);
      document.removeEventListener("visibilitychange", handleClear);
      movementControllers.forEach((controller) => controller.destroy());
      movementControllers.clear();
    };
  }, [activeProfile]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (
      relativeNav.getState() !== "OFF" ||
      (typeof document !== "undefined" && document.pointerLockElement !== null) ||
      performance.now() - relativeNav.getLastTransitionTime() < 400
    ) {
      e.preventDefault();
      return;
    }
    stageDragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };

  const handleStagePointerCancel = () => {
    stageDragStartRef.current = null;
  };

  // A short left click becomes a tap; pointer movement becomes a normalized Android drag.
  const handleStagePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    const dragStart = stageDragStartRef.current;
    stageDragStartRef.current = null;
    if (relativeNav.getState() !== "OFF") return;
    if (typeof document !== "undefined" && document.pointerLockElement !== null) return;
    if (performance.now() - relativeNav.getLastTransitionTime() < 400) return;
    if (e.button !== 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const physicalW = videoDims.width > 0 ? videoDims.width : (liveOrientation === "landscape" ? 2400 : 1080);
    const physicalH = videoDims.height > 0 ? videoDims.height : (liveOrientation === "landscape" ? 1080 : 2400);
    const videoW = videoDims.width > 0 ? videoDims.width : (liveOrientation === "landscape" ? 1920 : 1080);
    const videoH = videoDims.height > 0 ? videoDims.height : (liveOrientation === "landscape" ? 1080 : 1920);

    if (dragStart && dragStart.pointerId === e.pointerId &&
        Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) >= 8) {
      await clickEngine.handleLeftDrag(
        dragStart.x, dragStart.y, e.clientX, e.clientY, rect,
        videoW, videoH, physicalW, physicalH, liveOrientation === "landscape", 300
      );
      return;
    }

    await clickEngine.handleLeftClick(
      e.clientX, e.clientY, rect, videoW, videoH, physicalW, physicalH,
      liveOrientation === "landscape", e.button
    );
  };

  const renderCommandStatus = () => {
    switch (diagnostics.state) {
      case "CLICK_PENDING":
        return (
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: "5px",
              padding: "2px 8px",
              borderRadius: "12px",
              backgroundColor: "rgba(234, 179, 8, 0.2)",
              color: "#eab308",
              fontSize: "11px",
              fontWeight: 700,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#eab308" }} />
            PENDING
          </span>
        );
      case "COMPLETED":
        return (
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "2px 8px",
              borderRadius: "12px",
              backgroundColor: "rgba(34, 197, 94, 0.2)",
              color: "#22c55e",
              fontSize: "11px",
              fontWeight: 700,
            }}
          >
            <Check size={12} />
            {diagnostics.latencyMs ?? 0}ms
          </span>
        );
      case "FAILED":
        return (
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "2px 8px",
              borderRadius: "12px",
              backgroundColor: "rgba(239, 68, 68, 0.2)",
              color: "#ef4444",
              fontSize: "11px",
              fontWeight: 700,
            }}
            title={diagnostics.error ?? "Click failed"}
          >
            <X size={12} />
            FAILED
          </span>
        );
      case "IDLE":
      default:
        return (
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: "5px",
              padding: "2px 8px",
              borderRadius: "12px",
              backgroundColor: "rgba(59, 130, 246, 0.15)",
              color: "#60a5fa",
              fontSize: "11px",
              fontWeight: 600,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#22c55e" }} />
            IDLE
          </span>
        );
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "#020408",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        userSelect: "none",
        fontFamily: "'Inter', system-ui, sans-serif",
      }}
    >
      {/* Interactive Live Mirror Stage */}
      <div
        ref={stageRef}
        style={{
          flex: 1,
          position: "relative",
          width: "100%",
          height: "100%",
          cursor: relativeNavDiag.isLocked ? "none" : "crosshair",
        }}
        onPointerDown={handleStagePointerDown}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Free Look Status Indicator (Designated Orange Reference Position) */}
        <div
          style={{
            position: "absolute",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10002,
            display: "flex",
            alignItems: "center",
            gap: 8,
            backgroundColor: relativeNavDiag.isActive
              ? "rgba(17, 19, 24, 0.94)"
              : "rgba(17, 19, 24, 0.85)",
            border: relativeNavDiag.isActive
              ? "1px solid #25B879"
              : relativeNavDiag.state === "LOCK_REQUESTED"
              ? "1px solid #4D8DFF"
              : "1px solid #E9A23B",
            boxShadow: relativeNavDiag.isActive
              ? "0 4px 16px rgba(37, 184, 121, 0.35)"
              : "0 2px 10px rgba(0, 0, 0, 0.4)",
            padding: "5px 14px",
            borderRadius: "20px",
            color: "#F3F5F8",
            fontSize: "12px",
            fontFamily: "'Inter', system-ui, sans-serif",
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              backgroundColor: relativeNavDiag.isActive
                ? "#25B879"
                : relativeNavDiag.state === "LOCK_REQUESTED"
                ? "#4D8DFF"
                : "#E9A23B",
              boxShadow: relativeNavDiag.isActive
                ? "0 0 8px #25B879"
                : "0 0 6px rgba(233, 162, 59, 0.6)",
            }}
          />
          <span style={{ fontWeight: 700, letterSpacing: "0.5px" }}>
            {relativeNavDiag.isActive
              ? "FREE LOOK: ACTIVE"
              : relativeNavDiag.state === "LOCK_REQUESTED"
              ? "FREE LOOK: LOCKING..."
              : "FREE LOOK: OFF"}
          </span>
          <span style={{ color: "#9BA6B5", fontSize: "11px" }}>
            [{relativeNav.getSettings().activationKey.toUpperCase()}]
          </span>
        </div>
        <LiveMirrorCanvas
          isMirroring={true}
          scaleMode={scaleMode}
          disableInput={true}
          targetFps={120}
          onMeasuredFpsUpdate={setMeasuredFps}
          onOrientationChange={(newOrient, dims) => {
            setLiveOrientation(newOrient);
            if (dims.width > 0 && dims.height > 0) {
              setVideoDims(dims);
            }
          }}
          onVideoRectChange={setVideoRect}
          showDebugOverlay={false}
        />

        {showOverlay && activeProfile && (
          <HudOverlayView
            videoRect={videoRect}
            mappings={activeProfile.mappings}
            selectedId={null}
            editMode={false}
            overlaysVisible={activeProfile.overlaysVisible ?? true}
            showLabels={true}
            overlayOpacity={activeProfile.overlayOpacity ?? 50}
            showGrid={false}
            snapToGrid={false}
            gridStep={5}
            pressedKeys={pressedKeys}
            onSelectMapping={() => {}}
            onUpdateMapping={() => {}}
            onCommitChange={() => {}}
          />
        )}
      </div>

      {/* Top Floating Control Bar */}
      <div
        style={{
          position: "absolute",
          top: 14,
          right: 18,
          zIndex: 1000,
          display: "flex",
          alignItems: "center",
          gap: "8px",
          backgroundColor: "rgba(15, 23, 42, 0.88)",
          backdropFilter: "blur(12px)",
          border: "1px solid rgba(255, 255, 255, 0.15)",
          borderRadius: "16px",
          padding: "5px 12px",
          boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "6px", paddingRight: "8px", borderRight: "1px solid rgba(255,255,255,0.12)" }}>
          <Gamepad2 size={15} color="#60a5fa" />
          <span style={{ fontSize: "11px", fontWeight: 700, color: "#f8fafc" }}>
            {activeProfile ? activeProfile.name : "UNI Controls Viewer"}
          </span>
        </div>

        {/* Input Command Status */}
        {renderCommandStatus()}

        {/* Free Look Status Pill */}
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: "5px",
            padding: "2px 8px",
            borderRadius: "12px",
            backgroundColor: relativeNavDiag.isActive
              ? "rgba(37, 184, 121, 0.15)"
              : relativeNavDiag.state === "LOCK_REQUESTED"
              ? "rgba(77, 141, 255, 0.15)"
              : "rgba(233, 162, 59, 0.15)",
            border: relativeNavDiag.isActive
              ? "1px solid #25B879"
              : relativeNavDiag.state === "LOCK_REQUESTED"
              ? "1px solid #4D8DFF"
              : "1px solid #E9A23B",
            color: relativeNavDiag.isActive
              ? "#25B879"
              : relativeNavDiag.state === "LOCK_REQUESTED"
              ? "#4D8DFF"
              : "#E9A23B",
            fontSize: "11px",
            fontWeight: 600,
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              backgroundColor: relativeNavDiag.isActive
                ? "#25B879"
                : relativeNavDiag.state === "LOCK_REQUESTED"
                ? "#4D8DFF"
                : "#E9A23B",
            }}
          />
          {relativeNavDiag.isActive
            ? "FREE LOOK: ACTIVE [F1]"
            : relativeNavDiag.state === "LOCK_REQUESTED"
            ? "FREE LOOK: LOCKING..."
            : "FREE LOOK: OFF [F1]"}
        </span>

        {/* Toggle Controls Overlay */}
        <button
          title="Toggle Controls Overlay"
          onClick={() => setShowOverlay((o) => !o)}
          style={{ ...iconBtnStyle, color: showOverlay ? "#38bdf8" : "#64748b" }}
        >
          <Layers size={15} />
        </button>

        {/* Toggle Performance HUD */}
        <button
          title="Toggle Performance HUD"
          onClick={() => setShowHud((h) => !h)}
          style={{ ...iconBtnStyle, color: showHud ? "#10b981" : "#64748b" }}
        >
          <Activity size={15} />
        </button>

        {/* Scale Mode Selectors */}
        <div style={{ display: "flex", gap: "2px" }}>
          {(["fit", "fill", "stretch"] as ScaleMode[]).map((mode) => (
            <button
              key={mode}
              onClick={() => setScaleMode(mode)}
              style={{
                ...pillBtnStyle,
                backgroundColor: scaleMode === mode ? "rgba(59, 130, 246, 0.5)" : "transparent",
                color: scaleMode === mode ? "#60a5fa" : "#94a3b8",
              }}
            >
              {mode.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Fullscreen Toggle */}
        <button
          title={isFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen (F11)"}
          onClick={async () => {
            const win = getCurrentWindow();
            const cur = await win.isFullscreen();
            await win.setFullscreen(!cur);
            setIsFullscreen(!cur);
          }}
          style={iconBtnStyle}
        >
          {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>

        {/* Close Window */}
        <button
          title="Close Viewer Window"
          onClick={async () => {
            const win = getCurrentWindow();
            await win.close();
          }}
          style={{ ...iconBtnStyle, color: "#f87171" }}
        >
          <X size={15} />
        </button>
      </div>

      {/* Floating Performance HUD (When showHud = true) */}
      {showHud && (
        <div
          style={{
            position: "absolute",
            bottom: 12,
            right: 14,
            backgroundColor: "rgba(10, 15, 30, 0.75)",
            backdropFilter: "blur(6px)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "16px",
            padding: "4px 12px",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            fontSize: "11px",
            color: "#94a3b8",
            pointerEvents: "none",
            fontFamily: "monospace",
          }}
        >
          <span style={{ color: "#10b981" }}>● Physical Stream</span>
          <span>Decode: {measuredFps || 60} FPS | Render: {renderFps || detectedHz} FPS ({detectedHz} Hz)</span>
          {diagnostics.latencyMs !== null && (
            <span style={{ color: "#38bdf8" }}>{diagnostics.latencyMs}ms Tap</span>
          )}
          <span>Clicks: {diagnostics.totalClicksAccepted} acc / {diagnostics.totalClicksRejected} rej</span>
        </div>
      )}
    </div>
  );
}

const iconBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#94a3b8",
  cursor: "pointer",
  padding: "4px",
  borderRadius: "6px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const pillBtnStyle: React.CSSProperties = {
  border: "none",
  borderRadius: "12px",
  fontSize: "11px",
  fontWeight: 600,
  padding: "4px 8px",
  cursor: "pointer",
};
