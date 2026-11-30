import React, { useState, useEffect, useRef } from "react";
import {
  RotateCcw,
  Save,
  Plus,
  Trash2,
  Move,
  MousePointer,
  Compass,
  Repeat,
  Clock,
  Key,
  Copy,
  Edit3,
  Check,
  Undo2,
  Redo2,
  Download,
  Upload,
  Search,
} from "lucide-react";
import { type VideoRect, type ScaleMode } from "../utils/coordinates";
import { type ClickDiagnostics } from "../utils/clickEngine";
import { type KeyMapping, type ControlProfile, type MappingKind, type AndroidDevice } from "../App";

// ==========================================
// 1. HUD INTERACTION TOOLS PALETTE
// ==========================================

export interface HudTool {
  kind: MappingKind;
  label: string;
  description: string;
  defaultKey: string;
  defaultAction: string;
  defaultSize: number;
  category: "tap" | "nav" | "scroll" | "gesture";
}

export const GENERAL_INTERACTION_TOOLS: HudTool[] = [
  {
    kind: "tap",
    label: "Tap Spot",
    description: "Single-finger screen tap at target location",
    defaultKey: "E",
    defaultAction: "Single Tap",
    defaultSize: 52,
    category: "tap",
  },
  {
    kind: "customKey",
    label: "Custom Key",
    description: "Configurable keyboard shortcut for screen tap",
    defaultKey: "SPACE",
    defaultAction: "Action Tap",
    defaultSize: 58,
    category: "tap",
  },
  {
    kind: "dpad",
    label: "Menu D-Pad",
    description: "4-way directional menu and list navigation",
    defaultKey: "WASD",
    defaultAction: "Menu Navigation",
    defaultSize: 110,
    category: "nav",
  },
  {
    kind: "scroll",
    label: "Scroll Up / Down",
    description: "Vertical scroll interaction step",
    defaultKey: "W",
    defaultAction: "Scroll Step",
    defaultSize: 52,
    category: "scroll",
  },
  {
    kind: "longPress",
    label: "Long Press",
    description: "Hold screen tap for 600ms",
    defaultKey: "H",
    defaultAction: "Hold Action",
    defaultSize: 54,
    category: "tap",
  },
  {
    kind: "repeat",
    label: "Burst Tap",
    description: "Rapid burst tap sequence",
    defaultKey: "R",
    defaultAction: "Burst Tap",
    defaultSize: 50,
    category: "tap",
  },
  {
    kind: "swipe",
    label: "Swipe Gesture",
    description: "Directional swipe gesture",
    defaultKey: "G",
    defaultAction: "Swipe Action",
    defaultSize: 64,
    category: "gesture",
  },
];

// ==========================================
// 2. HUD OVERLAY VIEW COMPONENT
// ==========================================

export interface HudOverlayViewProps {
  videoRect: VideoRect;
  mappings: KeyMapping[];
  selectedId: number | null;
  editMode: boolean;
  overlaysVisible: boolean;
  showLabels: boolean;
  overlayOpacity: number;
  showGrid: boolean;
  snapToGrid: boolean;
  gridStep: number;
  pressedKeys: string[];
  onSelectMapping: (id: number | null) => void;
  onUpdateMapping: (id: number, changes: Partial<KeyMapping>) => void;
  onCommitChange: () => void;
}

export function HudOverlayView({
  videoRect,
  mappings,
  selectedId,
  editMode,
  overlaysVisible,
  showLabels,
  overlayOpacity,
  showGrid,
  snapToGrid,
  gridStep,
  pressedKeys,
  onSelectMapping,
  onUpdateMapping,
  onCommitChange,
}: HudOverlayViewProps) {
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [resizingId, setResizingId] = useState<number | null>(null);

  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const resizeStartRef = useRef<{
    clientX: number;
    clientY: number;
    origSize: number;
  } | null>(null);

  const applySnap = (val: number): number => {
    if (!snapToGrid) return Math.max(2, Math.min(98, Math.round(val)));
    const step = gridStep > 0 ? gridStep : 5;
    const snapped = Math.round(val / step) * step;
    return Math.max(2, Math.min(98, snapped));
  };

  const handlePointerDownItem = (
    e: React.PointerEvent<HTMLButtonElement>,
    id: number
  ) => {
    if (!editMode) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    const m = mappings.find((item) => item.id === id);
    if (!m) return;

    setDraggingId(id);
    onSelectMapping(id);

    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      origX: m.x,
      origY: m.y,
    };
  };

  const handlePointerMoveItem = (
    e: React.PointerEvent<HTMLButtonElement>,
    id: number
  ) => {
    if (draggingId !== id || !dragStartRef.current || videoRect.width <= 0 || videoRect.height <= 0) return;

    const deltaXPixels = e.clientX - dragStartRef.current.clientX;
    const deltaYPixels = e.clientY - dragStartRef.current.clientY;

    const deltaXPercent = (deltaXPixels / videoRect.width) * 100;
    const deltaYPercent = (deltaYPixels / videoRect.height) * 100;

    const newX = applySnap(dragStartRef.current.origX + deltaXPercent);
    const newY = applySnap(dragStartRef.current.origY + deltaYPercent);

    onUpdateMapping(id, { x: newX, y: newY });
  };

  const handlePointerUpItem = (
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (draggingId !== null) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch (_) {}
      setDraggingId(null);
      dragStartRef.current = null;
      onCommitChange();
    }
  };

  const handleResizeStart = (
    e: React.PointerEvent<HTMLSpanElement>,
    id: number,
    currentSize: number
  ) => {
    if (!editMode) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    setResizingId(id);
    onSelectMapping(id);

    resizeStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      origSize: currentSize,
    };
  };

  const handleResizeMove = (
    e: React.PointerEvent<HTMLSpanElement>,
    id: number
  ) => {
    if (resizingId !== id || !resizeStartRef.current) return;

    const deltaX = e.clientX - resizeStartRef.current.clientX;
    const deltaY = e.clientY - resizeStartRef.current.clientY;
    const delta = Math.max(deltaX, deltaY);

    let newSize = Math.round(resizeStartRef.current.origSize + delta);
    if (snapToGrid) {
      newSize = Math.round(newSize / 4) * 4;
    }
    newSize = Math.max(28, Math.min(180, newSize));

    onUpdateMapping(id, { size: newSize });
  };

  const handleResizeUp = (
    e: React.PointerEvent<HTMLSpanElement>
  ) => {
    if (resizingId !== null) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch (_) {}
      setResizingId(null);
      resizeStartRef.current = null;
      onCommitChange();
    }
  };

  // If video dimensions are not ready or overlays are hidden, render null
  if (!overlaysVisible && !editMode) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: videoRect.width > 0 ? videoRect.left : 0,
        top: videoRect.height > 0 ? videoRect.top : 0,
        width: videoRect.width > 0 ? videoRect.width : "100%",
        height: videoRect.height > 0 ? videoRect.height : "100%",
        pointerEvents: editMode ? "auto" : "none",
        zIndex: 10,
        userSelect: "none",
        overflow: "hidden",
      }}
      onClick={(e) => {
        if (editMode && e.target === e.currentTarget) {
          onSelectMapping(null);
        }
      }}
    >
      {/* Alignment Grid Overlay in Edit Mode */}
      {showGrid && editMode && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            backgroundImage: `
              linear-gradient(to right, rgba(56, 189, 248, 0.15) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(56, 189, 248, 0.15) 1px, transparent 1px)
            `,
            backgroundSize: `${gridStep}% ${gridStep}%`,
            border: "1px dashed rgba(56, 189, 248, 0.3)",
          }}
        />
      )}

      {/* Render all control overlay buttons */}
      {overlaysVisible &&
        mappings.map((mapping) => {
          const isSelected = selectedId === mapping.id;
          const displayKey = mapping.mouseButton || mapping.key;
          const isPressed = pressedKeys.includes(mapping.key.toUpperCase());

          const opacityValue =
            editMode ? 0.95 : (overlayOpacity / 100) * ((mapping.opacity ?? 85) / 100);

          return (
            <button
              key={mapping.id}
              type="button"
              className={`bs-control-overlay ${editMode ? "editing" : ""} ${isSelected ? "selected" : ""} ${isPressed ? "active-pressed" : ""}`}
              style={{
                left: `${mapping.x}%`,
                top: `${mapping.y}%`,
                width: `${mapping.size}px`,
                height: `${mapping.size}px`,
                opacity: opacityValue,
                touchAction: "none",
                pointerEvents: editMode ? "auto" : "none",
                zIndex: isSelected ? 25 : 15,
                transition: editMode ? "none" : "transform 0.08s ease, background-color 0.08s ease",
              }}
              onPointerDown={(e) => handlePointerDownItem(e, mapping.id)}
              onPointerMove={(e) => handlePointerMoveItem(e, mapping.id)}
              onPointerUp={handlePointerUpItem}
              onPointerCancel={handlePointerUpItem}
              onClick={() => {
                if (editMode) onSelectMapping(mapping.id);
              }}
              title={editMode ? `${mapping.action} [${displayKey}] - Drag to position` : `${mapping.action} [${displayKey}]`}
            >
              <span className="bs-overlay-kind">{mapping.kind}</span>
              {showLabels && <strong className="bs-overlay-key">{displayKey}</strong>}

              {/* Resize Handle (when selected in Edit Mode) */}
              {isSelected && editMode && (
                <span
                  className="bs-control-resize-handle"
                  onPointerDown={(e) => handleResizeStart(e, mapping.id, mapping.size)}
                  onPointerMove={(e) => handleResizeMove(e, mapping.id)}
                  onPointerUp={handleResizeUp}
                  onPointerCancel={handleResizeUp}
                  title="Drag to resize control"
                />
              )}
            </button>
          );
        })}
    </div>
  );
}

// ==========================================
// 3. RIGHT-SIDE 5-TAB EDITOR PANEL
// ==========================================

export interface HudEditorPanelProps {
  activeTab: "controls" | "layout" | "shortcuts" | "profiles" | "advanced";
  onTabChange: (tab: "controls" | "layout" | "shortcuts" | "profiles" | "advanced") => void;
  editMode: boolean;
  onToggleEditMode: () => void;
  mappings: KeyMapping[];
  selectedMapping: KeyMapping | null;
  selectedId: number | null;
  onSelectMapping: (id: number | null) => void;
  onAddTool: (tool: HudTool) => void;
  onUpdateMapping: (id: number, changes: Partial<KeyMapping>) => void;
  onDeleteMapping: (id: number) => void;
  onDuplicateMapping: (id: number) => void;
  // Layout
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
  // History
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
  savedNotice: boolean;
  // Advanced & diagnostics
  scaleMode: ScaleMode;
  onChangeScaleMode: (mode: ScaleMode) => void;
  diagnostics: ClickDiagnostics;
  streamDims: { width: number; height: number };
  measuredFps: number;
  detectedHz: number;
  renderFps: number;
  selectedDevice: AndroidDevice | null;
  onResetSettings: () => void;
}

export function HudEditorPanel({
  activeTab,
  onTabChange,
  editMode,
  onToggleEditMode,
  mappings,
  selectedMapping,
  selectedId,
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
  savedNotice,
  scaleMode,
  onChangeScaleMode,
  diagnostics,
  streamDims,
  measuredFps,
  detectedHz,
  renderFps,
  selectedDevice,
  onResetSettings,
}: HudEditorPanelProps) {
  const [capturingKeyId, setCapturingKeyId] = useState<number | null>(null);
  const [searchFilter, setSearchFilter] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Key capture listener
  useEffect(() => {
    if (capturingKeyId === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setCapturingKeyId(null);
        return;
      }

      const specialMap: Record<string, string> = {
        " ": "SPACE",
        ArrowUp: "UP",
        ArrowDown: "DOWN",
        ArrowLeft: "LEFT",
        ArrowRight: "RIGHT",
        Control: "CTRL",
        Shift: "SHIFT",
        Alt: "ALT",
        Tab: "TAB",
        Enter: "ENTER",
        Backspace: "BKSP",
        CapsLock: "CAPS",
      };

      const boundKey =
        specialMap[e.key] ||
        (e.key.length === 1 ? e.key.toUpperCase() : e.key.toUpperCase());

      onUpdateMapping(capturingKeyId, { key: boundKey });
      setCapturingKeyId(null);
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true, once: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [capturingKeyId, onUpdateMapping]);

  const filteredMappings = mappings.filter((m) => {
    if (!searchFilter.trim()) return true;
    const term = searchFilter.toLowerCase();
    return (
      m.key.toLowerCase().includes(term) ||
      m.action.toLowerCase().includes(term) ||
      m.kind.toLowerCase().includes(term)
    );
  });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        height: "100%",
        fontFamily: "'Inter', system-ui, sans-serif",
      }}
    >
      {/* Top Header Mode Toggle & Undo/Redo */}
      <div
        className="glass-panel"
        style={{
          padding: "12px 14px",
          borderRadius: "12px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
        }}
      >
        <button
          className={editMode ? "primary-button" : "secondary-button"}
          onClick={onToggleEditMode}
          style={{
            flex: 1,
            justifyContent: "center",
            padding: "8px 12px",
            backgroundColor: editMode ? "#f43f5e" : undefined,
            color: editMode ? "#ffffff" : undefined,
            fontSize: "12px",
            fontWeight: 700,
          }}
        >
          {editMode ? (
            <>
              <Check size={14} style={{ marginRight: 6 }} /> Done Editing (Use Mode)
            </>
          ) : (
            <>
              <Edit3 size={14} style={{ marginRight: 6 }} /> Edit HUD Layout
            </>
          )}
        </button>

        {editMode && (
          <div style={{ display: "flex", gap: "4px" }}>
            <button
              className="secondary-button"
              disabled={!canUndo}
              onClick={onUndo}
              title={`Undo (Ctrl+Z) - ${undoCount} steps`}
              style={{ padding: "8px 10px", opacity: canUndo ? 1 : 0.4 }}
            >
              <Undo2 size={14} />
            </button>
            <button
              className="secondary-button"
              disabled={!canRedo}
              onClick={onRedo}
              title={`Redo (Ctrl+Y) - ${redoCount} steps`}
              style={{ padding: "8px 10px", opacity: canRedo ? 1 : 0.4 }}
            >
              <Redo2 size={14} />
            </button>
          </div>
        )}
      </div>

      {/* 5-Tab Navigation Bar */}
      <div
        style={{
          display: "flex",
          backgroundColor: "rgba(15, 23, 42, 0.8)",
          borderRadius: "10px",
          padding: "3px",
          gap: "3px",
          border: "1px solid rgba(255, 255, 255, 0.08)",
        }}
      >
        {(
          [
            { id: "controls", label: "Controls" },
            { id: "layout", label: "Layout" },
            { id: "shortcuts", label: "Shortcuts" },
            { id: "profiles", label: "Profiles" },
            { id: "advanced", label: "Advanced" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            style={{
              flex: 1,
              padding: "6px 2px",
              border: "none",
              borderRadius: "7px",
              backgroundColor: activeTab === tab.id ? "#2563eb" : "transparent",
              color: activeTab === tab.id ? "#ffffff" : "#94a3b8",
              fontSize: "11px",
              fontWeight: activeTab === tab.id ? 700 : 500,
              cursor: "pointer",
              transition: "all 0.15s ease",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: CONTROLS PALETTE */}
      {activeTab === "controls" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Interaction Tools ({GENERAL_INTERACTION_TOOLS.length})
              </strong>
              <span style={{ fontSize: "11px", color: "#38bdf8", fontWeight: 600 }}>
                {mappings.length} Placed
              </span>
            </div>
            <p style={{ margin: "0 0 12px", fontSize: "11px", color: "#94a3b8" }}>
              Click any tool below to add it to the HUD overlay. Drag controls on screen in Edit Mode.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {GENERAL_INTERACTION_TOOLS.map((tool) => (
                <div
                  key={tool.kind}
                  onClick={() => onAddTool(tool)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "9px 12px",
                    backgroundColor: "rgba(30, 41, 59, 0.6)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "8px",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "rgba(37, 99, 235, 0.25)";
                    e.currentTarget.style.borderColor = "#2563eb";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "rgba(30, 41, 59, 0.6)";
                    e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.08)";
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div style={{ color: "#38bdf8" }}>
                      {tool.kind === "dpad" ? <Compass size={18} /> :
                       tool.kind === "scroll" ? <Move size={18} /> :
                       tool.kind === "longPress" ? <Clock size={18} /> :
                       tool.kind === "repeat" ? <Repeat size={18} /> :
                       tool.kind === "customKey" ? <Key size={18} /> :
                       <MousePointer size={18} />}
                    </div>
                    <div>
                      <div style={{ fontSize: "12px", fontWeight: 600, color: "#ffffff" }}>
                        {tool.label}
                      </div>
                      <div style={{ fontSize: "10px", color: "#94a3b8" }}>
                        {tool.description}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span
                      style={{
                        fontSize: "11px",
                        fontFamily: "monospace",
                        color: "#38bdf8",
                        fontWeight: 700,
                        backgroundColor: "rgba(15, 23, 42, 0.8)",
                        padding: "2px 6px",
                        borderRadius: "4px",
                        border: "1px solid rgba(255, 255, 255, 0.1)",
                      }}
                    >
                      {tool.defaultKey}
                    </span>
                    <Plus size={14} color="#94a3b8" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: LAYOUT & ALIGNMENT */}
      {activeTab === "layout" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {/* Grid & Alignment Settings */}
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: "12px" }}>
              Grid & Alignment
            </strong>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}>
                <span style={{ fontSize: "12px", color: "#e2e8f0" }}>Show Alignment Grid</span>
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => onToggleGrid(e.target.checked)}
                  style={{ accentColor: "#2563eb" }}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}>
                <span style={{ fontSize: "12px", color: "#e2e8f0" }}>Snap Controls to Grid</span>
                <input
                  type="checkbox"
                  checked={snapToGrid}
                  onChange={(e) => onToggleSnap(e.target.checked)}
                  style={{ accentColor: "#2563eb" }}
                />
              </label>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "12px", color: "#94a3b8" }}>Grid Step Size</span>
                <select
                  value={gridStep}
                  onChange={(e) => onChangeGridStep(Number(e.target.value))}
                  style={{
                    backgroundColor: "#0f172a",
                    border: "1px solid rgba(255, 255, 255, 0.15)",
                    borderRadius: "6px",
                    color: "#ffffff",
                    fontSize: "11px",
                    padding: "3px 8px",
                  }}
                >
                  <option value={2}>Fine (2%)</option>
                  <option value={5}>Standard (5%)</option>
                  <option value={10}>Coarse (10%)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Visibility & Opacity */}
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: "12px" }}>
              Visibility & Display
            </strong>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}>
                <span style={{ fontSize: "12px", color: "#e2e8f0" }}>Show Controls Overlay</span>
                <input
                  type="checkbox"
                  checked={overlaysVisible}
                  onChange={(e) => onToggleOverlaysVisible(e.target.checked)}
                  style={{ accentColor: "#2563eb" }}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}>
                <span style={{ fontSize: "12px", color: "#e2e8f0" }}>Show Keyboard Labels</span>
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(e) => onToggleShowLabels(e.target.checked)}
                  style={{ accentColor: "#2563eb" }}
                />
              </label>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#94a3b8", marginBottom: "4px" }}>
                  <span>Overlay Opacity</span>
                  <strong style={{ color: "#38bdf8" }}>{overlayOpacity}%</strong>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={overlayOpacity}
                  onChange={(e) => onChangeOpacity(Number(e.target.value))}
                  style={{ width: "100%", accentColor: "#2563eb" }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "4px" }}>
                <span style={{ fontSize: "12px", color: "#94a3b8" }}>Target Orientation</span>
                <div style={{ display: "flex", gap: "4px" }}>
                  {(["Landscape", "Portrait"] as const).map((orient) => (
                    <button
                      key={orient}
                      onClick={() => onToggleOrientation(orient)}
                      style={{
                        padding: "3px 10px",
                        borderRadius: "6px",
                        border: "1px solid rgba(255, 255, 255, 0.1)",
                        backgroundColor: orientation === orient ? "#2563eb" : "rgba(15, 23, 42, 0.6)",
                        color: orientation === orient ? "#ffffff" : "#94a3b8",
                        fontSize: "11px",
                        cursor: "pointer",
                      }}
                    >
                      {orient}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Active Control Properties Inspector */}
          {selectedMapping ? (
            <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                <div>
                  <strong style={{ fontSize: "12px", color: "#f59e0b" }}>
                    Selected: #{selectedMapping.id}
                  </strong>
                  <span style={{ fontSize: "11px", color: "#94a3b8", marginLeft: "6px" }}>
                    ({selectedMapping.kind})
                  </span>
                </div>
                <div style={{ display: "flex", gap: "4px" }}>
                  <button
                    className="secondary-button"
                    onClick={() => onDuplicateMapping(selectedMapping.id)}
                    title="Duplicate Control"
                    style={{ padding: "4px 8px" }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    className="secondary-button"
                    onClick={() => onDeleteMapping(selectedMapping.id)}
                    title="Delete Control"
                    style={{ padding: "4px 8px", color: "#ef4444" }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "11px" }}>
                <div>
                  <label style={{ color: "#94a3b8", display: "block", marginBottom: "3px" }}>Action Description</label>
                  <input
                    type="text"
                    value={selectedMapping.action}
                    onChange={(e) => onUpdateMapping(selectedMapping.id, { action: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      borderRadius: "6px",
                      backgroundColor: "#0f172a",
                      border: "1px solid rgba(255, 255, 255, 0.15)",
                      color: "#ffffff",
                      fontSize: "11px",
                    }}
                  />
                </div>

                <div>
                  <label style={{ color: "#94a3b8", display: "block", marginBottom: "3px" }}>Assigned Key</label>
                  <button
                    onClick={() => setCapturingKeyId(selectedMapping.id)}
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      borderRadius: "6px",
                      backgroundColor: capturingKeyId === selectedMapping.id ? "#ef4444" : "#1e293b",
                      border: "1px solid #38bdf8",
                      color: "#ffffff",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: "pointer",
                      textAlign: "center",
                    }}
                  >
                    {capturingKeyId === selectedMapping.id ? "Press Any Key..." : selectedMapping.key}
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <div>
                    <label style={{ color: "#94a3b8", display: "block", marginBottom: "3px" }}>X Coordinate</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={selectedMapping.x}
                      onChange={(e) => onUpdateMapping(selectedMapping.id, { x: Number(e.target.value) })}
                      style={{
                        width: "100%",
                        padding: "4px 8px",
                        borderRadius: "6px",
                        backgroundColor: "#0f172a",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        color: "#38bdf8",
                        fontSize: "11px",
                        fontFamily: "monospace",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ color: "#94a3b8", display: "block", marginBottom: "3px" }}>Y Coordinate</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={selectedMapping.y}
                      onChange={(e) => onUpdateMapping(selectedMapping.id, { y: Number(e.target.value) })}
                      style={{
                        width: "100%",
                        padding: "4px 8px",
                        borderRadius: "6px",
                        backgroundColor: "#0f172a",
                        border: "1px solid rgba(255, 255, 255, 0.15)",
                        color: "#38bdf8",
                        fontSize: "11px",
                        fontFamily: "monospace",
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#94a3b8", marginBottom: "3px" }}>
                    <span>Size</span>
                    <strong style={{ color: "#ffffff" }}>{selectedMapping.size}px</strong>
                  </div>
                  <input
                    type="range"
                    min={28}
                    max={180}
                    value={selectedMapping.size}
                    onChange={(e) => onUpdateMapping(selectedMapping.id, { size: Number(e.target.value) })}
                    style={{ width: "100%", accentColor: "#f59e0b" }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div
              className="glass-panel"
              style={{ padding: "16px", borderRadius: "12px", textAlign: "center", color: "#94a3b8" }}
            >
              <span style={{ fontSize: "11px" }}>Select any placed control overlay on the screen to view and edit its properties.</span>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: KEYBOARD SHORTCUTS */}
      {activeTab === "shortcuts" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Configured Shortcuts ({mappings.length})
              </strong>
            </div>

            <div style={{ position: "relative", marginBottom: "10px" }}>
              <input
                type="text"
                placeholder="Search shortcuts..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                style={{
                  width: "100%",
                  padding: "6px 8px 6px 28px",
                  borderRadius: "6px",
                  backgroundColor: "#0f172a",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  color: "#ffffff",
                  fontSize: "11px",
                }}
              />
              <Search
                size={13}
                style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "380px", overflowY: "auto" }}>
              {filteredMappings.map((m) => {
                const isSel = selectedId === m.id;
                return (
                  <div
                    key={m.id}
                    onClick={() => onSelectMapping(m.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "7px 10px",
                      backgroundColor: isSel ? "rgba(37, 99, 235, 0.25)" : "rgba(30, 41, 59, 0.5)",
                      border: isSel ? "1px solid #2563eb" : "1px solid rgba(255, 255, 255, 0.08)",
                      borderRadius: "6px",
                      cursor: "pointer",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "#ffffff" }}>
                        {m.action}
                      </div>
                      <div style={{ fontSize: "10px", color: "#94a3b8" }}>
                        Pos: ({m.x}%, {m.y}%) · {m.kind}
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setCapturingKeyId(m.id);
                      }}
                      style={{
                        padding: "3px 8px",
                        borderRadius: "4px",
                        backgroundColor: capturingKeyId === m.id ? "#ef4444" : "rgba(15, 23, 42, 0.8)",
                        border: "1px solid #38bdf8",
                        color: "#38bdf8",
                        fontSize: "11px",
                        fontWeight: 700,
                        fontFamily: "monospace",
                        cursor: "pointer",
                      }}
                    >
                      {capturingKeyId === m.id ? "Press Key..." : m.key}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: PROFILES MANAGEMENT */}
      {activeTab === "profiles" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: "12px" }}>
              Active Profile Scheme
            </strong>

            <select
              value={selectedProfileId}
              onChange={(e) => onSelectProfile(e.target.value)}
              style={{
                width: "100%",
                padding: "8px 10px",
                borderRadius: "6px",
                backgroundColor: "#0f172a",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                color: "#ffffff",
                fontSize: "12px",
                marginBottom: "12px",
              }}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.isDefault ? "★ (Default)" : ""} [{p.orientation || "Landscape"}]
                </option>
              ))}
            </select>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              <button
                className="primary-button"
                onClick={onSaveProfile}
                style={{ justifyContent: "center", fontSize: "11px", padding: "7px" }}
              >
                <Save size={13} style={{ marginRight: 4 }} />
                {savedNotice ? "Saved!" : "Save Profile"}
              </button>
              <button
                className="secondary-button"
                onClick={onDuplicateProfile}
                style={{ justifyContent: "center", fontSize: "11px", padding: "7px" }}
              >
                <Copy size={13} style={{ marginRight: 4 }} />
                Duplicate
              </button>
              <button
                className="secondary-button"
                onClick={onExportProfile}
                style={{ justifyContent: "center", fontSize: "11px", padding: "7px" }}
              >
                <Download size={13} style={{ marginRight: 4 }} />
                Export JSON
              </button>
              <button
                className="secondary-button"
                onClick={() => fileInputRef.current?.click()}
                style={{ justifyContent: "center", fontSize: "11px", padding: "7px" }}
              >
                <Upload size={13} style={{ marginRight: 4 }} />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                style={{ display: "none" }}
                onChange={onImportProfile}
              />
            </div>

            <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}>
              <button
                className="secondary-button"
                onClick={onResetProfile}
                style={{ width: "100%", justifyContent: "center", fontSize: "11px", color: "#f87171" }}
              >
                <RotateCcw size={13} style={{ marginRight: 4 }} />
                Reset Layout to Defaults
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: ADVANCED & ENGINE STATUS */}
      {activeTab === "advanced" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {/* Display Scaling */}
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: "8px" }}>
              Display Scaling Mode
            </strong>
            <select
              value={scaleMode}
              onChange={(e) => onChangeScaleMode(e.target.value as ScaleMode)}
              style={{
                width: "100%",
                padding: "8px 10px",
                borderRadius: "6px",
                backgroundColor: "#0f172a",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                color: "#ffffff",
                fontSize: "12px",
                marginBottom: "6px",
              }}
            >
              <option value="fit">Fit (Preserve aspect ratio, complete screen)</option>
              <option value="fill">Fill (Maximize screen area, crop edges)</option>
              <option value="stretch">Stretch (Fill entire container)</option>
            </select>
          </div>

          {/* Engine Telemetry */}
          <div className="glass-panel" style={{ padding: "14px", borderRadius: "12px" }}>
            <strong style={{ fontSize: "12px", color: "#f8fafc", textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: "10px" }}>
              Hardware Stream Telemetry
            </strong>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "11px" }}>
              <div className="device-status-line">
                <span style={{ color: "#94a3b8" }}>Device</span>
                <strong style={{ color: selectedDevice ? "#22c55e" : "#ef4444" }}>
                  {selectedDevice ? `${selectedDevice.model || selectedDevice.serial}` : "Disconnected"}
                </strong>
              </div>
              <div className="device-status-line">
                <span style={{ color: "#94a3b8" }}>Stream Resolution</span>
                <strong style={{ color: "#38bdf8" }}>
                  {streamDims.width} × {streamDims.height} px
                </strong>
              </div>
              <div className="device-status-line">
                <span style={{ color: "#94a3b8" }}>Capture / Decode</span>
                <strong style={{ color: "#a855f7" }}>
                  60 FPS / {measuredFps || 60} FPS
                </strong>
              </div>
              <div className="device-status-line">
                <span style={{ color: "#94a3b8" }}>Render / Display</span>
                <strong style={{ color: "#22c55e" }}>
                  {renderFps || detectedHz} FPS ({detectedHz} Hz)
                </strong>
              </div>
              <div className="device-status-line">
                <span style={{ color: "#94a3b8" }}>Tap Latency</span>
                <strong style={{ color: "#38bdf8" }}>
                  {diagnostics.latencyMs !== null ? `${diagnostics.latencyMs} ms` : "—"}
                </strong>
              </div>
            </div>

            {/* Click Telemetry Counters */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", marginTop: "12px" }}>
              <div style={{ backgroundColor: "rgba(15, 23, 42, 0.6)", padding: "6px", borderRadius: "6px", textAlign: "center" }}>
                <div style={{ fontSize: "9px", color: "#94a3b8" }}>ACCEPTED</div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: "#38bdf8" }}>{diagnostics.totalClicksAccepted}</div>
              </div>
              <div style={{ backgroundColor: "rgba(15, 23, 42, 0.6)", padding: "6px", borderRadius: "6px", textAlign: "center" }}>
                <div style={{ fontSize: "9px", color: "#94a3b8" }}>REJECTED</div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: "#f59e0b" }}>{diagnostics.totalClicksRejected}</div>
              </div>
            </div>
          </div>

          <button
            className="secondary-button"
            onClick={onResetSettings}
            style={{ width: "100%", justifyContent: "center", fontSize: "11px" }}
          >
            <RotateCcw size={13} style={{ marginRight: 4 }} />
            Reset Interaction Settings
          </button>
        </div>
      )}
    </div>
  );
}
