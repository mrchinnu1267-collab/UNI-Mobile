import React, { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  SlidersHorizontal,
  Keyboard,
  ClipboardCopy,
  Volume2,
  VolumeX,
  Camera,
  Smartphone,
  Settings,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Copy,
  RotateCcw,
  Save,
  Download,
  Upload,
  Search,
  Undo2,
  Redo2,
  Check,
  Battery,
  BatteryCharging,
  FileUp,
  RefreshCw,
} from "lucide-react";
import { type ScaleMode } from "../utils/coordinates";
import { type ClickDiagnostics } from "../utils/clickEngine";
import {
  type RelativeNavSettings,
  type RelativeNavDiagnostics,
} from "../utils/relativeNavigation";
import { type KeyMapping, type ControlProfile, type AndroidDevice } from "../App";
import { GENERAL_INTERACTION_TOOLS, type HudTool } from "./HudInteractionEditor";

export type ToolbarSection =
  | "controls"
  | "keyboard"
  | "clipboard"
  | "volume"
  | "screenshot"
  | "deviceInfo"
  | "settings";

export interface BatteryInfoData {
  level: number;
  scale: number;
  status: string;
  health: string;
  present: boolean;
  temperature_c: number;
  voltage_mv: number;
  plugged: string;
}

export interface ExtendedDeviceInfoData {
  serial: string;
  model: string;
  manufacturer: string;
  brand: string;
  android_version: string;
  sdk_level: number;
  build_id: string;
  battery: BatteryInfoData | null;
  display: {
    width: number;
    height: number;
    rotation: number;
    is_landscape: boolean;
  } | null;
}

export interface EmulatorToolbarProps {
  isOpen: boolean;
  activeSection: ToolbarSection | null;
  onSelectSection: (section: ToolbarSection | null) => void;
  selectedDevice: AndroidDevice | null;
  // Controls Editor props
  activeProfile: ControlProfile;
  mappings: KeyMapping[];
  selectedId: number | null;
  editMode: boolean;
  onToggleEditMode: () => void;
  onSelectMapping: (id: number | null) => void;
  onAddTool: (tool: HudTool) => void;
  onUpdateMapping: (id: number, changes: Partial<KeyMapping>) => void;
  onDeleteMapping: (id: number) => void;
  onDuplicateMapping: (id: number) => void;
  showGrid: boolean;
  onToggleGrid: (show: boolean) => void;
  snapToGrid: boolean;
  onToggleSnap: (snap: boolean) => void;
  gridStep: number;
  onChangeGridStep: (step: number) => void;
  overlaysVisible: boolean;
  onToggleOverlaysVisible: (vis: boolean) => void;
  showLabels: boolean;
  onToggleShowLabels: (show: boolean) => void;
  overlayOpacity: number;
  onChangeOpacity: (op: number) => void;
  orientation: "Portrait" | "Landscape";
  onToggleOrientation: (orient: "Portrait" | "Landscape") => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  undoCount: number;
  redoCount: number;
  // Profiles
  profiles: ControlProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
  onSaveProfile: () => void;
  onDuplicateProfile: () => void;
  onResetProfile: () => void;
  onExportProfile: () => void;
  onImportProfile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  // Diagnostics & settings
  scaleMode: ScaleMode;
  onChangeScaleMode: (mode: ScaleMode) => void;
  streamDims: { width: number; height: number };
  measuredFps: number;
  renderFps: number;
  detectedHz: number;
  diagnostics: ClickDiagnostics;
  onResetSettings: () => void;
  showAlert: (msg: string) => void;
  // Free Look / Relative Navigation
  freeLookSettings?: RelativeNavSettings;
  freeLookDiag?: RelativeNavDiagnostics;
  onUpdateFreeLookSettings?: (updates: Partial<RelativeNavSettings>) => void;
  onResetFreeLookSettings?: () => void;
  isFullscreen?: boolean;
}

export function EmulatorToolbar({
  isOpen,
  activeSection,
  onSelectSection,
  selectedDevice,
  activeProfile,
  mappings,
  selectedId,
  editMode,
  onToggleEditMode,
  onSelectMapping,
  onAddTool,
  onUpdateMapping,
  onDeleteMapping,
  onDuplicateMapping,
  showGrid,
  onToggleGrid,
  snapToGrid,
  onToggleSnap,
  gridStep,
  onChangeGridStep,
  overlaysVisible,
  onToggleOverlaysVisible,
  showLabels,
  onToggleShowLabels,
  overlayOpacity,
  onChangeOpacity,
  orientation,
  onToggleOrientation,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  undoCount,
  redoCount,
  profiles,
  selectedProfileId,
  onSelectProfile,
  onSaveProfile,
  onDuplicateProfile,
  onResetProfile,
  onExportProfile,
  onImportProfile,
  scaleMode,
  onChangeScaleMode,
  streamDims,
  measuredFps,
  renderFps,
  detectedHz,
  diagnostics,
  onResetSettings,
  showAlert,
  freeLookSettings,
  freeLookDiag,
  onUpdateFreeLookSettings,
  onResetFreeLookSettings,
  isFullscreen,
}: EmulatorToolbarProps) {
  // Device context state
  const [extInfo, setExtInfo] = useState<ExtendedDeviceInfoData | null>(null);
  const [loadingDevice, setLoadingDevice] = useState(false);

  // Clipboard state
  const [clipboardText, setClipboardText] = useState("");
  const [clipboardInput, setClipboardInput] = useState("");
  const [clipboardStatus, setClipboardStatus] = useState<string | null>(null);

  // Volume state
  const [volumeFeedback, setVolumeFeedback] = useState<string | null>(null);

  // Screenshot state
  const [screenshotData, setScreenshotData] = useState<string | null>(null);
  const [capturingScreenshot, setCapturingScreenshot] = useState(false);

  // APK Install state
  const [apkPath, setApkPath] = useState("");
  const [installingApk, setInstallingApk] = useState(false);
  const [apkStatus, setApkStatus] = useState<string | null>(null);

  // Key search & capture
  const [searchQuery, setSearchQuery] = useState("");
  const [capturingKeyId, setCapturingKeyId] = useState<number | null>(null);

  // Load device info when device info section is opened
  useEffect(() => {
    if (activeSection === "deviceInfo" && selectedDevice) {
      setLoadingDevice(true);
      invoke<ExtendedDeviceInfoData>("get_extended_device_info", { serial: selectedDevice.serial })
        .then((res) => {
          setExtInfo(res);
          setLoadingDevice(false);
        })
        .catch(() => {
          setLoadingDevice(false);
        });
    }
  }, [activeSection, selectedDevice]);

  // Key recording for shortcut tab
  useEffect(() => {
    if (capturingKeyId === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      let assignedKey = e.key.toUpperCase();
      if (e.code === "Space") assignedKey = "SPACE";
      else if (e.code === "Tab") assignedKey = "TAB";
      else if (e.code === "Escape") assignedKey = "ESC";
      else if (e.code === "Enter") assignedKey = "ENTER";
      else if (e.code === "Backspace") assignedKey = "BACKSPACE";

      onUpdateMapping(capturingKeyId, { key: assignedKey });
      setCapturingKeyId(null);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [capturingKeyId, onUpdateMapping]);

  // Volume Dispatch
  const handleVolume = async (action: "up" | "down" | "mute") => {
    try {
      await invoke("adjust_device_volume", { action, serial: selectedDevice?.serial });
      const label = action === "up" ? "Volume Up (+)" : action === "down" ? "Volume Down (-)" : "Mute (Audio)";
      setVolumeFeedback(label);
      setTimeout(() => setVolumeFeedback(null), 1500);
    } catch (err) {
      showAlert(`Volume adjustment failed: ${err}`);
    }
  };

  // Clipboard Read
  const handleReadClipboard = async () => {
    try {
      const text = await invoke<string>("get_device_clipboard", { serial: selectedDevice?.serial });
      setClipboardText(text);
      setClipboardStatus("Fetched from Android clipboard");
      setTimeout(() => setClipboardStatus(null), 2000);
    } catch (err) {
      showAlert(`Failed to read clipboard: ${err}`);
    }
  };

  // Clipboard Send
  const handleSendClipboard = async () => {
    if (!clipboardInput.trim()) return;
    try {
      await invoke("set_device_clipboard", { text: clipboardInput, serial: selectedDevice?.serial });
      setClipboardStatus("Sent to Android clipboard");
      setTimeout(() => setClipboardStatus(null), 2000);
    } catch (err) {
      showAlert(`Failed to set clipboard: ${err}`);
    }
  };

  // Screenshot Capture
  const handleTakeScreenshot = async () => {
    setCapturingScreenshot(true);
    try {
      const dataUrl = await invoke<string>("take_device_screenshot", { serial: selectedDevice?.serial });
      setScreenshotData(dataUrl);
      setCapturingScreenshot(false);
    } catch (err) {
      setCapturingScreenshot(false);
      showAlert(`Failed to capture screenshot: ${err}`);
    }
  };

  // APK Install
  const handleInstallApk = async () => {
    if (!apkPath.trim()) return;
    setInstallingApk(true);
    setApkStatus(null);
    try {
      const res = await invoke<string>("install_apk_file", { apkPath: apkPath.trim(), serial: selectedDevice?.serial });
      setApkStatus(res);
      setInstallingApk(false);
    } catch (err) {
      setInstallingApk(false);
      setApkStatus(`Error: ${err}`);
    }
  };

  const selectedMapping = mappings.find((m) => m.id === selectedId) || null;

  return (
    <div className="uni-zone-toolbar">
      {/* ──────────────────────────────────────────────────
          COLLAPSED ICON STRIP (Always Visible)
          ────────────────────────────────────────────────── */}
      <div className="uni-toolbar-strip" aria-label="Dockable Side Toolbar">
        <div className="uni-toolbar-nav">
          <button
            className={`uni-tool-icon-btn ${activeSection === "controls" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "controls" && isOpen ? null : "controls")}
            title="Controls Editor"
          >
            <SlidersHorizontal size={17} />
          </button>

          <button
            className={`uni-tool-icon-btn ${activeSection === "keyboard" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "keyboard" && isOpen ? null : "keyboard")}
            title="Keyboard Shortcuts"
          >
            <Keyboard size={17} />
          </button>

          <button
            className={`uni-tool-icon-btn ${activeSection === "clipboard" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "clipboard" && isOpen ? null : "clipboard")}
            title="Clipboard Synchronization"
          >
            <ClipboardCopy size={17} />
          </button>

          <button
            className={`uni-tool-icon-btn ${activeSection === "volume" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "volume" && isOpen ? null : "volume")}
            title="Device Volume Controls"
          >
            <Volume2 size={17} />
          </button>

          <button
            className={`uni-tool-icon-btn ${activeSection === "screenshot" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "screenshot" && isOpen ? null : "screenshot")}
            title="Screenshot Capture"
          >
            <Camera size={17} />
          </button>

          <button
            className={`uni-tool-icon-btn ${activeSection === "deviceInfo" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "deviceInfo" && isOpen ? null : "deviceInfo")}
            title="Device Information"
          >
            <Smartphone size={17} />
          </button>

          <button
            className={`uni-tool-icon-btn ${activeSection === "settings" && isOpen ? "active" : ""}`}
            onClick={() => onSelectSection(activeSection === "settings" && isOpen ? null : "settings")}
            title="Application Settings"
          >
            <Settings size={17} />
          </button>
        </div>

        {/* Bottom Expand / Collapse Toggle Button */}
        <button
          className="uni-tool-icon-btn"
          onClick={() => onSelectSection(isOpen ? null : activeSection || "controls")}
          title={isOpen ? "Collapse Toolbar" : "Expand Toolbar Panel"}
        >
          {isOpen ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
        </button>
      </div>

      {/* ──────────────────────────────────────────────────
          EXPANDED DRAWER PANEL
          ────────────────────────────────────────────────── */}
      {isOpen && activeSection && (
        <aside className="uni-toolbar-drawer" aria-label="Utility Panel Drawer">
          <div className="uni-drawer-header">
            <div className="uni-drawer-title">
              {activeSection === "controls" && <SlidersHorizontal size={15} color="#4D8DFF" />}
              {activeSection === "keyboard" && <Keyboard size={15} color="#4D8DFF" />}
              {activeSection === "clipboard" && <ClipboardCopy size={15} color="#4D8DFF" />}
              {activeSection === "volume" && <Volume2 size={15} color="#4D8DFF" />}
              {activeSection === "screenshot" && <Camera size={15} color="#4D8DFF" />}
              {activeSection === "deviceInfo" && <Smartphone size={15} color="#4D8DFF" />}
              {activeSection === "settings" && <Settings size={15} color="#4D8DFF" />}
              <span>
                {activeSection === "controls" && "Controls Editor"}
                {activeSection === "keyboard" && "Keyboard Shortcuts"}
                {activeSection === "clipboard" && "Clipboard Sync"}
                {activeSection === "volume" && "Volume Control"}
                {activeSection === "screenshot" && "Screenshot Capture"}
                {activeSection === "deviceInfo" && "Device Information"}
                {activeSection === "settings" && "Application Settings"}
              </span>
            </div>

            <button
              className="uni-drawer-close-btn"
              onClick={() => onSelectSection(null)}
              title="Close Panel"
            >
              <ChevronRight size={17} />
            </button>
          </div>

          <div className="uni-drawer-body">
            {/* 1. CONTROLS EDITOR */}
            {activeSection === "controls" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Editor Mode</span>
                    <span style={{ fontSize: "10px", color: editMode ? "#25B879" : "#4D8DFF" }}>
                      {editMode ? "EDIT MODE" : "USE MODE"}
                    </span>
                  </div>

                  <button
                    className={editMode ? "uni-primary-btn" : "uni-secondary-btn"}
                    style={{ width: "100%", backgroundColor: editMode ? "#25B879" : undefined }}
                    onClick={onToggleEditMode}
                  >
                    {editMode ? <Check size={14} /> : <SlidersHorizontal size={14} />}
                    {editMode ? "Done Editing (Use Mode)" : "Edit HUD Layout"}
                  </button>
                </div>

                {/* History & Alignment */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>History & Grid</span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "12px" }}>
                    <button
                      className="uni-secondary-btn"
                      disabled={!canUndo}
                      onClick={onUndo}
                      title="Undo (Ctrl+Z)"
                      style={{ opacity: canUndo ? 1 : 0.4 }}
                    >
                      <Undo2 size={13} /> Undo {undoCount > 0 ? `(${undoCount})` : ""}
                    </button>
                    <button
                      className="uni-secondary-btn"
                      disabled={!canRedo}
                      onClick={onRedo}
                      title="Redo (Ctrl+Y)"
                      style={{ opacity: canRedo ? 1 : 0.4 }}
                    >
                      <Redo2 size={13} /> Redo {redoCount > 0 ? `(${redoCount})` : ""}
                    </button>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12px" }}>
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
                      <span style={{ color: "#9BA6B5" }}>Show Alignment Grid</span>
                      <input
                        type="checkbox"
                        checked={showGrid}
                        onChange={(e) => onToggleGrid(e.target.checked)}
                        style={{ accentColor: "#4D8DFF" }}
                      />
                    </label>

                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
                      <span style={{ color: "#9BA6B5" }}>Snap to Grid</span>
                      <input
                        type="checkbox"
                        checked={snapToGrid}
                        onChange={(e) => onToggleSnap(e.target.checked)}
                        style={{ accentColor: "#4D8DFF" }}
                      />
                    </label>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ color: "#9BA6B5" }}>Snap Step</span>
                      <div style={{ display: "flex", gap: "4px" }}>
                        {[2, 5, 10].map((step) => (
                          <button
                            key={step}
                            className="uni-secondary-btn"
                            style={{
                              padding: "2px 8px",
                              fontSize: "11px",
                              backgroundColor: gridStep === step ? "#4D8DFF" : undefined,
                              color: gridStep === step ? "#ffffff" : undefined,
                            }}
                            onClick={() => onChangeGridStep(step)}
                          >
                            {step}%
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ marginTop: "6px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#9BA6B5", marginBottom: "4px" }}>
                        <span>HUD Opacity</span>
                        <span>{overlayOpacity}%</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="100"
                        value={overlayOpacity}
                        onChange={(e) => onChangeOpacity(Number(e.target.value))}
                        style={{ width: "100%", accentColor: "#4D8DFF" }}
                      />
                    </div>

                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", marginTop: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Show Controls Overlay</span>
                      <input
                        type="checkbox"
                        checked={overlaysVisible}
                        onChange={(e) => onToggleOverlaysVisible(e.target.checked)}
                        style={{ accentColor: "#4D8DFF" }}
                      />
                    </label>

                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
                      <span style={{ color: "#9BA6B5" }}>Show Key Labels</span>
                      <input
                        type="checkbox"
                        checked={showLabels}
                        onChange={(e) => onToggleShowLabels(e.target.checked)}
                        style={{ accentColor: "#4D8DFF" }}
                      />
                    </label>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Layout Orientation</span>
                      <div style={{ display: "flex", gap: "4px" }}>
                        <button
                          className="uni-secondary-btn"
                          style={{
                            padding: "2px 8px",
                            fontSize: "11px",
                            backgroundColor: orientation === "Portrait" ? "#4D8DFF" : undefined,
                            color: orientation === "Portrait" ? "#ffffff" : undefined,
                          }}
                          onClick={() => onToggleOrientation("Portrait")}
                        >
                          Portrait
                        </button>
                        <button
                          className="uni-secondary-btn"
                          style={{
                            padding: "2px 8px",
                            fontSize: "11px",
                            backgroundColor: orientation === "Landscape" ? "#4D8DFF" : undefined,
                            color: orientation === "Landscape" ? "#ffffff" : undefined,
                          }}
                          onClick={() => onToggleOrientation("Landscape")}
                        >
                          Landscape
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Add General Interaction Tools */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Interaction Tools Palette</span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                    {GENERAL_INTERACTION_TOOLS.map((tool) => (
                      <button
                        key={tool.kind}
                        className="uni-secondary-btn"
                        style={{ padding: "8px", justifyContent: "flex-start", fontSize: "11px", textAlign: "left" }}
                        onClick={() => onAddTool(tool)}
                      >
                        <Plus size={12} color="#4D8DFF" />
                        <span>{tool.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected Mapping Inspector */}
                {selectedMapping && (
                  <div className="uni-panel-card">
                    <div className="uni-panel-card-title">
                      <span>Selected Control #{selectedMapping.id}</span>
                      <div style={{ display: "flex", gap: "4px" }}>
                        <button
                          className="uni-secondary-btn"
                          style={{ padding: "3px 6px" }}
                          onClick={() => onDuplicateMapping(selectedMapping.id)}
                          title="Duplicate"
                        >
                          <Copy size={12} />
                        </button>
                        <button
                          className="uni-secondary-btn"
                          style={{ padding: "3px 6px", color: "#EF5350" }}
                          onClick={() => onDeleteMapping(selectedMapping.id)}
                          title="Delete"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "11px" }}>
                      <div>
                        <span style={{ color: "#9BA6B5", display: "block", marginBottom: "3px" }}>Action Label</span>
                        <input
                          className="uni-input-field"
                          value={selectedMapping.action}
                          onChange={(e) => onUpdateMapping(selectedMapping.id, { action: e.target.value })}
                        />
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div>
                          <span style={{ color: "#9BA6B5", display: "block", marginBottom: "3px" }}>Key Shortcut</span>
                          <input
                            className="uni-input-field"
                            value={selectedMapping.key}
                            onChange={(e) => onUpdateMapping(selectedMapping.id, { key: e.target.value.toUpperCase() })}
                          />
                        </div>
                        <div>
                          <span style={{ color: "#9BA6B5", display: "block", marginBottom: "3px" }}>Size (px)</span>
                          <input
                            className="uni-input-field"
                            type="number"
                            min="30"
                            max="150"
                            value={selectedMapping.size}
                            onChange={(e) => onUpdateMapping(selectedMapping.id, { size: Number(e.target.value) })}
                          />
                        </div>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <div>
                          <span style={{ color: "#9BA6B5", display: "block", marginBottom: "3px" }}>Position X (%)</span>
                          <input
                            className="uni-input-field"
                            type="number"
                            min="0"
                            max="100"
                            value={Math.round(selectedMapping.x)}
                            onChange={(e) => onUpdateMapping(selectedMapping.id, { x: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <span style={{ color: "#9BA6B5", display: "block", marginBottom: "3px" }}>Position Y (%)</span>
                          <input
                            className="uni-input-field"
                            type="number"
                            min="0"
                            max="100"
                            value={Math.round(selectedMapping.y)}
                            onChange={(e) => onUpdateMapping(selectedMapping.id, { y: Number(e.target.value) })}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* 2. KEYBOARD SHORTCUTS */}
            {activeSection === "keyboard" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Shortcut Directory</span>
                  </div>

                  <div style={{ position: "relative", marginBottom: "12px" }}>
                    <Search size={14} color="#9BA6B5" style={{ position: "absolute", left: 10, top: 10 }} />
                    <input
                      className="uni-input-field"
                      style={{ paddingLeft: 30 }}
                      placeholder="Search shortcuts or actions..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "320px", overflowY: "auto" }}>
                    {mappings
                      .filter(
                        (m) =>
                          m.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          m.action.toLowerCase().includes(searchQuery.toLowerCase())
                      )
                      .map((m) => (
                        <div
                          key={m.id}
                          className="uni-info-row"
                          style={{
                            padding: "6px 8px",
                            backgroundColor: selectedId === m.id ? "rgba(77, 141, 255, 0.15)" : undefined,
                            borderRadius: "6px",
                            cursor: "pointer",
                          }}
                          onClick={() => onSelectMapping(m.id)}
                        >
                          <div style={{ display: "flex", flexDirection: "column" }}>
                            <strong style={{ fontSize: "12px", color: "#F3F5F8" }}>{m.action}</strong>
                            <small style={{ color: "#9BA6B5", fontSize: "10px" }}>{m.kind.toUpperCase()}</small>
                          </div>

                          <button
                            className="uni-secondary-btn"
                            style={{
                              padding: "2px 8px",
                              fontSize: "11px",
                              fontFamily: "monospace",
                              backgroundColor: capturingKeyId === m.id ? "#4D8DFF" : undefined,
                              color: capturingKeyId === m.id ? "#ffffff" : undefined,
                            }}
                            onClick={() => setCapturingKeyId(capturingKeyId === m.id ? null : m.id)}
                            title="Click then press any key to rebind"
                          >
                            {capturingKeyId === m.id ? "PRESS KEY..." : m.key}
                          </button>
                        </div>
                      ))}
                  </div>
                </div>

                {/* System Navigation Quick Triggers */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Android Navigation Shortcuts</span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
                    <button
                      className="uni-secondary-btn"
                      style={{ padding: "8px 4px", fontSize: "11px" }}
                      onClick={() => invoke("send_input_key", { key_code: 4 }).catch(() => {})}
                    >
                      Back (Esc)
                    </button>
                    <button
                      className="uni-secondary-btn"
                      style={{ padding: "8px 4px", fontSize: "11px" }}
                      onClick={() => invoke("send_input_key", { key_code: 3 }).catch(() => {})}
                    >
                      Home (H)
                    </button>
                    <button
                      className="uni-secondary-btn"
                      style={{ padding: "8px 4px", fontSize: "11px" }}
                      onClick={() => invoke("send_input_key", { key_code: 187 }).catch(() => {})}
                    >
                      Recents (Tab)
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* 3. CLIPBOARD SYNCHRONIZATION */}
            {activeSection === "clipboard" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Send to Android Device</span>
                    {clipboardStatus && <span style={{ color: "#25B879", fontSize: "10px" }}>{clipboardStatus}</span>}
                  </div>

                  <textarea
                    className="uni-textarea-field"
                    rows={3}
                    placeholder="Type or paste text to send to connected Android device..."
                    value={clipboardInput}
                    onChange={(e) => setClipboardInput(e.target.value)}
                  />

                  <button
                    className="uni-primary-btn"
                    style={{ width: "100%", marginTop: "8px" }}
                    onClick={handleSendClipboard}
                  >
                    <ClipboardCopy size={13} />
                    Push to Device Clipboard
                  </button>
                </div>

                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Read Android Clipboard</span>
                  </div>

                  <button
                    className="uni-secondary-btn"
                    style={{ width: "100%", marginBottom: "8px" }}
                    onClick={handleReadClipboard}
                  >
                    <RefreshCw size={13} />
                    Fetch Active Android Clipboard
                  </button>

                  {clipboardText ? (
                    <div
                      style={{
                        padding: "8px 10px",
                        backgroundColor: "#111318",
                        border: "1px solid #303949",
                        borderRadius: "6px",
                        fontSize: "11px",
                        fontFamily: "monospace",
                        color: "#F3F5F8",
                        maxHeight: "120px",
                        overflowY: "auto",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-all",
                      }}
                    >
                      {clipboardText}
                    </div>
                  ) : (
                    <div style={{ fontSize: "11px", color: "#9BA6B5", textAlign: "center", padding: "10px" }}>
                      Click above to pull device clipboard content via ADB.
                    </div>
                  )}
                </div>
              </>
            )}

            {/* 4. VOLUME CONTROLS */}
            {activeSection === "volume" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Device Audio Control</span>
                    {volumeFeedback && <span style={{ color: "#4D8DFF", fontSize: "10px" }}>{volumeFeedback}</span>}
                  </div>

                  <div className="uni-volume-btn-grid">
                    <button
                      className="uni-secondary-btn"
                      onClick={() => handleVolume("down")}
                      title="Volume Down"
                    >
                      <Volume2 size={14} /> Vol -
                    </button>
                    <button
                      className="uni-secondary-btn"
                      onClick={() => handleVolume("mute")}
                      title="Mute / Unmute"
                    >
                      <VolumeX size={14} /> Mute
                    </button>
                    <button
                      className="uni-secondary-btn"
                      onClick={() => handleVolume("up")}
                      title="Volume Up"
                    >
                      <Volume2 size={14} /> Vol +
                    </button>
                  </div>
                </div>

                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Physical Audio Passthrough</span>
                  </div>
                  <p style={{ fontSize: "11px", color: "#9BA6B5", margin: 0, lineHeight: 1.4 }}>
                    Audio keyevents are dispatched directly through ADB hardware input keys (`KEYCODE_VOLUME_UP = 24`, `KEYCODE_VOLUME_DOWN = 25`, `KEYCODE_VOLUME_MUTE = 164`).
                  </p>
                </div>
              </>
            )}

            {/* 5. SCREENSHOT CAPTURE */}
            {activeSection === "screenshot" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Capture Mirror Screen</span>
                  </div>

                  <button
                    className="uni-primary-btn"
                    style={{ width: "100%", marginBottom: "12px" }}
                    onClick={handleTakeScreenshot}
                    disabled={capturingScreenshot}
                  >
                    <Camera size={14} />
                    {capturingScreenshot ? "Capturing from Device..." : "Take High-Res Screenshot"}
                  </button>

                  {screenshotData ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div
                        style={{
                          border: "1px solid #303949",
                          borderRadius: "6px",
                          overflow: "hidden",
                          maxHeight: "220px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: "#000000",
                        }}
                      >
                        <img
                          src={screenshotData}
                          alt="Device Screenshot"
                          style={{ maxWidth: "100%", maxHeight: "220px", objectFit: "contain" }}
                        />
                      </div>

                      <a
                        href={screenshotData}
                        download={`uni-mobile-${selectedDevice?.serial || "device"}-${Date.now()}.png`}
                        className="uni-secondary-btn"
                        style={{ textDecoration: "none", width: "100%" }}
                      >
                        <Download size={13} /> Save PNG to Disk
                      </a>
                    </div>
                  ) : (
                    <div style={{ fontSize: "11px", color: "#9BA6B5", textAlign: "center", padding: "16px" }}>
                      No screenshot taken yet. Click the button above to capture physical device display buffer.
                    </div>
                  )}
                </div>
              </>
            )}

            {/* 6. DEVICE INFORMATION */}
            {activeSection === "deviceInfo" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Hardware & System</span>
                    {loadingDevice && <RefreshCw size={12} className="spin" color="#4D8DFF" />}
                  </div>

                  <div className="uni-info-grid">
                    <div className="uni-info-row">
                      <span className="uni-info-label">Device Model</span>
                      <span className="uni-info-val">{extInfo?.model || selectedDevice?.model || "Android Device"}</span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Manufacturer / Brand</span>
                      <span className="uni-info-val">{extInfo ? `${extInfo.manufacturer} (${extInfo.brand})` : "Android"}</span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Android OS Version</span>
                      <span className="uni-info-val" style={{ color: "#4D8DFF" }}>
                        Android {extInfo?.android_version || "14.0"} (API {extInfo?.sdk_level || 34})
                      </span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">USB Serial</span>
                      <span className="uni-info-val mono">{selectedDevice?.serial || "Disconnected"}</span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">ADB Authorization</span>
                      <span className="uni-info-val" style={{ color: selectedDevice?.authorized ? "#25B879" : "#EF5350" }}>
                        {selectedDevice?.authorized ? "Authorized (USB)" : "Unauthorized"}
                      </span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Physical Display</span>
                      <span className="uni-info-val mono">
                        {streamDims.width} × {streamDims.height} px
                      </span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Current Orientation</span>
                      <span className="uni-info-val" style={{ textTransform: "capitalize" }}>
                        {orientation}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Battery Status */}
                {extInfo?.battery && (
                  <div className="uni-panel-card">
                    <div className="uni-panel-card-title">
                      <span>Battery Status</span>
                      <div style={{ display: "flex", alignItems: "center", gap: "4px", color: "#25B879" }}>
                        {extInfo.battery.status === "Charging" ? <BatteryCharging size={14} /> : <Battery size={14} />}
                        <span style={{ fontWeight: 700 }}>{extInfo.battery.level}%</span>
                      </div>
                    </div>

                    <div className="uni-info-grid">
                      <div className="uni-info-row">
                        <span className="uni-info-label">Charging State</span>
                        <span className="uni-info-val">{extInfo.battery.status}</span>
                      </div>
                      <div className="uni-info-row">
                        <span className="uni-info-label">Power Source</span>
                        <span className="uni-info-val">{extInfo.battery.plugged}</span>
                      </div>
                      <div className="uni-info-row">
                        <span className="uni-info-label">Battery Health</span>
                        <span className="uni-info-val" style={{ color: "#25B879" }}>{extInfo.battery.health}</span>
                      </div>
                      <div className="uni-info-row">
                        <span className="uni-info-label">Temperature</span>
                        <span className="uni-info-val mono">{extInfo.battery.temperature_c.toFixed(1)} °C</span>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* 7. SETTINGS */}
            {activeSection === "settings" && (
              <>
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Display Scaling</span>
                  </div>

                  <select
                    className="uni-input-field"
                    value={scaleMode}
                    onChange={(e) => onChangeScaleMode(e.target.value as ScaleMode)}
                  >
                    <option value="fit">Fit (Preserve physical aspect ratio)</option>
                    <option value="fill">Fill (Maximize screen area, crop borders)</option>
                    <option value="stretch">Stretch (Fill entire container non-uniformly)</option>
                  </select>
                </div>

                {/* Free Look & Relative Navigation Settings */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Free Look / Relative Navigation</span>
                    <span
                      style={{
                        fontSize: "10px",
                        padding: "2px 6px",
                        borderRadius: "10px",
                        backgroundColor: (freeLookDiag?.isActive || freeLookDiag?.isLocked)
                          ? "rgba(37, 184, 121, 0.2)"
                          : isFullscreen
                          ? "rgba(233, 162, 59, 0.15)"
                          : "rgba(155, 166, 181, 0.1)",
                        color: (freeLookDiag?.isActive || freeLookDiag?.isLocked)
                          ? "#25B879"
                          : isFullscreen
                          ? "#E9A23B"
                          : "#9BA6B5",
                        fontWeight: 600,
                      }}
                    >
                      {(freeLookDiag?.isActive || freeLookDiag?.isLocked)
                        ? "ACTIVE (LOCKED)"
                        : isFullscreen
                        ? "OFF (Press F1)"
                        : "FULLSCREEN ONLY"}
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                    <span style={{ fontSize: "12px", color: "#F3F5F8" }}>Enable Free Look</span>
                    <input
                      type="checkbox"
                      checked={freeLookSettings?.enabled ?? true}
                      onChange={(e) => onUpdateFreeLookSettings?.({ enabled: e.target.checked })}
                      style={{ cursor: "pointer", accentColor: "#4D8DFF" }}
                    />
                  </div>

                  <div style={{ marginBottom: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Activation Shortcut Key</span>
                      <span style={{ color: "#4D8DFF", fontWeight: 600 }}>
                        [{(freeLookSettings?.activationKey || "F1").toUpperCase()}]
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={6}
                      className="uni-input-field"
                      style={{ textAlign: "center", textTransform: "uppercase", fontWeight: 700, letterSpacing: "1px" }}
                      value={(freeLookSettings?.activationKey || "F1").toUpperCase()}
                      onKeyDown={(e) => {
                        if (e.key !== "Tab" && e.key !== "Shift") {
                          e.preventDefault();
                          onUpdateFreeLookSettings?.({ activationKey: e.key.toUpperCase() });
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value.trim().toUpperCase();
                        if (val) onUpdateFreeLookSettings?.({ activationKey: val });
                      }}
                      title="Shortcut key to toggle Free Look in Fullscreen (Default: F1)"
                    />
                  </div>

                  <div style={{ marginBottom: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Horizontal Sensitivity (X)</span>
                      <span style={{ color: "#4D8DFF" }}>{(freeLookSettings?.sensitivityX ?? 1.0).toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.1}
                      value={freeLookSettings?.sensitivityX ?? 1.0}
                      onChange={(e) => onUpdateFreeLookSettings?.({ sensitivityX: parseFloat(e.target.value) })}
                      style={{ width: "100%", accentColor: "#4D8DFF" }}
                    />
                  </div>

                  <div style={{ marginBottom: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Vertical Sensitivity (Y)</span>
                      <span style={{ color: "#4D8DFF" }}>{(freeLookSettings?.sensitivityY ?? 1.0).toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.1}
                      value={freeLookSettings?.sensitivityY ?? 1.0}
                      onChange={(e) => onUpdateFreeLookSettings?.({ sensitivityY: parseFloat(e.target.value) })}
                      style={{ width: "100%", accentColor: "#4D8DFF" }}
                    />
                  </div>

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                    <span style={{ fontSize: "12px", color: "#F3F5F8" }}>Invert Vertical (Y)</span>
                    <input
                      type="checkbox"
                      checked={freeLookSettings?.invertY ?? false}
                      onChange={(e) => onUpdateFreeLookSettings?.({ invertY: e.target.checked })}
                      style={{ cursor: "pointer", accentColor: "#4D8DFF" }}
                    />
                  </div>

                  <div style={{ marginBottom: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Responsiveness</span>
                      <span style={{ color: "#4D8DFF" }}>{freeLookSettings?.responsiveness ?? 5} / 10</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={1}
                      value={freeLookSettings?.responsiveness ?? 5}
                      onChange={(e) => onUpdateFreeLookSettings?.({ responsiveness: parseInt(e.target.value, 10) })}
                      style={{ width: "100%", accentColor: "#4D8DFF" }}
                    />
                  </div>

                  <div style={{ marginBottom: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "4px" }}>
                      <span style={{ color: "#9BA6B5" }}>Motion Smoothing (EMA)</span>
                      <span style={{ color: "#4D8DFF" }}>
                        {((freeLookSettings?.smoothing ?? 0.2) === 0 ? "Off (Raw)" : `${Math.round((freeLookSettings?.smoothing ?? 0.2) * 100)}%`)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.0}
                      max={0.8}
                      step={0.05}
                      value={freeLookSettings?.smoothing ?? 0.2}
                      onChange={(e) => onUpdateFreeLookSettings?.({ smoothing: parseFloat(e.target.value) })}
                      style={{ width: "100%", accentColor: "#4D8DFF" }}
                      title="Exponential Moving Average filter for micro-jitter suppression"
                    />
                  </div>

                  {/* Real-time Smoothness & Telemetry Metrics */}
                  <div
                    style={{
                      backgroundColor: "rgba(17, 19, 24, 0.7)",
                      border: "1px solid #303949",
                      borderRadius: "6px",
                      padding: "8px",
                      marginBottom: "10px",
                      fontSize: "10px",
                    }}
                  >
                    <div style={{ fontWeight: 600, color: "#4D8DFF", marginBottom: "6px", display: "flex", justifyContent: "space-between" }}>
                      <span>Live Engine Telemetry</span>
                      <span style={{ color: freeLookDiag?.isLocked ? "#25B879" : "#9BA6B5" }}>
                        {freeLookDiag?.isLocked ? "CAPTURING" : "STANDBY"}
                      </span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", color: "#9BA6B5" }}>
                      <div>Mouse Hz: <span style={{ color: "#F3F5F8", fontWeight: 600 }}>{freeLookDiag?.mouseEventFrequencyHz ?? 0} Hz</span></div>
                      <div>Delta Proc: <span style={{ color: "#F3F5F8", fontWeight: 600 }}>{(freeLookDiag?.deltaProcessingTimeMs ?? 0).toFixed(2)} ms</span></div>
                      <div>Queue Depth: <span style={{ color: "#F3F5F8", fontWeight: 600 }}>{freeLookDiag?.queueDepth ?? 0}</span></div>
                      <div>Coalesced: <span style={{ color: "#F3F5F8", fontWeight: 600 }}>{freeLookDiag?.droppedOrCoalescedCount ?? 0}</span></div>
                      <div style={{ gridColumn: "span 2" }}>
                        Dispatch Latency:{" "}
                        <span style={{ color: (freeLookDiag?.adbDispatchLatencyMs ?? 0) < 50 ? "#25B879" : "#E9A23B", fontWeight: 600 }}>
                          {freeLookDiag?.adbDispatchLatencyMs !== null && freeLookDiag?.adbDispatchLatencyMs !== undefined ? `${freeLookDiag.adbDispatchLatencyMs} ms` : "—"}
                        </span>
                      </div>
                      <div style={{ gridColumn: "span 2" }}>
                        Transport: <span style={{ color: "#4D8DFF", fontWeight: 600 }}>{freeLookDiag?.activeTransport || "AdbShellStream"}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    className="uni-secondary-btn"
                    style={{ width: "100%", justifyContent: "center", fontSize: "11px" }}
                    onClick={onResetFreeLookSettings}
                  >
                    Reset Free Look Defaults
                  </button>
                </div>

                {/* APK File Installer */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Install APK via ADB</span>
                  </div>

                  <input
                    className="uni-input-field"
                    placeholder="Enter full path to .apk file..."
                    value={apkPath}
                    onChange={(e) => setApkPath(e.target.value)}
                    style={{ marginBottom: "8px" }}
                  />

                  <button
                    className="uni-primary-btn"
                    style={{ width: "100%" }}
                    onClick={handleInstallApk}
                    disabled={installingApk || !apkPath.trim()}
                  >
                    <FileUp size={13} />
                    {installingApk ? "Installing APK onto Device..." : "Install APK onto Phone"}
                  </button>

                  {apkStatus && (
                    <div style={{ marginTop: "6px", fontSize: "11px", color: apkStatus.startsWith("Error") ? "#EF5350" : "#25B879" }}>
                      {apkStatus}
                    </div>
                  )}
                </div>

                {/* Profiles & Backups */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Layout Profiles</span>
                  </div>

                  <select
                    className="uni-input-field"
                    value={selectedProfileId}
                    onChange={(e) => onSelectProfile(e.target.value)}
                    style={{ marginBottom: "8px" }}
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.orientation || "Portrait"})
                      </option>
                    ))}
                  </select>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", marginBottom: "8px" }}>
                    <button className="uni-secondary-btn" onClick={onSaveProfile}>
                      <Save size={12} /> Save
                    </button>
                    <button className="uni-secondary-btn" onClick={onDuplicateProfile}>
                      <Copy size={12} /> Duplicate
                    </button>
                    <button className="uni-secondary-btn" onClick={onExportProfile}>
                      <Download size={12} /> Export JSON
                    </button>
                    <label className="uni-secondary-btn" style={{ cursor: "pointer" }}>
                      <Upload size={12} /> Import JSON
                      <input type="file" accept=".json" onChange={onImportProfile} style={{ display: "none" }} />
                    </label>
                  </div>

                  <button
                    className="uni-secondary-btn"
                    style={{ width: "100%", justifyContent: "center" }}
                    onClick={onResetProfile}
                  >
                    <RotateCcw size={12} /> Reset to Default Layout
                  </button>
                </div>

                {/* Stream & Click Telemetry */}
                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Hardware Telemetry ({activeProfile.name})</span>
                  </div>

                  <div className="uni-info-grid">
                    <div className="uni-info-row">
                      <span className="uni-info-label">Capture / Decode</span>
                      <span className="uni-info-val mono">60 FPS / {measuredFps || 60} FPS</span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Render / Display</span>
                      <span className="uni-info-val mono" style={{ color: "#25B879" }}>
                        {renderFps || detectedHz} FPS ({detectedHz} Hz)
                      </span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Tap Latency</span>
                      <span className="uni-info-val mono" style={{ color: "#4D8DFF" }}>
                        {diagnostics.latencyMs !== null ? `${diagnostics.latencyMs} ms` : "—"}
                      </span>
                    </div>
                    <div className="uni-info-row">
                      <span className="uni-info-label">Tap Status</span>
                      <span className="uni-info-val">{diagnostics.state}</span>
                    </div>
                  </div>
                </div>

                <div className="uni-panel-card">
                  <div className="uni-panel-card-title">
                    <span>Interaction Engine</span>
                  </div>

                  <button
                    className="uni-secondary-btn"
                    style={{ width: "100%", justifyContent: "center", color: "#E9A23B" }}
                    onClick={onResetSettings}
                  >
                    <RotateCcw size={12} /> Reset All Settings to Factory
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
