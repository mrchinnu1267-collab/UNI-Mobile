import {
  useState,
  useEffect,
  useRef,
  useCallback,
  createContext,
  useContext,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  LayoutDashboard,
  Smartphone,
  Monitor,
  Gamepad2,
  Layers,
  Settings,
  ChevronRight,
  RefreshCw,
  Plus,
  Play,
  Power,
  Save,
  CircleHelp,
  Trash2,
  Check,
  Activity,
  Maximize2,
  Minimize2,
  ShieldCheck,
  ChevronLeft,
  X,
  SlidersHorizontal,
  Home,
  Minus,
  Square,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LiveMirrorCanvas, type TouchCoordinateEvent } from "./LiveMirrorCanvas";
import { ScreenViewerWindow } from "./ScreenViewerWindow";
import { GamingViewerWindow } from "./GamingViewerWindow";
import {
  ClickEngine,
  type ClickDiagnostics,
  type InteractionSettings,
} from "./utils/clickEngine";
import { calculateVideoRect, isPointInsideVideo, type VideoRect } from "./utils/coordinates";
import { MouseTouchController, type NormalizedTouchPoint } from "./utils/mouseTouchController";
import { JoystickController, type JoystickGeometry } from "./utils/joystickController";
import {
  HudOverlayView,
  HudEditorPanel,
  type HudTool,
} from "./components/HudInteractionEditor";
import {
  EmulatorToolbar,
  type ToolbarSection,
} from "./components/EmulatorToolbar";
import {
  RelativeNavigationEngine,
  type RelativeNavDiagnostics,
  type RelativeNavSettings,
} from "./utils/relativeNavigation";
import "./App.css";

// ==========================================
// IN-APP SAFE DIALOG SYSTEM (TASK 6)
// ==========================================

export type DialogState =
  | { kind: "alert"; message: string }
  | { kind: "confirm"; message: string; resolve: (ok: boolean) => void }
  | { kind: "prompt"; message: string; defaultValue: string; resolve: (value: string | null) => void }
  | null;

export interface DialogContextType {
  showAlert: (message: string) => void;
  showConfirm: (message: string) => Promise<boolean>;
  showPrompt: (message: string, defaultValue?: string) => Promise<string | null>;
}

export const DialogContext = createContext<DialogContextType>({
  showAlert: () => {},
  showConfirm: async () => false,
  showPrompt: async () => null,
});

export function useDialog() {
  return useContext(DialogContext);
}

// ==========================================
// TYPES & DEFINITIONS
// ==========================================

export type Section =
  | "Dashboard"
  | "My Device"
  | "Mirroring"
  | "Gaming"
  | "Profiles"
  | "Settings";

export type Connection = "USB" | "Wi-Fi";
export type InputMode = "keyboardMouse" | "gamepad";

export type AndroidDevice = {
  serial: string;
  state: string;
  authorized: boolean;
  model: string | null;
  product: string | null;
  device: string | null;
  transport_id: string | null;
};

export type AdbForwardEntry = {
  serial: string;
  local: string;
  remote: string;
};

export type AdbForwardResult = {
  success: boolean;
  message: string;
};

export type CompanionCapabilities = {
  screenCapture: boolean;
  inputInjection: boolean;
};

export type CompanionHandshakeAck = {
  type: string;
  protocolVersion: number;
  companionVersion: string;
  capabilities: CompanionCapabilities;
  videoPort?: number;
};

export type MappingKind =
  | "joystick"
  | "dpad"
  | "tap"
  | "longPress"
  | "repeat"
  | "swipe"
  | "scroll"
  | "customKey";

export type SettingValue = string | number | boolean;

export type KeyMapping = {
  id: number;
  kind: MappingKind;
  key: string;
  mouseButton?: "LEFT CLICK" | "RIGHT CLICK" | "MIDDLE CLICK";
  action: string;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  size: number;
  opacity: number;
  settings: Record<string, SettingValue>;
  gamepadButton: string;
};

export type ControlProfile = {
  id: string;
  name: string;
  game: string;
  preset: string;
  mappings: KeyMapping[];
  overlayOpacity?: number;
  overlaysVisible?: boolean;
  appPackage?: string; // Linked Android package name for auto game detection
  isDefault?: boolean;
  orientation?: "Portrait" | "Landscape";
  updatedAt: string;
};

const PROFILE_STORAGE_KEY = "uni-mobile-profiles-v2";
const GLOBAL_GAME_SETTINGS_KEY = "uni-mobile-global-game-settings-v1";
const SELECTED_PROFILE_STORAGE_KEY = "uni-mobile-selected-profile-v1";

export type GlobalGameSettings = {
  gameControlsEnabled: boolean;
  overlaysVisible: boolean;
  showControlLabels: boolean;
  overlayOpacity: number;
  inputMode: InputMode;
  mouseSensitivityX: number;
  mouseSensitivityY: number;
  autoGameDetection: boolean;
};

function loadGlobalGameSettings(): GlobalGameSettings {
  const defaults: GlobalGameSettings = {
    gameControlsEnabled: true,
    overlaysVisible: true,
    showControlLabels: true,
    overlayOpacity: 45,
    inputMode: "keyboardMouse",
    mouseSensitivityX: 1,
    mouseSensitivityY: 1,
    autoGameDetection: true,
  };
  try {
    const raw = window.localStorage.getItem(GLOBAL_GAME_SETTINGS_KEY);
    if (!raw) return defaults;
    const value = JSON.parse(raw) as Partial<GlobalGameSettings>;
    return {
      gameControlsEnabled: typeof value.gameControlsEnabled === "boolean" ? value.gameControlsEnabled : defaults.gameControlsEnabled,
      overlaysVisible: typeof value.overlaysVisible === "boolean" ? value.overlaysVisible : defaults.overlaysVisible,
      showControlLabels: typeof value.showControlLabels === "boolean" ? value.showControlLabels : defaults.showControlLabels,
      overlayOpacity: Number.isFinite(value.overlayOpacity) ? Number(value.overlayOpacity) : defaults.overlayOpacity,
      inputMode: value.inputMode === "gamepad" ? "gamepad" : "keyboardMouse",
      mouseSensitivityX: Number.isFinite(value.mouseSensitivityX) ? Number(value.mouseSensitivityX) : defaults.mouseSensitivityX,
      mouseSensitivityY: Number.isFinite(value.mouseSensitivityY) ? Number(value.mouseSensitivityY) : defaults.mouseSensitivityY,
      autoGameDetection: typeof value.autoGameDetection === "boolean" ? value.autoGameDetection : defaults.autoGameDetection,
    };
  } catch {
    return defaults;
  }
}

export const CONTROL_TOOLS: {
  kind: MappingKind;
  label: string;
  description: string;
  key: string;
  action: string;
}[] = [
  { kind: "joystick", label: "Joystick", description: "Analog WASD movement", key: "WASD", action: "Movement joystick" },
  { kind: "dpad", label: "D-pad", description: "Four-way directional movement", key: "ARROWS", action: "Directional pad" },
  { kind: "tap", label: "Tap spot", description: "Single screen tap", key: "E", action: "Tap action" },
  { kind: "longPress", label: "Long press", description: "Hold screen tap (600ms+)", key: "H", action: "Long press action" },
  { kind: "repeat", label: "Repeated tap", description: "Fast burst tap", key: "F", action: "Repeated burst tap" },
  { kind: "swipe", label: "Swipe", description: "Directional swipe gesture", key: "G", action: "Swipe gesture" },
];

function defaultControlSize(kind: MappingKind): number {
  switch (kind) {
    case "joystick": return 112;
    case "dpad": return 96;
    case "swipe": return 66;
    default: return 58;
  }
}

function defaultSettings(kind: MappingKind): Record<string, SettingValue> {
  switch (kind) {
    case "joystick":
    case "dpad":
      return {
        upKey: "W", downKey: "S", leftKey: "A", rightKey: "D",
        radius: 72, speed: 150, deadZone: 15,
      };
    case "longPress":
      return { duration: 600 };
    case "repeat":
      return { count: 3, interval: 120 };
    case "swipe":
      return {
        direction: "Up", radius: 50, speed: 150,
      };
    default:
      return {};
  }
}

function isMappingKind(kind: unknown): kind is MappingKind {
  return [
    "joystick", "dpad", "tap", "longPress", "repeat", "swipe", "scroll", "customKey"
  ].includes(String(kind));
}

function makeMapping(
  id: number,
  key: string,
  action: string,
  x: number,
  y: number,
  kind: MappingKind
): KeyMapping {
  return {
    id,
    key,
    gamepadButton: "A",
    action,
    x,
    y,
    kind,
    size: defaultControlSize(kind),
    opacity: 85,
    settings: defaultSettings(kind),
  };
}

function normalizeMapping(raw: unknown, index: number): KeyMapping | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const rawKind = item.kind;

  const migratedKind: MappingKind | null =
    rawKind === "movement" ? "joystick" :
    rawKind === "touch" ? "tap" :
    rawKind === "freelook" || rawKind === "freeLook" || rawKind === "zoom" || rawKind === "mobaDpad" || rawKind === "mobaSkill" ? "tap" :
    isMappingKind(rawKind) ? rawKind : null;

  if (!migratedKind) return null;

  const rawSettings = item.settings && typeof item.settings === "object"
    ? (item.settings as Record<string, SettingValue>)
    : {};
  const settings = {
    ...defaultSettings(migratedKind),
    ...rawSettings,
  };

  return {
    id: typeof item.id === "number" && Number.isFinite(item.id) ? item.id : index + 1,
    key: typeof item.key === "string" ? item.key : "E",
    mouseButton: typeof item.mouseButton === "string" ? (item.mouseButton as any) : undefined,
    gamepadButton: typeof item.gamepadButton === "string" ? item.gamepadButton : "A",
    action: typeof item.action === "string" ? item.action : "Tap action",
    x: typeof item.x === "number" && Number.isFinite(item.x) ? item.x : 50,
    y: typeof item.y === "number" && Number.isFinite(item.y) ? item.y : 50,
    kind: migratedKind,
    size: typeof item.size === "number" && Number.isFinite(item.size) ? item.size : defaultControlSize(migratedKind),
    opacity: typeof item.opacity === "number" && Number.isFinite(item.opacity) ? item.opacity : 85,
    settings,
  };
}

function createFreeFireProfile(): ControlProfile {
  return {
    id: "freefire-action-hud",
    name: "Free Fire / Widescreen Action HUD",
    game: "Free Fire",
    preset: "Action HUD",
    appPackage: "com.dts.freefireth",
    isDefault: true,
    orientation: "Landscape",
    overlayOpacity: 55,
    overlaysVisible: true,
    updatedAt: new Date().toISOString(),
    mappings: [
      makeMapping(1, "M", "Minimap / Navigation", 9, 16, "tap"),
      makeMapping(2, "T", "Team Chat / Voice", 10, 33, "tap"),
      makeMapping(3, "4", "Quick Heal / Item", 9, 47, "tap"),
      makeMapping(4, "TAB", "Inventory / Bag", 10, 60, "tap"),
      makeMapping(5, "WASD", "Menu Navigation D-Pad", 16, 74, "dpad"),
      makeMapping(6, "SHIFT", "Sprint / Quick Move", 25, 49, "tap"),
      makeMapping(7, "P", "Quick Settings", 50, 11, "tap"),
      makeMapping(8, "3", "Utility / Skill Spot", 54, 68, "tap"),
      makeMapping(9, "Z", "Prone / Action Spot", 63, 20, "tap"),
      makeMapping(10, "1", "Slot 1 Item", 76, 22, "tap"),
      makeMapping(11, "2", "Slot 2 Item", 76, 35, "tap"),
      makeMapping(12, "R", "Secondary Action / Burst", 88, 18, "repeat"),
      makeMapping(13, "SPACE", "Primary Action / Tap", 74, 74, "customKey"),
      makeMapping(14, "C", "Crouch / Down Action", 93, 57, "tap"),
      makeMapping(15, "F", "Jump / Up Action", 92, 81, "tap"),
      makeMapping(16, "ESC", "Settings Menu", 94, 11, "tap"),
    ],
  };
}

function createDefaultProfile(): ControlProfile {
  return {
    id: "default-profile",
    name: "System Navigator (Portrait)",
    game: "Android System",
    preset: "Standard",
    appPackage: "",
    isDefault: false,
    orientation: "Portrait",
    mappings: [
      makeMapping(1, "WASD", "Directional Navigation", 20, 75, "dpad"),
      makeMapping(2, "ENTER", "Primary Tap", 80, 80, "tap"),
      makeMapping(3, "BACKSPACE", "Android Back", 20, 92, "tap"),
      makeMapping(4, "H", "Android Home", 50, 92, "tap"),
      makeMapping(5, "APP_SWITCH", "Recent Apps", 80, 92, "tap"),
      makeMapping(6, "W", "Scroll Up", 50, 25, "swipe"),
      makeMapping(7, "S", "Scroll Down", 50, 55, "swipe"),
    ],
    overlayOpacity: 45,
    overlaysVisible: true,
    updatedAt: new Date().toISOString(),
  };
}

function createSampleProfiles(): ControlProfile[] {
  return [
    createFreeFireProfile(),
    createDefaultProfile(),
    {
      id: "calculator-profile",
      name: "Calculator Controls",
      game: "Google Calculator",
      preset: "Utility",
      appPackage: "com.google.android.calculator",
      isDefault: false,
      orientation: "Portrait",
      mappings: [
        makeMapping(1, "7", "Digit 7", 13, 58, "tap"),
        makeMapping(2, "8", "Digit 8", 38, 58, "tap"),
        makeMapping(3, "+", "Plus operation", 87, 79, "tap"),
        makeMapping(4, "5", "Digit 5", 38, 68, "tap"),
        makeMapping(5, "=", "Equals result", 87, 90, "tap"),
      ],
      overlayOpacity: 50,
      overlaysVisible: true,
      updatedAt: new Date().toISOString(),
    },
    {
      id: "settings-profile",
      name: "Settings Navigator",
      game: "Android Settings",
      preset: "Navigation",
      appPackage: "com.android.settings",
      isDefault: false,
      orientation: "Portrait",
      mappings: [
        makeMapping(1, "W", "Scroll Up", 50, 25, "swipe"),
        makeMapping(2, "S", "Scroll Down", 50, 75, "swipe"),
      ],
      overlayOpacity: 40,
      overlaysVisible: true,
      updatedAt: new Date().toISOString(),
    },
  ];
}

function loadProfiles(): ControlProfile[] {
  const fallback = createSampleProfiles();
  try {
    const stored =
      window.localStorage.getItem(PROFILE_STORAGE_KEY) ??
      window.localStorage.getItem("uni-mobile-profiles-v1");
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return fallback;

    const validProfiles: ControlProfile[] = [];
    parsed.forEach((raw) => {
      if (!raw || typeof raw !== "object") return;
      const item = raw as Partial<ControlProfile>;
      if (
        typeof item.id !== "string" ||
        typeof item.name !== "string" ||
        !Array.isArray(item.mappings)
      ) return;

      const mappings = item.mappings
        .map((mapping, mappingIndex) => normalizeMapping(mapping, mappingIndex))
        .filter((mapping): mapping is KeyMapping => mapping !== null);

      validProfiles.push({
        id: item.id,
        name: item.name,
        game: typeof item.game === "string" ? item.game : "Other Android app",
        preset: typeof item.preset === "string" ? item.preset : "Custom",
        mappings,
        overlayOpacity: Number.isFinite(item.overlayOpacity) ? Number(item.overlayOpacity) : 45,
        overlaysVisible: typeof item.overlaysVisible === "boolean" ? item.overlaysVisible : true,
        appPackage: typeof item.appPackage === "string" ? item.appPackage : "",
        isDefault: typeof item.isDefault === "boolean" ? item.isDefault : item.id === "freefire-action-hud",
        orientation: item.orientation === "Landscape" ? "Landscape" : "Portrait",
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
      });
    });

    if (!validProfiles.length) return fallback;

    // Ensure built-in Free Fire layout is present
    for (const sample of fallback) {
      if (!validProfiles.some((p) => p.id === sample.id)) {
        validProfiles.push(sample);
      }
    }

    return validProfiles;
  } catch {
    return fallback;
  }
}

export const navigation = [
  { label: "Dashboard" as Section, icon: LayoutDashboard },
  { label: "My Device" as Section, icon: Smartphone },
  { label: "Mirroring" as Section, icon: Monitor },
  { label: "Gaming" as Section, icon: Gamepad2 },
  { label: "Profiles" as Section, icon: Layers },
  { label: "Settings" as Section, icon: Settings },
];

// ==========================================
// SHARED COMPONENTS
// ==========================================

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p className="page-subtitle">{description}</p>
      </div>
      {action}
    </div>
  );
}

function Panel({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <section className="glass-panel content-panel">
      <div className="panel-header">
        <div>
          {eyebrow && <div className="panel-eyebrow">{eyebrow}</div>}
          <h2>{title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}

function PhonePreview() {
  return (
    <div className="phone-screen" aria-label="Simulated phone screen">
      <div className="phone-notch" />
      <div className="phone-content">
        <span className="phone-tag">UNI MOBILE</span>
        <div className="phone-placeholder-app">
          <Smartphone size={32} />
          <span>Screen Ready</span>
          <small>Start mirroring or gaming studio</small>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// ONBOARDING & SETUP WIZARD
// ==========================================

function OnboardingModal({
  isOpen,
  onClose,
  selectedDevice,
  onNavigate,
}: {
  isOpen: boolean;
  onClose: () => void;
  selectedDevice: AndroidDevice | null;
  onNavigate: (section: Section) => void;
}) {
  const [step, setStep] = useState(1);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  if (!isOpen) return null;

  const handleFinish = () => {
    if (dontShowAgain) {
      try {
        window.localStorage.setItem("uni_mobile_onboarded", "true");
      } catch {}
    }
    onClose();
  };

  return (
    <div className="onboarding-overlay">
      <div className="onboarding-card">
        <div className="onboarding-header">
          <div className="onboarding-brand">
            <div className="onboarding-logo-badge">
              <Gamepad2 size={20} />
            </div>
            <div className="onboarding-title-group">
              <h2>Welcome to UNI Mobile</h2>
              <p>v0.1.0 Release · Emulator-Grade Gaming &amp; Screen Mirroring</p>
            </div>
          </div>
          <div className="onboarding-progress-pills">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className={`onboarding-pill ${step === i ? "active" : step > i ? "completed" : ""}`}
              />
            ))}
          </div>
        </div>

        <div className="onboarding-body">
          {step === 1 && (
            <div>
              <div className="onboarding-step-hero">
                <h3>High-Performance Android Control Platform</h3>
                <p>
                  UNI Mobile mirrors your physical Android device directly to your Windows PC with low-latency hardware H.264 video encoding and maps keyboard &amp; mouse inputs into native Android gestures.
                </p>
              </div>
              <div className="onboarding-guide-list">
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">1</span>
                  <div className="onboarding-item-content">
                    <strong>Zero Second Emulator Overhead</strong>
                    <p>All mobile games run natively on your physical phone hardware while displayed at smooth 30–40 FPS on your PC.</p>
                  </div>
                </div>
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">2</span>
                  <div className="onboarding-item-content">
                    <strong>Official Android Integration</strong>
                    <p>Uses official Android AccessibilityService and MediaProjection without root access, bots, or anti-cheat modifications.</p>
                  </div>
                </div>
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">3</span>
                  <div className="onboarding-item-content">
                    <strong>USB &amp; Wi-Fi Freedom</strong>
                    <p>Play tethered over a high-speed USB cable or untethered across your local 5GHz Wi-Fi network.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="onboarding-step-hero">
                <h3>Step 1: Connect Your Android Phone</h3>
                <p>Follow these quick steps to pair your phone using USB debugging.</p>
              </div>
              <div className="onboarding-guide-list">
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">A</span>
                  <div className="onboarding-item-content">
                    <strong>Enable Developer Options</strong>
                    <p>Go to phone Settings &gt; About Phone &gt; tap "Build Number" 7 times.</p>
                  </div>
                </div>
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">B</span>
                  <div className="onboarding-item-content">
                    <strong>Enable USB Debugging</strong>
                    <p>Open phone Settings &gt; System &gt; Developer Options &gt; toggle ON "USB Debugging".</p>
                  </div>
                </div>
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">C</span>
                  <div className="onboarding-item-content">
                    <strong>Authorize Your PC</strong>
                    <p>Connect USB cable. On your phone screen, check "Always allow from this computer" and tap Allow.</p>
                  </div>
                </div>
              </div>
              <div className={`onboarding-device-badge ${selectedDevice ? "" : "waiting"}`}>
                <Smartphone size={16} />
                {selectedDevice
                  ? `✓ Connected: ${selectedDevice.model || selectedDevice.device || "Android Device"} (${selectedDevice.serial})`
                  : "Waiting for phone connection... Plug in your USB cable."}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <div className="onboarding-step-hero">
                <h3>Step 2: Android Companion &amp; Permissions</h3>
                <p>UNI Mobile requires two official Android permissions to stream and control your games.</p>
              </div>
              <div className="onboarding-guide-list">
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">1</span>
                  <div className="onboarding-item-content">
                    <strong>Screen Sharing Permission (MediaProjection)</strong>
                    <p>In the companion app on your phone, tap "Start Screen Share". When the system dialog appears, choose "Entire screen" &gt; "Start now".</p>
                  </div>
                </div>
                <div className="onboarding-guide-item">
                  <span className="onboarding-item-num">2</span>
                  <div className="onboarding-item-content">
                    <strong>Input Injection (Accessibility Service)</strong>
                    <p>Go to phone Settings &gt; Accessibility &gt; Downloaded apps &gt; "UNI Mobile Input Service", and toggle it ON.</p>
                  </div>
                </div>
              </div>
              <p style={{ fontSize: "11px", color: "#64748b", marginTop: "14px", fontStyle: "italic" }}>
                Tip: The companion APK is pre-bundled in the desktop installer and can be installed in one click from the My Device tab.
              </p>
            </div>
          )}

          {step === 4 && (
            <div>
              <div className="onboarding-step-hero">
                <h3>Step 3: Ready to Stream and Play!</h3>
                <p>Your UNI Mobile workstation is fully configured. Choose where you want to start:</p>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginTop: "16px" }}>
                <div
                  className="quick-action-card"
                  onClick={() => {
                    handleFinish();
                    onNavigate("Mirroring");
                  }}
                  style={{ cursor: "pointer", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0", background: "#f8fafc" }}
                >
                  <Monitor size={24} color="#1677ff" style={{ marginBottom: "8px" }} />
                  <strong style={{ display: "block", fontSize: "13px", color: "#0f172a" }}>Live Screen Mirroring</strong>
                  <p style={{ margin: "4px 0 0", fontSize: "11px", color: "#64748b" }}>Watch your phone screen in real-time at 720p 30-40 FPS.</p>
                </div>
                <div
                  className="quick-action-card"
                  onClick={() => {
                    handleFinish();
                    onNavigate("Gaming");
                  }}
                  style={{ cursor: "pointer", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0", background: "#f8fafc" }}
                >
                  <Gamepad2 size={24} color="#ff1744" style={{ marginBottom: "8px" }} />
                  <strong style={{ display: "block", fontSize: "13px", color: "#0f172a" }}>Gaming Studio</strong>
                  <p style={{ margin: "4px 0 0", fontSize: "11px", color: "#64748b" }}>Custom keymaps, WASD analog joystick, mouse aiming, and auto-detect.</p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="onboarding-footer">
          <label className="onboarding-footer-left">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
            />
            <span>Don't show this setup wizard on launch</span>
          </label>
          <div className="onboarding-footer-actions">
            {step > 1 && (
              <button className="secondary-button" onClick={() => setStep((s) => s - 1)}>
                Back
              </button>
            )}
            <button className="secondary-button" onClick={handleFinish}>
              {step === 4 ? "Close" : "Skip Setup"}
            </button>
            {step < 4 && (
              <button className="primary-button" onClick={() => setStep((s) => s + 1)}>
                Next Step
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 1. DASHBOARD
// ==========================================

function DashboardPage({
  onNavigate,
  onOpenOnboarding,
  selectedDevice,
  forwardActive,
  handshakeData,
  activeProfileName,
  detectedApp,
}: {
  onNavigate: (section: Section) => void;
  onOpenOnboarding: () => void;
  selectedDevice: AndroidDevice | null;
  forwardActive: boolean;
  handshakeData: CompanionHandshakeAck | null;
  activeProfileName: string;
  detectedApp: string;
}) {
  return (
    <>

      <PageHeading
        eyebrow="EMULATOR GAMING PLATFORM"
        title="Dashboard"
        description="Monitor device transport, live screen mirroring, and active gaming profile."
        action={
          <span className="status-pill">
            <span className={`status-dot ${selectedDevice ? "ready" : "offline"}`} />
            {selectedDevice ? `${selectedDevice.model || "Device"} Connected` : "No Device"}
          </span>
        }
      />

      <div className="overview-row">
        <div className="overview-card glass-panel">
          <div className="overview-icon green"><Smartphone size={19} /></div>
          <div className="overview-info">
            <span>CONNECTED DEVICE</span>
            <strong>{selectedDevice ? (selectedDevice.model || selectedDevice.device || selectedDevice.serial) : "None"}</strong>
            <small>{selectedDevice ? `Authorized · ID: ••••${selectedDevice.serial.slice(-4)}` : "Waiting for connection"}</small>
          </div>
        </div>

        <div className="overview-card glass-panel">
          <div className="overview-icon blue"><Activity size={19} /></div>
          <div className="overview-info">
            <span>COMPANION BRIDGE</span>
            <strong>{handshakeData ? "Handshake Verified" : forwardActive ? "Port Forwarded" : selectedDevice ? "Device Ready" : "Inactive"}</strong>
            <small>{handshakeData ? `Protocol v${handshakeData.protocolVersion} · Companion v${handshakeData.companionVersion}` : forwardActive ? "tcp:28100 bridge active" : "Waiting for companion"}</small>
          </div>
        </div>

        <div className="overview-card glass-panel">
          <div className="overview-icon amber"><Gamepad2 size={19} /></div>
          <div className="overview-info">
            <span>GAMING PROFILE</span>
            <strong>{activeProfileName}</strong>
            <small>{detectedApp ? `Auto: ${detectedApp.split('.').pop()}` : "Manual selection"}</small>
          </div>
        </div>
      </div>

      <div className="workspace-grid">
        <Panel title="Device preview" eyebrow="LIVE WORKSPACE">
          <div className="dashboard-preview">
            <PhonePreview />
            <div className="preview-caption">
              <span className={`status-dot ${selectedDevice ? "ready" : "offline"}`} />
              {selectedDevice ? `SIGNAL READY: ${selectedDevice.model || "ANDROID"}` : "NO DEVICE SIGNAL"}
            </div>
          </div>
          <div className="preview-footer">
            <div><span className="muted-text">Transport</span><strong>{selectedDevice ? "ADB Bridge" : "—"}</strong></div>
            <div><span className="muted-text">Companion</span><strong>{handshakeData ? `v${handshakeData.companionVersion}` : "Not Handshaked"}</strong></div>
            <div><span className="muted-text">Forwarding</span><strong>{forwardActive ? "tcp:28100" : "Inactive"}</strong></div>
          </div>
        </Panel>

        <Panel title="Quick access" eyebrow="GET STARTED">
          <div className="quick-links">
            <button onClick={onOpenOnboarding}>
              <CircleHelp size={19} />
              <span><strong>Setup Wizard & Guide</strong><small>Step-by-step onboarding walkthrough</small></span>
              <ChevronRight size={16} />
            </button>
            <button onClick={() => onNavigate("My Device")}>
              <Smartphone size={19} />
              <span><strong>Connect a device</strong><small>USB, ADB bridge & companion setup</small></span>
              <ChevronRight size={16} />
            </button>
            <button onClick={() => onNavigate("Mirroring")}>
              <Monitor size={19} />
              <span><strong>Open mirroring</strong><small>View your phone screen with WebCodecs</small></span>
              <ChevronRight size={16} />
            </button>
            <button onClick={() => onNavigate("Gaming")}>
              <Gamepad2 size={19} />
              <span><strong>Gaming Studio</strong><small>WASD, mouse, auto game detection & keymaps</small></span>
              <ChevronRight size={16} />
            </button>
            <button onClick={() => onNavigate("Profiles")}>
              <Layers size={19} />
              <span><strong>Manage profiles</strong><small>Linked Android games & custom layouts</small></span>
              <ChevronRight size={16} />
            </button>
          </div>
        </Panel>
      </div>
    </>
  );
}

// ==========================================
// 2. MY DEVICE
// ==========================================

function DevicePage({
  connection,
  setConnection,
  selectedDevice,
  onSelectDevice,
  onDisconnectDevice,
  forwardActive,
  forwardPort,
  onToggleForward,
  forwardLoading,
  forwardMessage,
  handshakeData,
  onInstallCompanion,
  onLaunchCompanion,
  onTestHandshake,
  companionLoading,
  companionMessage,
}: {
  connection: Connection;
  setConnection: (c: Connection) => void;
  selectedDevice: AndroidDevice | null;
  onSelectDevice: (d: AndroidDevice) => void;
  onDisconnectDevice: () => void;
  forwardActive: boolean;
  forwardPort: number;
  onToggleForward: (enable: boolean) => void;
  forwardLoading: boolean;
  forwardMessage: string | null;
  handshakeData: CompanionHandshakeAck | null;
  onInstallCompanion: () => void;
  onLaunchCompanion: () => void;
  onTestHandshake: () => void;
  companionLoading: boolean;
  companionMessage: string | null;
}) {
  const [devices, setDevices] = useState<AndroidDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [wirelessIp, setWirelessIp] = useState("192.168.0.111:5555");
  const [wirelessConnecting, setWirelessConnecting] = useState(false);
  const [wirelessMessage, setWirelessMessage] = useState<string | null>(null);
  const [installedApps, setInstalledApps] = useState<Array<{ packageName: string }>>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [storageFolder, setStorageFolder] = useState("DCIM");
  const [sharedFiles, setSharedFiles] = useState<Array<{ path: string; fileName: string; folder: string }>>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [phoneDataMessage, setPhoneDataMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const connectWireless = async () => {
    if (!wirelessIp.trim()) return;
    setWirelessConnecting(true);
    setWirelessMessage(null);
    try {
      const msg = await invoke<string>("connect_wireless_device", { address: wirelessIp.trim() });
      if (!mountedRef.current) return;
      setWirelessMessage(`✓ ${msg}`);
      await scanDevices();
    } catch (err) {
      if (!mountedRef.current) return;
      setWirelessMessage(`Connection error: ${String(err)}`);
    } finally {
      if (mountedRef.current) {
        setWirelessConnecting(false);
      }
    }
  };

  const refreshInstalledApps = async () => {
    if (!selectedDevice) return;
    setAppsLoading(true);
    setAppsError(null);
    try {
      const result = await invoke<Array<{ packageName: string }>>("list_installed_apps", {
        serial: selectedDevice.serial,
      });
      setInstalledApps(result);
    } catch (error) {
      setAppsError(String(error));
    } finally {
      setAppsLoading(false);
    }
  };

  const launchInstalledApp = async (packageName: string) => {
    if (!selectedDevice) return;
    setPhoneDataMessage(null);
    try {
      const message = await invoke<string>("launch_android_app", {
        packageName,
        serial: selectedDevice.serial,
      });
      setPhoneDataMessage(message);
    } catch (error) {
      setPhoneDataMessage(`Could not launch app: ${String(error)}`);
    }
  };

  const refreshSharedFiles = async () => {
    if (!selectedDevice) return;
    setFilesLoading(true);
    setFilesError(null);
    try {
      const result = await invoke<Array<{ path: string; fileName: string; folder: string }>>(
        "list_shared_storage_files",
        { folder: storageFolder, serial: selectedDevice.serial },
      );
      setSharedFiles(result);
    } catch (error) {
      setFilesError(String(error));
    } finally {
      setFilesLoading(false);
    }
  };

  const downloadSharedFile = async (remotePath: string) => {
    if (!selectedDevice) return;
    setDownloadingPath(remotePath);
    setFilesError(null);
    try {
      const savedPath = await invoke<string>("download_shared_storage_file", {
        remotePath,
        serial: selectedDevice.serial,
      });
      setPhoneDataMessage(`Saved to ${savedPath}`);
    } catch (error) {
      setFilesError(String(error));
    } finally {
      setDownloadingPath(null);
    }
  };

  const scanDevices = async () => {
    if (!mountedRef.current) return;
    setScanning(true);
    setScanError(null);
    try {
      const raw = await invoke<any>("scan_android_devices");
      if (!mountedRef.current) return;
      const list: AndroidDevice[] = Array.isArray(raw) ? raw : (raw?.devices ?? []);
      setDevices(list);
      if (list.length > 0 && !selectedDevice) {
        if (!mountedRef.current) return;
        const authorized = list.find((d) => d.authorized);
        if (authorized) {
          if (!mountedRef.current) return;
          onSelectDevice(authorized);
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setScanError(String(err));
    } finally {
      if (mountedRef.current) {
        setScanning(false);
      }
    }
  };

  useEffect(() => {
    void scanDevices();
  }, [connection]);

  return (
    <>

      <PageHeading
        eyebrow="DEVICE CONNECTIVITY"
        title="My Device"
        description="Pair and manage your physical Android phone using the official ADB bridge."
        action={
          <button className="primary-button" onClick={() => void scanDevices()} disabled={scanning}>
            <RefreshCw size={15} className={scanning ? "spin" : ""} />
            {scanning ? "Scanning devices..." : "Scan ADB Devices"}
          </button>
        }
      />

      <div className="tab-row">
        {(["USB", "Wi-Fi"] as Connection[]).map((mode) => (
          <button
            key={mode}
            className={`tab-pill ${connection === mode ? "tab-active" : ""}`}
            onClick={() => setConnection(mode)}
          >
            {mode} Connection
          </button>
        ))}
      </div>

      {connection === "Wi-Fi" && (
        <div style={{ marginBottom: "16px" }}>
          <Panel title="Wireless Pairing (ADB over Wi-Fi)" eyebrow="WIRELESS TRANSPORT">
            <p style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "12px" }}>
              Connect your phone wirelessly over local Wi-Fi. Ensure ADB TCP/IP mode is active on your device (default port 5555).
            </p>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <input
                type="text"
                placeholder="192.168.0.111:5555"
                value={wirelessIp}
                onChange={(e) => setWirelessIp(e.target.value)}
                style={{ flex: 1, padding: "8px 12px", fontSize: "13px", borderRadius: "6px", border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-main)" }}
              />
              <button
                className="primary-button"
                onClick={() => void connectWireless()}
                disabled={wirelessConnecting || !wirelessIp.trim()}
              >
                <span>{wirelessConnecting ? "Connecting..." : "Connect Wi-Fi"}</span>
                <span className="button-subtitle" style={{ display: "block", fontSize: "11px", fontWeight: "normal", opacity: 0.85 }}>
                  Detect phones already paired over ADB Wi-Fi (pairing is a later step)
                </span>
              </button>
            </div>
            {wirelessMessage && (
              <div className="status-notice info" style={{ marginTop: "10px" }}>
                {wirelessMessage}
              </div>
            )}
          </Panel>
        </div>
      )}

      <div className="workspace-grid">
        <Panel title="Detected devices" eyebrow="DEVICE SELECTOR">
          {scanError && (
            <div className="status-notice warning">
              <strong>Scan error:</strong> {scanError}
            </div>
          )}

          {devices.length === 0 ? (
            <div className="empty-state">
              <Smartphone size={32} />
              <h3>No Android device detected</h3>
              <p>Connect your phone via USB with USB debugging enabled in Developer Options.</p>
              <button className="secondary-button" onClick={() => void scanDevices()}>
                Refresh device list
              </button>
            </div>
          ) : (
            <div className="device-list">
              {devices.map((device) => {
                const isSelected = selectedDevice?.serial === device.serial;
                return (
                  <div
                    key={device.serial}
                    className={`device-item ${isSelected ? "device-item-selected" : ""}`}
                    onClick={() => {
                      if (device.authorized) {
                        onSelectDevice(device);
                      }
                    }}
                  >
                    <div className="device-item-icon">
                      <Smartphone size={20} />
                    </div>
                    <div className="device-item-info">
                      <div className="device-item-name">
                        <strong>{device.model || device.device || "Android Device"}</strong>
                        {isSelected && <span className="badge-active">Selected</span>}
                      </div>
                      <div className="device-item-meta">
                        <span>Serial: {device.serial}</span>
                        <span>·</span>
                        <span className={device.authorized ? "text-green" : "text-amber"}>
                          {device.authorized ? "Authorized" : "Unauthorized"}
                        </span>
                      </div>
                    </div>
                    {isSelected && (
                      <button
                        className="disconnect-button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDisconnectDevice();
                        }}
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel title="Companion bridge" eyebrow="PROTOCOL INTEGRATION">
          <div className="device-status-line">
            <span>ADB Port Forwarding</span>
            <strong>{forwardActive ? `Active (tcp:${forwardPort})` : "Inactive"}</strong>
          </div>
          <div style={{ margin: "10px 0" }}>
            <button
              className={forwardActive ? "secondary-button" : "primary-button"}
              onClick={() => onToggleForward(!forwardActive)}
              disabled={forwardLoading || !selectedDevice}
            >
              {forwardLoading
                ? "Updating bridge..."
                : forwardActive
                ? "Stop Port Forward"
                : "Forward Port 28100 & 28101"}
            </button>
          </div>
          {forwardMessage && (
            <div className={`status-notice ${forwardActive ? "info" : "warning"}`} style={{ margin: "8px 0" }}>
              {forwardMessage}
            </div>
          )}

          <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "14px 0" }} />

          <div className="device-status-line">
            <span>Companion APK (v0.1.0)</span>
            <strong>{handshakeData ? `Handshake Verified (v${handshakeData.protocolVersion})` : "Pending"}</strong>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", margin: "10px 0" }}>
            <button
              className="secondary-button"
              onClick={onInstallCompanion}
              disabled={companionLoading || !selectedDevice}
            >
              Install Companion APK
            </button>
            <button
              className="secondary-button"
              onClick={onLaunchCompanion}
              disabled={companionLoading || !selectedDevice}
            >
              Launch Companion
            </button>
            <button
              className="primary-button"
              onClick={onTestHandshake}
              disabled={companionLoading || !selectedDevice || !forwardActive}
            >
              Test Handshake
            </button>
          </div>
          {companionMessage && (
            <div className="status-notice info" style={{ margin: "8px 0" }}>
              {companionMessage}
            </div>
          )}
        </Panel>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px", marginTop: "14px" }}>
          <Panel title="Installed mobile apps" eyebrow="PHONE APP LAUNCHER">
            <p style={{ color: "var(--text-muted)", fontSize: "12px", margin: "0 0 12px" }}>
              Launch an app on your Android phone. Keep Mirroring open to use the app on your laptop screen.
            </p>
            <button className="primary-button" onClick={() => void refreshInstalledApps()} disabled={!selectedDevice || appsLoading}>
              {appsLoading ? "Loading apps..." : "Load installed apps"}
            </button>
            {appsError && <div className="status-notice warning" style={{ marginTop: "10px" }}>{appsError}</div>}
            <div style={{ display: "grid", gap: "7px", marginTop: "12px", maxHeight: "300px", overflowY: "auto" }}>
              {installedApps.map((app) => (
                <div key={app.packageName} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: "8px" }}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: "12px" }}>{app.packageName.split(".").pop()}</strong>
                    <span style={{ color: "var(--text-muted)", fontSize: "10px", overflowWrap: "anywhere" }}>{app.packageName}</span>
                  </div>
                  <button className="secondary-button" onClick={() => void launchInstalledApp(app.packageName)} disabled={!selectedDevice}>Launch</button>
                </div>
              ))}
              {!installedApps.length && !appsLoading && <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>Load apps to see launchable packages.</span>}
            </div>
            {phoneDataMessage && <div className="status-notice info" style={{ marginTop: "10px", overflowWrap: "anywhere" }}>{phoneDataMessage}</div>}
          </Panel>

          <Panel title="Phone files" eyebrow="SHARED STORAGE">
            <p style={{ color: "var(--text-muted)", fontSize: "12px", margin: "0 0 12px" }}>
              Browse files in shared folders and copy selected items into your Windows Downloads folder.
            </p>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <select value={storageFolder} onChange={(event) => setStorageFolder(event.target.value)} disabled={!selectedDevice || filesLoading} style={{ flex: 1, minWidth: "120px", padding: "8px", borderRadius: "7px", border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-main)" }}>
                {["DCIM", "Pictures", "Movies", "Music", "Download", "Documents"].map((folder) => <option key={folder} value={folder}>{folder}</option>)}
              </select>
              <button className="primary-button" onClick={() => void refreshSharedFiles()} disabled={!selectedDevice || filesLoading}>
                {filesLoading ? "Scanning..." : "Browse"}
              </button>
            </div>
            {filesError && <div className="status-notice warning" style={{ marginTop: "10px" }}>{filesError}</div>}
            <div style={{ display: "grid", gap: "7px", marginTop: "12px", maxHeight: "300px", overflowY: "auto" }}>
              {sharedFiles.map((file) => (
                <div key={file.path} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: "8px" }}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: "12px", overflowWrap: "anywhere" }}>{file.fileName}</strong>
                    <span style={{ color: "var(--text-muted)", fontSize: "10px", overflowWrap: "anywhere" }}>{file.path}</span>
                  </div>
                  <button className="secondary-button" onClick={() => void downloadSharedFile(file.path)} disabled={!selectedDevice || downloadingPath === file.path}>
                    {downloadingPath === file.path ? "Copying..." : "Download"}
                  </button>
                </div>
              ))}
              {!sharedFiles.length && !filesLoading && <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>Choose a folder and browse to list its shared files.</span>}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

// ==========================================
// 3. MIRRORING
// ==========================================

export function MirroringPage({
  selectedDevice,
  forwardActive,
  forwardPort,
  handshakeData,
  onNavigate,
}: {
  selectedDevice: AndroidDevice | null;
  forwardActive: boolean;
  forwardPort: number;
  handshakeData: CompanionHandshakeAck | null;
  onNavigate: (section: Section) => void;
}) {
  const [quality, setQuality] = useState("Auto");
  const [orientation, setOrientation] = useState("Portrait");
  const [scaleMode, setScaleMode] = useState<"fit" | "fill" | "stretch">("fit");
  const [streamEngine, setStreamEngine] = useState<"adb" | "companion">("adb");
  const [mirroringActive, setMirroringActive] = useState(true);
  const [mirroringLoading, setMirroringLoading] = useState(false);
  const [mirroringError, setMirroringError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const { showAlert } = useDialog();

  useEffect(() => {
    if (!selectedDevice) return;
    const handlePhoneKeyboard = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable) ||
        e.ctrlKey || e.metaKey || e.altKey
      ) return;

      const androidKeyCodes: Record<string, number> = {
        Enter: 66, Backspace: 67, Tab: 61, Escape: 4,
        ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22,
        " ": 62, Delete: 112, Home: 122, End: 123,
        PageUp: 92, PageDown: 93,
      };
      const keyCode = androidKeyCodes[e.key];
      if (keyCode !== undefined) {
        e.preventDefault();
        invoke("send_input_key", { keyCode, serial: selectedDevice.serial }).catch((error) => {
          console.warn("Android keyboard command failed:", error);
        });
        return;
      }

      if (e.key.length === 1 && /^[a-zA-Z0-9 ]$/.test(e.key)) {
        e.preventDefault();
        invoke("send_input_text", { text: e.key, serial: selectedDevice.serial }).catch((error) => {
          console.warn("Android text input failed:", error);
        });
      }
    };
    window.addEventListener("keydown", handlePhoneKeyboard);
    return () => window.removeEventListener("keydown", handlePhoneKeyboard);
  }, [selectedDevice?.serial]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        setIsFullscreen((f) => !f);
      } else if (e.key === "Escape" && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreen]);

  useEffect(() => {
    // Start video stream immediately with pure USB ADB mode as default
    invoke("log_frontend_pipeline", { entry: `[MIRROR_MOUNT] MirroringPage mounted. selectedDevice=${selectedDevice?.serial || "null"}, mode=${streamEngine}` }).catch(() => {});
    invoke("start_video_stream", { host: "127.0.0.1", port: 28101, mode: streamEngine, serial: selectedDevice?.serial }).catch((err) => {
      console.warn("Could not auto-start video stream:", err);
      invoke("log_frontend_pipeline", { entry: `[START_STREAM_ERR] ${err}` }).catch(() => {});
    });
  }, [selectedDevice?.serial]);

  useEffect(() => {
    if (selectedDevice?.serial) {
      invoke("start_adb_forward", { serial: selectedDevice.serial, localPort: 28100, remotePort: 28100 }).catch(() => {});
      invoke("start_adb_forward", { serial: selectedDevice.serial, localPort: 28101, remotePort: 28101 }).catch(() => {});
    }
  }, [selectedDevice]);

  const startMirroring = async () => {
    setMirroringLoading(true);
    setMirroringError(null);
    try {
      if (selectedDevice?.serial) {
        try {
          await invoke("start_adb_forward", { serial: selectedDevice.serial, localPort: 28100, remotePort: 28100 });
          await invoke("start_adb_forward", { serial: selectedDevice.serial, localPort: 28101, remotePort: 28101 });
        } catch (fwdErr) {
          console.warn("Could not ensure ADB port forward:", fwdErr);
        }
      }
      await invoke("start_video_stream", { host: "127.0.0.1", port: 28101, mode: streamEngine, serial: selectedDevice?.serial });
      setMirroringActive(true);
    } catch (e) {
      setMirroringError(String(e));
    } finally {
      setMirroringLoading(false);
    }
  };

  const stopMirroring = async () => {
    try {
      await invoke("stop_video_stream");
      setMirroringActive(false);
    } catch (e) {
      console.error("Failed to stop video stream:", e);
    }
  };

  // Normal phone mode: mouse down/move/up becomes a continuous Android touch.
  const handlePhonePointerDown = (coords: TouchCoordinateEvent, button: number) => {
    if (button !== 0) return;
    invoke("send_input_touch_down", { x: coords.normX, y: coords.normY }).catch((error) => {
      console.warn("Android touch down failed:", error);
    });
  };

  const handlePhonePointerMove = (coords: TouchCoordinateEvent, isDown: boolean) => {
    if (!isDown) return;
    invoke("send_input_touch_move", { x: coords.normX, y: coords.normY }).catch((error) => {
      console.warn("Android touch move failed:", error);
    });
  };

  const handlePhonePointerUp = (coords: TouchCoordinateEvent, button: number) => {
    if (button !== 0) return;
    invoke("send_input_touch_up", { x: coords.normX, y: coords.normY }).catch((error) => {
      console.warn("Android touch up failed:", error);
    });
  };

  const handlePhoneWheel = (deltaX: number, deltaY: number, coords: TouchCoordinateEvent) => {
    const distance = 0.18;
    const endX = Math.max(0.02, Math.min(0.98, coords.normX + Math.sign(deltaX) * distance));
    const endY = Math.max(0.02, Math.min(0.98, coords.normY + Math.sign(deltaY) * distance));
    invoke("send_input_swipe", {
      startX: coords.normX,
      startY: coords.normY,
      endX,
      endY,
      duration: 180,
    }).catch((error) => console.warn("Android wheel scroll failed:", error));
  };

  return (
    <>
      {/* Fullscreen Scrcpy-Style Mirroring Overlay */}
      {isFullscreen && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: "#000000",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          {/* Quick Floating Controls */}
          <div
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              zIndex: 10000,
              display: "flex",
              gap: 8,
              backgroundColor: "rgba(15, 23, 42, 0.75)",
              backdropFilter: "blur(6px)",
              padding: "6px 12px",
              borderRadius: "8px",
              border: "1px solid rgba(255, 255, 255, 0.15)",
            }}
          >
            <button
              className="secondary-button"
              style={{ fontSize: "11px", padding: "4px 8px" }}
              onClick={() => setScaleMode((m) => (m === "fit" ? "fill" : m === "fill" ? "stretch" : "fit"))}
              title="Toggle Scaling: Fit / Fill / Stretch"
            >
              Scale: {scaleMode.toUpperCase()}
            </button>
            <button
              className="primary-button"
              style={{ fontSize: "11px", padding: "4px 8px" }}
              onClick={() => setIsFullscreen(false)}
              title="Exit Fullscreen (Esc or F11)"
            >
              Exit (Esc)
            </button>
          </div>

          <LiveMirrorCanvas
            isMirroring={mirroringActive}
            scaleMode={scaleMode}
            style={{ width: "100%", height: "100%", borderRadius: 0 }}
            onPointerDown={handlePhonePointerDown}
            onPointerMove={handlePhonePointerMove}
            onPointerUp={handlePhonePointerUp}
            onWheelScroll={handlePhoneWheel}
          />
        </div>
      )}

      <PageHeading
        eyebrow="SCREEN SHARING"
        title="Screen Mirroring"
        description="View and control your Android screen with low-latency WebCodecs hardware decoding."
        action={
          <span className="status-pill">
            <span className={`status-dot ${mirroringActive ? "ready" : selectedDevice ? "pending" : "offline"}`} />
            {mirroringActive
              ? `Live Mirroring (${selectedDevice?.model || "Device"})`
              : selectedDevice
              ? `Connected (${selectedDevice.model || selectedDevice.device || "Device"})`
              : "Disconnected"}
          </span>
        }
      />

      <div className="mirror-layout">
        <Panel title="Phone screen" eyebrow="LIVE PREVIEW">
          <div className="mirror-stage">
            {mirroringActive ? (
              <div
                style={{
                  width: "100%",
                  maxWidth: "960px",
                  height: "clamp(460px, 68vh, 760px)",
                  position: "relative",
                  backgroundColor: "#000",
                  borderRadius: "18px",
                  overflow: "hidden",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <LiveMirrorCanvas
                  isMirroring={mirroringActive}
                  scaleMode={scaleMode}
                  onPointerDown={handlePhonePointerDown}
                  onPointerMove={handlePhonePointerMove}
                  onPointerUp={handlePhonePointerUp}
                  onWheelScroll={handlePhoneWheel}
                />
              </div>
            ) : (
              <PhonePreview />
            )}
            <div className="mirror-stage-message">
              <span className={`status-dot ${mirroringActive ? "ready" : selectedDevice ? "pending" : "offline"}`} />
              {mirroringActive ? (
                <span>
                  {streamEngine === "adb"
                    ? "Streaming live hardware H.264 video feed over direct USB ADB screenrecord (Zero setup, no companion app or permission dialog). Click or drag to interact."
                    : "Streaming live hardware H.264 video feed over Companion TCP (port 28101). Click to tap."}
                </span>
              ) : selectedDevice ? (
                handshakeData ? (
                  <span>Companion connected & verified. Ready for live mirroring and input control.</span>
                ) : forwardActive ? (
                  <span>ADB Transport Bridge active (tcp:{forwardPort}). Waiting for companion app handshake.</span>
                ) : (
                  <span>Device authorized via ADB. Enable port forwarding and companion app on My Device.</span>
                )
              ) : (
                <span>Waiting for Android device connection</span>
              )}
            </div>
            {mirroringError && (
              <div style={{ color: "#ff4d4f", fontSize: "11px", marginTop: "6px" }}>
                Error: {mirroringError}
              </div>
            )}
          </div>

          <div className="mirror-toolbar">
            {!mirroringActive ? (
              <button
                className="primary-button"
                onClick={() => void startMirroring()}
                disabled={mirroringLoading || !selectedDevice}
                style={{ backgroundColor: "#1677ff", color: "#fff", fontWeight: 600 }}
              >
                <Play size={15} /> {mirroringLoading ? "Connecting stream..." : "Start Mirroring"}
              </button>
            ) : (
              <button
                className="secondary-button"
                onClick={() => void stopMirroring()}
                style={{ color: "#ff4d4f", fontWeight: 600 }}
              >
                <Power size={15} /> Stop Mirroring
              </button>
            )}
            <button
              style={{ backgroundColor: "#2563eb", color: "#ffffff", fontWeight: 600 }}
              onClick={() => invoke("open_screen_viewer").catch((err) => showAlert(`Failed to open Screen Viewer: ${err}`))}
            >
              <Monitor size={15} /> Open Screen Viewer
            </button>
            <button
              style={{ backgroundColor: "#7c3aed", color: "#ffffff", fontWeight: 600 }}
              onClick={() => invoke("open_gaming_viewer").catch((err) => showAlert(`Failed to open Gaming Screen: ${err}`))}
            >
              <Gamepad2 size={15} /> Open Gaming Screen
            </button>
            <button onClick={() => onNavigate("My Device")}>
              <RefreshCw size={15} /> Device Manager
            </button>
            <button onClick={() => setIsFullscreen((f) => !f)}>
              {isFullscreen ? (
                <>
                  <Minimize2 size={15} /> Exit Fullscreen (Esc)
                </>
              ) : (
                <>
                  <Maximize2 size={15} /> Fullscreen (F11)
                </>
              )}
            </button>
          </div>
        </Panel>

        <Panel title="Display settings" eyebrow="CONFIGURATION">
          <label className="field-label" htmlFor="stream-engine">Mirroring Engine</label>
          <select
            id="stream-engine"
            value={streamEngine}
            onChange={(e) => {
              const newEngine = e.target.value as "adb" | "companion";
              setStreamEngine(newEngine);
              invoke("start_video_stream", { host: "127.0.0.1", port: 28101, mode: newEngine, serial: selectedDevice?.serial }).catch(console.warn);
            }}
          >
            <option value="adb">Direct USB (ADB screenrecord - Zero setup, no permission dialog)</option>
            <option value="companion">Android Companion App (MediaProjection fallback)</option>
          </select>

          <label className="field-label" htmlFor="scaling">Screen scaling</label>
          <select
            id="scaling"
            value={scaleMode}
            onChange={(e) => setScaleMode(e.target.value as any)}
          >
            <option value="fit">Fit (Preserve aspect ratio, complete screen)</option>
            <option value="fill">Fill (Maximize screen area, crop edges)</option>
            <option value="stretch">Stretch (Fill entire container)</option>
          </select>

          <label className="field-label" htmlFor="quality">Stream quality</label>
          <select id="quality" value={quality} onChange={(e) => setQuality(e.target.value)}>
            <option>Auto (Hardware 720p)</option>
            <option>720p @ 30 FPS</option>
            <option>1080p @ 30 FPS</option>
          </select>

          <label className="field-label" htmlFor="orientation">Orientation</label>
          <select id="orientation" value={orientation} onChange={(e) => setOrientation(e.target.value)}>
            <option>Portrait</option>
            <option>Landscape</option>
          </select>

          <div className="device-status-line" style={{ marginTop: "16px" }}>
            <span>Touch Injection</span>
            <strong>{handshakeData?.capabilities.inputInjection ? "Ready (Accessibility)" : "Standby"}</strong>
          </div>
        </Panel>
      </div>
    </>
  );
}

// ==========================================
// 4. GAMING — ADVANCED GAMING STUDIO
// ==========================================

export const ADVANCED_FIELDS: Record<MappingKind, { key: string; label: string; type: "text" | "number" | "toggle" | "select"; options?: string[]; unit?: string; min?: number; max?: number; step?: number }[]> = {
  joystick: [
    { key: "upKey", label: "Up key", type: "text" },
    { key: "downKey", label: "Down key", type: "text" },
    { key: "leftKey", label: "Left key", type: "text" },
    { key: "rightKey", label: "Right key", type: "text" },
    { key: "radius", label: "Joystick radius", type: "number", min: 20, max: 200, unit: "px" },
    { key: "speed", label: "Response duration", type: "number", min: 50, max: 500, unit: "ms" },
    { key: "deadZone", label: "Deadzone", type: "number", min: 0, max: 50, unit: "%" },
  ],
  dpad: [
    { key: "upKey", label: "Up key", type: "text" },
    { key: "downKey", label: "Down key", type: "text" },
    { key: "leftKey", label: "Left key", type: "text" },
    { key: "rightKey", label: "Right key", type: "text" },
    { key: "radius", label: "Pad radius", type: "number", min: 20, max: 200, unit: "px" },
  ],
  tap: [],
  longPress: [
    { key: "duration", label: "Hold duration", type: "number", min: 300, max: 2000, unit: "ms" },
  ],
  repeat: [
    { key: "count", label: "Burst tap count", type: "number", min: 2, max: 20 },
    { key: "interval", label: "Burst interval", type: "number", min: 50, max: 500, unit: "ms" },
  ],
  swipe: [
    { key: "direction", label: "Direction", type: "select", options: ["Up", "Down", "Left", "Right"] },
    { key: "radius", label: "Swipe length", type: "number", min: 20, max: 200, unit: "px" },
    { key: "speed", label: "Duration", type: "number", min: 50, max: 500, unit: "ms" },
  ],
  scroll: [
    { key: "speed", label: "Scroll step", type: "number", min: 10, max: 200, unit: "px" },
  ],
  customKey: [
    { key: "duration", label: "Tap duration", type: "number", min: 20, max: 500, unit: "ms" },
  ],
};

export function GamingPage({
  activeProfile,
  profiles,
  selectedProfileId,
  onSelectProfile,
  onDuplicateProfile,
  onSaveProfile,
  selectedDevice,
  detectedApp: _detectedApp,
  autoGameDetection: _autoGameDetection,
  onToggleAutoGameDetection: _onToggleAutoGameDetection,
}: {
  activeProfile: ControlProfile;
  profiles: ControlProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
  onDuplicateProfile: () => void;
  onSaveProfile: (p: ControlProfile) => void;
  selectedDevice: AndroidDevice | null;
  detectedApp: string;
  autoGameDetection: boolean;
  onToggleAutoGameDetection: (enabled: boolean) => void;
}) {
  const { showAlert } = useDialog();

  // Authoritative ClickEngine for direct left-click touch lifecycle
  const clickEngineRef = useRef<ClickEngine | null>(null);
  if (!clickEngineRef.current) {
    clickEngineRef.current = new ClickEngine({
      mouseInputEnabled: true,
      leftClickEnabled: true,
      scaleMode: "fit",
    });
  }
  const clickEngine = clickEngineRef.current;

  const [settings, setSettings] = useState<InteractionSettings>(() => clickEngine.getSettings());
  const [diagnostics, setDiagnostics] = useState<ClickDiagnostics>(() => clickEngine.getDiagnostics());

  // Subscribe to ClickEngine lifecycle and telemetry
  useEffect(() => {
    return clickEngine.subscribe((diag) => {
      setDiagnostics({ ...diag });
    });
  }, [clickEngine]);

  const updateSetting = <K extends keyof InteractionSettings>(key: K, value: InteractionSettings[K]) => {
    clickEngine.updateSettings({ [key]: value });
    setSettings(clickEngine.getSettings());
  };

  const handleResetSettings = () => {
    const fresh = clickEngine.resetSettings();
    clickEngine.resetLifecycle();
    setSettings(fresh);
  };

  const [gamingFullscreen, setGamingFullscreen] = useState(false);
  const [fullscreenPanelOpen, setFullscreenPanelOpen] = useState(false);
  const [liveOrientation, setLiveOrientation] = useState<"portrait" | "landscape">(
    activeProfile.orientation === "Landscape" ? "landscape" : "portrait"
  );
  const [streamDims, setStreamDims] = useState<{ width: number; height: number }>({
    width: 1080,
    height: 1920,
  });

  const [measuredFps, setMeasuredFps] = useState<number>(60);
  const [detectedHz, setDetectedHz] = useState<number>(144);
  const [renderFps, setRenderFps] = useState<number>(144);

  // HUD Interaction Editor States
  const [editMode, setEditMode] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"controls" | "layout" | "shortcuts" | "profiles" | "advanced">("controls");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [gridStep, setGridStep] = useState<number>(5);
  const [overlaysVisible, setOverlaysVisible] = useState<boolean>(activeProfile.overlaysVisible ?? true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(activeProfile.overlayOpacity ?? 45);
  const [orientation, setOrientation] = useState<"Portrait" | "Landscape">(activeProfile.orientation || "Portrait");
  const [videoRect, setVideoRect] = useState<VideoRect>({ left: 0, top: 0, width: 0, height: 0 });
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [pressedKeys, setPressedKeys] = useState<string[]>([]);

  // Mappings & Undo / Redo History Stack
  const [mappings, setMappings] = useState<KeyMapping[]>(activeProfile.mappings);
  const historyRef = useRef<KeyMapping[][]>([activeProfile.mappings]);
  const historyIndexRef = useRef<number>(0);
  const [, forceRender] = useState({});

  // Synchronize when activeProfile changes
  useEffect(() => {
    setMappings(activeProfile.mappings);
    setOverlaysVisible(activeProfile.overlaysVisible ?? true);
    setOverlayOpacity(activeProfile.overlayOpacity ?? 45);
    setOrientation(activeProfile.orientation || "Portrait");
    setLiveOrientation(activeProfile.orientation === "Landscape" ? "landscape" : "portrait");
    historyRef.current = [activeProfile.mappings];
    historyIndexRef.current = 0;
    setSelectedId(null);
  }, [activeProfile.id]);

  const canUndo = historyIndexRef.current > 0;
  const canRedo = historyIndexRef.current < historyRef.current.length - 1;

  const pushHistory = useCallback((newMappings: KeyMapping[]) => {
    const upToNow = historyRef.current.slice(0, historyIndexRef.current + 1);
    const next = [...upToNow, newMappings];
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    setMappings(newMappings);
    onSaveProfile({
      ...activeProfile,
      mappings: newMappings,
      orientation,
      overlayOpacity,
      overlaysVisible,
      updatedAt: new Date().toISOString(),
    });
    forceRender({});
  }, [activeProfile, onSaveProfile, orientation, overlayOpacity, overlaysVisible]);

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current -= 1;
      const previous = historyRef.current[historyIndexRef.current];
      setMappings(previous);
      onSaveProfile({
        ...activeProfile,
        mappings: previous,
        orientation,
        overlayOpacity,
        overlaysVisible,
        updatedAt: new Date().toISOString(),
      });
      forceRender({});
    }
  }, [activeProfile, onSaveProfile, orientation, overlayOpacity, overlaysVisible]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1;
      const next = historyRef.current[historyIndexRef.current];
      setMappings(next);
      onSaveProfile({
        ...activeProfile,
        mappings: next,
        orientation,
        overlayOpacity,
        overlaysVisible,
        updatedAt: new Date().toISOString(),
      });
      forceRender({});
    }
  }, [activeProfile, onSaveProfile, orientation, overlayOpacity, overlaysVisible]);

  // Undo / Redo keyboard shortcuts (Ctrl+Z, Ctrl+Y) in Edit Mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (editMode) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editMode, handleUndo, handleRedo]);

  // Monitor host display refresh rate and canvas render rate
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

  // Keyboard shortcut for Fullscreen toggle (F11 / Esc)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        setGamingFullscreen((f) => !f);
      } else if (e.key === "Escape") {
        if (fullscreenPanelOpen) {
          e.preventDefault();
          setFullscreenPanelOpen(false);
        } else if (gamingFullscreen) {
          e.preventDefault();
          setGamingFullscreen(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [gamingFullscreen, fullscreenPanelOpen]);

  // Use Mode: Keyboard shortcut dispatcher for mapped interactions
  useEffect(() => {
    if (editMode) return;

    const joystickControllers = new Map<number, JoystickController>();
    const getJoystickController = (mapping: KeyMapping) => {
      let controller = joystickControllers.get(mapping.id);
      if (!controller) {
        controller = new JoystickController();
        joystickControllers.set(mapping.id, controller);
      }
      return controller;
    };
    const getJoystickGeometry = (mapping: KeyMapping): JoystickGeometry => ({
      x: Math.max(0.01, Math.min(0.99, mapping.x / 100)),
      y: Math.max(0.01, Math.min(0.99, mapping.y / 100)),
      radius: Math.max(0.03, Math.min(0.22,
        ((Number(mapping.size) || 80) / 1000) *
        ((Number(mapping.settings?.radius) || 72) / 72)
      )),
    });
    const getJoystickDirection = (mapping: KeyMapping, key: string) => {
      const settings = mapping.settings ?? {};
      const up = String(settings.upKey ?? "W").toUpperCase();
      const down = String(settings.downKey ?? "S").toUpperCase();
      const left = String(settings.leftKey ?? "A").toUpperCase();
      const right = String(settings.rightKey ?? "D").toUpperCase();
      if (key === up) return "W";
      if (key === down) return "S";
      if (key === left) return "A";
      if (key === right) return "D";
      return key;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable)
      ) {
        return;
      }

      if (e.repeat) return;
      const keyUpper = e.key.toUpperCase();
      const normKey =
        e.code === "Space" ? "SPACE" :
        e.code === "Tab" ? "TAB" :
        e.code === "Escape" ? "ESC" :
        e.code === "Enter" ? "ENTER" :
        e.code === "Backspace" ? "BACKSPACE" :
        e.code.startsWith("Shift") ? "SHIFT" :
        e.code === "ArrowUp" ? "UP" :
        e.code === "ArrowDown" ? "DOWN" :
        e.code === "ArrowLeft" ? "LEFT" :
        e.code === "ArrowRight" ? "RIGHT" :
        keyUpper;

      // Find matching mappings
      const matched = mappings.filter((m) => {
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
            getJoystickController(m).handleKeyDown(getJoystickDirection(m, normKey), getJoystickGeometry(m));
          }
        });
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const keyUpper = e.key.toUpperCase();
      const normKey =
        e.code === "Space" ? "SPACE" :
        e.code === "Tab" ? "TAB" :
        e.code === "Escape" ? "ESC" :
        e.code === "Enter" ? "ENTER" :
        e.code === "Backspace" ? "BACKSPACE" :
        e.code.startsWith("Shift") ? "SHIFT" :
        e.code === "ArrowUp" ? "UP" :
        e.code === "ArrowDown" ? "DOWN" :
        e.code === "ArrowLeft" ? "LEFT" :
        e.code === "ArrowRight" ? "RIGHT" :
        keyUpper;

      mappings.forEach((mapping) => {
        if (mapping.kind === "dpad" || mapping.kind === "joystick") {
          joystickControllers.get(mapping.id)?.handleKeyUp(getJoystickDirection(mapping, normKey), getJoystickGeometry(mapping));
        }
      });
      setPressedKeys((prev) => prev.filter((k) => k !== normKey && k !== keyUpper));
    };

    const handleClear = () => {
      joystickControllers.forEach((controller) => controller.releaseAll());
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
      joystickControllers.forEach((controller) => controller.destroy());
      joystickControllers.clear();
    };
  }, [editMode, activeTab, mappings]);

  // Stage pointer handler - strictly direct left-click single tap in Use Mode
  const handleStagePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) return;
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const physicalW = streamDims.width > 0 ? streamDims.width : (liveOrientation === "landscape" ? 2400 : 1080);
    const physicalH = streamDims.height > 0 ? streamDims.height : (liveOrientation === "landscape" ? 1080 : 2400);
    const videoW = streamDims.width > 0 ? streamDims.width : (liveOrientation === "landscape" ? 1920 : 1080);
    const videoH = streamDims.height > 0 ? streamDims.height : (liveOrientation === "landscape" ? 1080 : 1920);

    await clickEngine.handleLeftClick(
      e.clientX,
      e.clientY,
      rect,
      videoW,
      videoH,
      physicalW,
      physicalH,
      liveOrientation === "landscape",
      e.button
    );
  };

  // Editor Control Handlers
  const handleAddTool = (tool: HudTool) => {
    const newId = Math.max(0, ...mappings.map((m) => m.id)) + 1;
    const newMapping: KeyMapping = {
      id: newId,
      kind: tool.kind,
      key: tool.defaultKey,
      action: tool.defaultAction,
      x: 50,
      y: 50,
      size: tool.defaultSize,
      opacity: 85,
      settings: defaultSettings(tool.kind),
      gamepadButton: "A",
    };
    pushHistory([...mappings, newMapping]);
    setSelectedId(newId);
    setActiveTab("layout");
  };

  const handleDeleteMapping = (id: number) => {
    const next = mappings.filter((m) => m.id !== id);
    pushHistory(next);
    if (selectedId === id) setSelectedId(null);
  };

  const handleDuplicateMapping = (id: number) => {
    const target = mappings.find((m) => m.id === id);
    if (!target) return;
    const newId = Math.max(0, ...mappings.map((m) => m.id)) + 1;
    const clone: KeyMapping = {
      ...target,
      id: newId,
      x: Math.min(94, target.x + 3),
      y: Math.min(94, target.y + 3),
      action: `${target.action} (Copy)`,
    };
    pushHistory([...mappings, clone]);
    setSelectedId(newId);
  };

  const handleUpdateMapping = (id: number, changes: Partial<KeyMapping>) => {
    const next = mappings.map((m) => (m.id === id ? { ...m, ...changes } : m));
    setMappings(next);
  };

  const handleCommitChange = () => {
    pushHistory(mappings);
  };

  const handleSaveProfile = () => {
    onSaveProfile({
      ...activeProfile,
      mappings,
      orientation,
      overlayOpacity,
      overlaysVisible,
      updatedAt: new Date().toISOString(),
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleResetProfile = () => {
    const def = createSampleProfiles().find((p) => p.id === activeProfile.id) || createDefaultProfile();
    pushHistory(def.mappings);
    setOrientation(def.orientation || "Portrait");
    setLiveOrientation(def.orientation === "Landscape" ? "landscape" : "portrait");
    setOverlayOpacity(def.overlayOpacity ?? 45);
    setOverlaysVisible(def.overlaysVisible ?? true);
    showAlert("Layout reset to default configuration.");
  };

  const handleExportProfile = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(activeProfile, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `${activeProfile.name.toLowerCase().replace(/\s+/g, "_")}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportProfile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (parsed && Array.isArray(parsed.mappings)) {
          const importedMappings = parsed.mappings
            .map((m: any, idx: number) => normalizeMapping(m, idx))
            .filter((m: any): m is KeyMapping => m !== null);
          pushHistory(importedMappings);
          showAlert(`Successfully imported ${importedMappings.length} interaction controls.`);
        }
      } catch (err) {
        showAlert(`Failed to import profile: ${err}`);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleToggleOrientation = (orient: "Portrait" | "Landscape") => {
    setOrientation(orient);
    setLiveOrientation(orient === "Landscape" ? "landscape" : "portrait");
    onSaveProfile({
      ...activeProfile,
      orientation: orient,
      updatedAt: new Date().toISOString(),
    });
  };

  // Render input command lifecycle badge
  const renderLifecycleBadge = () => {
    switch (diagnostics.state) {
      case "CLICK_PENDING":
        return (
          <span
            className="status-pill"
            style={{
              backgroundColor: "rgba(234, 179, 8, 0.15)",
              border: "1px solid #eab308",
              color: "#eab308",
              fontWeight: 700,
              fontSize: "11px",
              padding: "3px 8px",
            }}
          >
            <span className="status-dot busy" />
            CLICK_PENDING
          </span>
        );
      case "COMPLETED":
        return (
          <span
            className="status-pill"
            style={{
              backgroundColor: "rgba(34, 197, 94, 0.15)",
              border: "1px solid #22c55e",
              color: "#22c55e",
              fontWeight: 700,
              fontSize: "11px",
              padding: "3px 8px",
            }}
          >
            <Check size={12} />
            COMPLETED ({diagnostics.latencyMs ?? 0}ms)
          </span>
        );
      case "FAILED":
        return (
          <span
            className="status-pill"
            style={{
              backgroundColor: "rgba(239, 68, 68, 0.15)",
              border: "1px solid #ef4444",
              color: "#ef4444",
              fontWeight: 700,
              fontSize: "11px",
              padding: "3px 8px",
            }}
            title={diagnostics.error ?? "Click execution failed"}
          >
            <X size={12} />
            FAILED
          </span>
        );
      case "IDLE":
      default:
        return (
          <span
            className="status-pill"
            style={{
              backgroundColor: "rgba(59, 130, 246, 0.12)",
              border: "1px solid rgba(59, 130, 246, 0.3)",
              color: "#60a5fa",
              fontWeight: 600,
              fontSize: "11px",
              padding: "3px 8px",
            }}
          >
            <span className="status-dot ready" />
            IDLE (Ready)
          </span>
        );
    }
  };

  const selectedMapping = mappings.find((m) => m.id === selectedId) || null;

  return (
    <>
      {/* Dedicated Fullscreen View */}
      {gamingFullscreen && (
        <div className="gf-fullscreen-root">
          <div className="gf-main-area">
            {/* Quick Floating Header */}
            <div
              style={{
                position: "absolute",
                top: 16,
                right: fullscreenPanelOpen ? 16 : 48,
                zIndex: 10000,
                display: "flex",
                gap: 8,
                backgroundColor: "rgba(15, 23, 42, 0.85)",
                backdropFilter: "blur(8px)",
                padding: "6px 14px",
                borderRadius: "8px",
                border: "1px solid rgba(255, 255, 255, 0.18)",
                boxShadow: "0 6px 20px rgba(0,0,0,0.6)",
                alignItems: "center",
                transition: "right 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <span className="status-pill" style={{ color: "#38bdf8", fontSize: "11px" }}>
                Decode: {measuredFps || 60} FPS | Render: {renderFps || detectedHz} FPS ({detectedHz} Hz)
              </span>
              <button
                className="secondary-button"
                style={{ fontSize: "11px", padding: "4px 8px" }}
                onClick={() =>
                  updateSetting(
                    "scaleMode",
                    settings.scaleMode === "fit" ? "fill" : settings.scaleMode === "fill" ? "stretch" : "fit"
                  )
                }
              >
                Scale: {settings.scaleMode.toUpperCase()}
              </button>
              {renderLifecycleBadge()}
              <button
                className="secondary-button"
                style={{
                  fontSize: "11px",
                  padding: "4px 8px",
                  backgroundColor: editMode ? "rgba(34, 197, 94, 0.2)" : undefined,
                  color: editMode ? "#22c55e" : undefined,
                  borderColor: editMode ? "rgba(34, 197, 94, 0.4)" : undefined,
                }}
                onClick={() => setEditMode((m) => !m)}
              >
                {editMode ? "Done Editing" : "Edit HUD"}
              </button>
              <button
                className="secondary-button"
                style={{
                  fontSize: "11px",
                  padding: "4px 8px",
                  backgroundColor: fullscreenPanelOpen ? "rgba(59, 130, 246, 0.2)" : undefined,
                  color: fullscreenPanelOpen ? "#60a5fa" : undefined,
                }}
                onClick={() => setFullscreenPanelOpen((o) => !o)}
              >
                <SlidersHorizontal size={13} style={{ marginRight: 4, verticalAlign: "middle" }} />
                HUD Editor
              </button>
              <button
                className="primary-button"
                style={{ fontSize: "11px", padding: "4px 10px", backgroundColor: "#7c3aed" }}
                onClick={() => {
                  setGamingFullscreen(false);
                  setFullscreenPanelOpen(false);
                }}
              >
                <Minimize2 size={13} style={{ marginRight: 4, verticalAlign: "middle" }} />
                Exit (Esc)
              </button>
            </div>

            {/* Edge Tab Toggle Button */}
            {!fullscreenPanelOpen && (
              <div
                className="gf-edge-tab"
                onClick={() => setFullscreenPanelOpen(true)}
                title="Open HUD Editor Panel"
              >
                <ChevronLeft size={16} />
              </div>
            )}

            {/* Stage Canvas */}
            <div
              tabIndex={0}
              className="emulator-game-stage bs-game-stage"
              style={{
                position: "relative",
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: editMode ? "default" : settings.mouseInputEnabled ? "crosshair" : "default",
              }}
              onPointerUp={handleStagePointerUp}
              onContextMenu={(e) => e.preventDefault()}
            >
              <LiveMirrorCanvas
                isMirroring={true}
                scaleMode={settings.scaleMode}
                disableInput={true}
                onOrientationChange={(newOrient, dims) => {
                  setLiveOrientation(newOrient);
                  if (dims.width > 0 && dims.height > 0) {
                    setStreamDims(dims);
                  }
                }}
                onVideoRectChange={setVideoRect}
                onMeasuredFpsUpdate={setMeasuredFps}
                style={{ width: "100%", height: "100%", borderRadius: 0 }}
              />

              {/* HUD Overlay View */}
              <HudOverlayView
                videoRect={videoRect}
                mappings={mappings}
                selectedId={selectedId}
                editMode={editMode}
                overlaysVisible={overlaysVisible}
                showLabels={showLabels}
                overlayOpacity={overlayOpacity}
                showGrid={showGrid}
                snapToGrid={snapToGrid}
                gridStep={gridStep}
                pressedKeys={pressedKeys}
                onSelectMapping={setSelectedId}
                onUpdateMapping={handleUpdateMapping}
                onCommitChange={handleCommitChange}
              />
            </div>
          </div>

          {/* Right-Side Slide-Out Panel */}
          {fullscreenPanelOpen && (
            <aside className="gf-sidebar" onClick={(e) => e.stopPropagation()}>
              <div className="gf-sidebar-header">
                <div className="gf-sidebar-title">
                  <SlidersHorizontal size={16} color="#60a5fa" />
                  <span>HUD INTERACTION EDITOR</span>
                </div>
                <button
                  className="gf-close-btn"
                  onClick={() => setFullscreenPanelOpen(false)}
                  title="Close Settings (Esc)"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="gf-sidebar-body" style={{ padding: 0 }}>
                <HudEditorPanel
                  activeTab={activeTab}
                  onTabChange={setActiveTab}
                  editMode={editMode}
                  onToggleEditMode={() => setEditMode((m) => !m)}
                  mappings={mappings}
                  selectedMapping={selectedMapping}
                  selectedId={selectedId}
                  onSelectMapping={setSelectedId}
                  onAddTool={handleAddTool}
                  onUpdateMapping={handleUpdateMapping}
                  onDeleteMapping={handleDeleteMapping}
                  onDuplicateMapping={handleDuplicateMapping}
                  showGrid={showGrid}
                  onToggleGrid={setShowGrid}
                  snapToGrid={snapToGrid}
                  onToggleSnap={setSnapToGrid}
                  gridStep={gridStep}
                  onChangeGridStep={setGridStep}
                  overlaysVisible={overlaysVisible}
                  onToggleOverlaysVisible={setOverlaysVisible}
                  showLabels={showLabels}
                  onToggleShowLabels={setShowLabels}
                  overlayOpacity={overlayOpacity}
                  onChangeOpacity={setOverlayOpacity}
                  orientation={orientation}
                  onToggleOrientation={handleToggleOrientation}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  undoCount={historyIndexRef.current}
                  redoCount={Math.max(0, historyRef.current.length - 1 - historyIndexRef.current)}
                  profiles={profiles}
                  selectedProfileId={selectedProfileId}
                  onSelectProfile={onSelectProfile}
                  onSaveProfile={handleSaveProfile}
                  onDuplicateProfile={onDuplicateProfile}
                  onResetProfile={handleResetProfile}
                  onExportProfile={handleExportProfile}
                  onImportProfile={handleImportProfile}
                  savedNotice={savedNotice}
                  scaleMode={settings.scaleMode}
                  onChangeScaleMode={(mode) => updateSetting("scaleMode", mode)}
                  diagnostics={diagnostics}
                  streamDims={streamDims}
                  measuredFps={measuredFps}
                  detectedHz={detectedHz}
                  renderFps={renderFps}
                  selectedDevice={selectedDevice}
                  onResetSettings={handleResetSettings}
                />
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Standard Studio View */}
      <div className="bs-studio-header">
        <div>
          <h2>Interaction Studio</h2>
          <p>
            {editMode
              ? "Edit Mode: Drag, resize, and configure HUD controls aligned to phone display"
              : "Use Mode: Trigger actions via keyboard shortcuts or direct left-click screen tap"}
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {renderLifecycleBadge()}
          <button
            className={editMode ? "primary-button" : "secondary-button"}
            style={{
              backgroundColor: editMode ? "#22c55e" : undefined,
              borderColor: editMode ? "#16a34a" : undefined,
            }}
            onClick={() => setEditMode((m) => !m)}
            title="Toggle between Edit Mode and Use Mode"
          >
            {editMode ? <Check size={14} /> : <SlidersHorizontal size={14} />}
            {editMode ? "Done Editing (Use Mode)" : "Edit HUD Layout"}
          </button>
          <button
            className="secondary-button"
            onClick={() => setGamingFullscreen(true)}
            title="Enter Fullscreen Studio (F11)"
          >
            <Maximize2 size={14} /> Fullscreen (F11)
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(340px, 1fr) 420px", gap: "20px", alignItems: "start" }}>
        {/* Left: Phone Stage */}
        <section className="bs-stage-panel glass-panel" aria-label="Phone Interaction Stage">
          <div className="bs-stage-header">
            <div>
              <strong>{selectedDevice ? `${selectedDevice.model || selectedDevice.serial}` : "Android Device"}</strong>
              <small>
                {selectedDevice ? `Authorized USB Device (${selectedDevice.serial})` : "No USB device detected"} ·{" "}
                {activeProfile.name} ({orientation})
              </small>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span className="status-pill" style={{ color: "#38bdf8", fontSize: "11px" }}>
                Decode: {measuredFps || 60} FPS | Display: {detectedHz} Hz
              </span>
            </div>
          </div>

          <div
            tabIndex={0}
            className={`emulator-game-stage bs-game-stage bs-phone-stage ${liveOrientation === "landscape" ? "landscape" : ""}`}
            style={{
              position: "relative",
              cursor: editMode ? "default" : settings.mouseInputEnabled ? "crosshair" : "default",
            }}
            onPointerUp={handleStagePointerUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="phone-camera" />

            <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", zIndex: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <LiveMirrorCanvas
                isMirroring={true}
                scaleMode={settings.scaleMode}
                disableInput={true}
                onOrientationChange={(newOrient, dims) => {
                  setLiveOrientation(newOrient);
                  if (dims.width > 0 && dims.height > 0) {
                    setStreamDims(dims);
                  }
                }}
                onVideoRectChange={setVideoRect}
                onMeasuredFpsUpdate={setMeasuredFps}
                style={{ width: "100%", height: "100%" }}
              />

              {/* HUD Overlay View */}
              <HudOverlayView
                videoRect={videoRect}
                mappings={mappings}
                selectedId={selectedId}
                editMode={editMode}
                overlaysVisible={overlaysVisible}
                showLabels={showLabels}
                overlayOpacity={overlayOpacity}
                showGrid={showGrid}
                snapToGrid={snapToGrid}
                gridStep={gridStep}
                pressedKeys={pressedKeys}
                onSelectMapping={setSelectedId}
                onUpdateMapping={handleUpdateMapping}
                onCommitChange={handleCommitChange}
              />
            </div>
          </div>

          <div className="bs-stage-footer">
            <span>
              {editMode
                ? "Edit Mode: Click/drag controls to reposition · Drag corner handle to resize"
                : "Use Mode Active: Left-Click taps physical screen · Keyboard triggers shortcuts"}
            </span>
            <div className="bs-stage-actions">
              <button
                className="secondary-button"
                onClick={() => setGamingFullscreen(true)}
                title="Fullscreen (F11)"
              >
                <Maximize2 size={14} /> Fullscreen
              </button>
              <button
                className="secondary-button"
                onClick={() => invoke("open_screen_viewer").catch((err) => showAlert(`Failed to open Screen Viewer: ${err}`))}
              >
                <Monitor size={14} /> Viewer Window
              </button>
              <button
                className="secondary-button"
                onClick={() => invoke("open_gaming_viewer").catch((err) => showAlert(`Failed to open Gaming Screen: ${err}`))}
              >
                <Gamepad2 size={14} /> Gaming Window
              </button>
            </div>
          </div>
        </section>

        {/* Right: HUD Interaction Editor 5-Tab Panel */}
        <aside aria-label="HUD Interaction Editor Panel">
          <HudEditorPanel
            activeTab={activeTab}
            onTabChange={setActiveTab}
            editMode={editMode}
            onToggleEditMode={() => setEditMode((m) => !m)}
            mappings={mappings}
            selectedMapping={selectedMapping}
            selectedId={selectedId}
            onSelectMapping={setSelectedId}
            onAddTool={handleAddTool}
            onUpdateMapping={handleUpdateMapping}
            onDeleteMapping={handleDeleteMapping}
            onDuplicateMapping={handleDuplicateMapping}
            showGrid={showGrid}
            onToggleGrid={setShowGrid}
            snapToGrid={snapToGrid}
            onToggleSnap={setSnapToGrid}
            gridStep={gridStep}
            onChangeGridStep={setGridStep}
            overlaysVisible={overlaysVisible}
            onToggleOverlaysVisible={setOverlaysVisible}
            showLabels={showLabels}
            onToggleShowLabels={setShowLabels}
            overlayOpacity={overlayOpacity}
            onChangeOpacity={setOverlayOpacity}
            orientation={orientation}
            onToggleOrientation={handleToggleOrientation}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            undoCount={historyIndexRef.current}
            redoCount={Math.max(0, historyRef.current.length - 1 - historyIndexRef.current)}
            profiles={profiles}
            selectedProfileId={selectedProfileId}
            onSelectProfile={onSelectProfile}
            onSaveProfile={handleSaveProfile}
            onDuplicateProfile={onDuplicateProfile}
            onResetProfile={handleResetProfile}
            onExportProfile={handleExportProfile}
            onImportProfile={handleImportProfile}
            savedNotice={savedNotice}
            scaleMode={settings.scaleMode}
            onChangeScaleMode={(mode) => updateSetting("scaleMode", mode)}
            diagnostics={diagnostics}
            streamDims={streamDims}
            measuredFps={measuredFps}
            detectedHz={detectedHz}
            renderFps={renderFps}
            selectedDevice={selectedDevice}
            onResetSettings={handleResetSettings}
          />
        </aside>
      </div>
    </>
  );
}
// ==========================================
// 5. PROFILES
// ==========================================

function ProfilesPage({
  profiles,
  selectedProfileId,
  onSelectProfile,
  onCreateProfile,
  onDeleteProfile,
  onRenameProfile,
  onUpdateProfilePackage,
  onSetDefaultProfile,
}: {
  profiles: ControlProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
  onCreateProfile: () => void;
  onDeleteProfile: (id: string) => void;
  onRenameProfile: (id: string, name: string) => void;
  onUpdateProfilePackage: (id: string, pkg: string) => void;
  onSetDefaultProfile: (id: string) => void;
}) {
  const { showPrompt } = useDialog();
  return (
    <>

      <PageHeading
        eyebrow="SAVED CONFIGURATIONS"
        title="Control Profiles"
        description="Your game-specific keyboard and mouse layouts, saved on this computer with automatic package detection."
        action={
          <button className="primary-button" onClick={onCreateProfile}>
            <Plus size={16} /> New profile
          </button>
        }
      />

      <div className="profile-grid">
        {profiles.map((profile) => (
          <div
            className={`glass-panel profile-card ${selectedProfileId === profile.id ? "profile-selected" : ""}`}
            key={profile.id}
          >
            <div className="profile-card-icon"><Gamepad2 size={24} /></div>
            <div className="profile-card-title">
              <strong>{profile.name}</strong>
              <div style={{ display: "flex", gap: "4px" }}>
                {profile.isDefault && (
                  <span className="profile-active" style={{ backgroundColor: "#faad14" }}>Default</span>
                )}
                {selectedProfileId === profile.id && (
                  <span className="profile-active"><Check size={13} /> Active</span>
                )}
              </div>
            </div>
            <p>{profile.game} · {profile.preset}</p>

            <div style={{ margin: "6px 0" }}>
              <label style={{ fontSize: "11px", color: "var(--muted)", display: "block", marginBottom: "4px" }}>
                Linked Android Package:
              </label>
              <input
                type="text"
                placeholder="e.g. com.dts.freefireth"
                value={profile.appPackage || ""}
                onChange={(e) => onUpdateProfilePackage(profile.id, e.target.value)}
                style={{
                  width: "100%",
                  fontSize: "12px",
                  padding: "4px 8px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  color: "#fff",
                }}
              />
            </div>

            <div className="profile-card-bottom">
              <span>{profile.mappings.length} controls</span>
              <div style={{ display: "flex", gap: "6px" }}>
                {!profile.isDefault && (
                  <button
                    className="secondary-button"
                    style={{ fontSize: "11px", padding: "4px 8px" }}
                    onClick={() => onSetDefaultProfile(profile.id)}
                  >
                    Set Default
                  </button>
                )}
                <button onClick={() => onSelectProfile(profile.id)}>
                  {selectedProfileId === profile.id ? "Active" : "Use profile"}
                </button>
              </div>
            </div>
            <div className="profile-card-bottom profile-extra-row">
              <span>Updated {new Date(profile.updatedAt).toLocaleDateString()}</span>
              <button
                className="profile-rename-button"
                onClick={async () => {
                  const nextName = await showPrompt("Enter a name for this control scheme:", profile.name);
                  if (nextName?.trim()) onRenameProfile(profile.id, nextName.trim());
                }}
              >
                Rename
              </button>
              {profiles.length > 1 && !profile.isDefault && (
                <button
                  className="profile-delete-button"
                  onClick={() => onDeleteProfile(profile.id)}
                  aria-label={`Delete ${profile.name}`}
                  title="Delete profile"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="profile-tip">
        <Save size={18} />
        <span>Profiles are saved locally and auto-switch when the linked Android package is detected active on your phone.</span>
      </div>
    </>
  );
}

// ==========================================
// 6. SETTINGS
// ==========================================

function SettingsPage({
  onOpenOnboarding,
  handshakeData,
}: {
  onOpenOnboarding: () => void;
  handshakeData: CompanionHandshakeAck | null;
}) {
  const [launchAtStartup, setLaunchAtStartup] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const [autoReconnect, setAutoReconnect] = useState(true);

  const options = [
    {
      title: "Launch at startup",
      description: "Open UNI Mobile when Windows starts.",
      value: launchAtStartup,
      setter: setLaunchAtStartup,
    },
    {
      title: "Desktop notifications",
      description: "Show notifications when game profiles auto-switch.",
      value: notifications,
      setter: setNotifications,
    },
    {
      title: "Auto reconnect",
      description: "Try reconnecting to your last device.",
      value: autoReconnect,
      setter: setAutoReconnect,
    },
  ];

  return (
    <>

      <PageHeading
        eyebrow="APPLICATION PREFERENCES"
        title="Settings"
        description="Customize your UNI Mobile desktop experience."
      />

      <div className="settings-layout">
        <Panel title="General preferences" eyebrow="APPLICATION">
          {options.map((option) => (
            <div className="setting-option" key={option.title}>
              <div>
                <strong>{option.title}</strong>
                <p>{option.description}</p>
              </div>
              <button
                className={`toggle-switch ${option.value ? "toggle-on" : ""}`}
                aria-label={`Toggle ${option.title}`}
                aria-pressed={option.value}
                onClick={() => option.setter(!option.value)}
              >
                <span />
              </button>
            </div>
          ))}
        </Panel>

        <Panel title="Connection preferences" eyebrow="DEVICE">
          <div className="setting-option">
            <div>
              <strong>Preferred connection</strong>
              <p>Choose how to connect your Android phone.</p>
            </div>
            <span className="preference-value">USB / Wi-Fi</span>
          </div>
          <div className="setting-option">
            <div>
              <strong>Permission control</strong>
              <p>Android input injection via official AccessibilityService.</p>
            </div>
            <ShieldCheck size={20} color="#1677ff" />
          </div>
        </Panel>

        <Panel title="About UNI Mobile" eyebrow="APPLICATION INFORMATION">
          <div className="about-row"><span>Application</span><strong>UNI Mobile Desktop</strong></div>
          <div className="about-row"><span>Release Version</span><strong>0.1.0</strong></div>
          <div className="about-row"><span>Protocol Version</span><strong>v1 (JSON-RPC over TCP:28100)</strong></div>
          <div className="about-row">
            <span>Companion APK</span>
            <strong>{handshakeData ? `v${handshakeData.companionVersion} (Connected)` : "v0.1.0 (Bundled)"}</strong>
          </div>
          <div className="about-row"><span>Bundled ADB Runtime</span><strong>v1.0.41 (37.0.3)</strong></div>
          <div className="about-row"><span>Platform</span><strong>Windows desktop (x64)</strong></div>
          <div className="about-row"><span>Frontend Engine</span><strong>React 19 + TypeScript + WebCodecs</strong></div>
          <div className="about-row"><span>Desktop Framework</span><strong>Tauri 2.0 (Rust)</strong></div>

          <div style={{ display: "flex", gap: "10px", marginTop: "16px", flexWrap: "wrap" }}>
            <button className="primary-button" onClick={onOpenOnboarding}>
              <CircleHelp size={15} /> Launch Setup Wizard
            </button>
          </div>
        </Panel>
      </div>
    </>
  );
}

// ==========================================
// MAIN APPLICATION
// ==========================================

function App() {
  const queryParams = new URLSearchParams(window.location.search);
  const viewMode = queryParams.get("view");
  const hash = window.location.hash.toLowerCase();

  let tauriWindowLabel = "";
  try {
    tauriWindowLabel = (window as any).__TAURI_INTERNALS__?.metadata?.currentWindow?.label || "";
  } catch (_) {}

  const isViewer = viewMode === "viewer" || hash.includes("viewer") || tauriWindowLabel === "screen-viewer";
  const isGaming = viewMode === "gaming" || hash.includes("gaming") || tauriWindowLabel === "gaming-viewer";

  if (isViewer) {
    return <ScreenViewerWindow />;
  }
  if (isGaming) {
    return <GamingViewerWindow />;
  }

  const [activeSection, setActiveSection] = useState<Section>("Dashboard");
  const [connection, setConnection] = useState<Connection>("USB");
  const [selectedDevice, setSelectedDevice] = useState<AndroidDevice | null>(null);
  const [forwardActive, setForwardActive] = useState<boolean>(false);
  const forwardPort = 28100;
  const [forwardLoading, setForwardLoading] = useState<boolean>(false);
  const [forwardMessage, setForwardMessage] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return !window.localStorage.getItem("uni_controls_onboarded");
    } catch {
      return false;
    }
  });

  // Phase 2 Companion State
  const [handshakeData, setHandshakeData] = useState<CompanionHandshakeAck | null>(null);
  const [companionLoading, setCompanionLoading] = useState<boolean>(false);
  const [companionMessage, setCompanionMessage] = useState<string | null>(null);

  // In-App Safe Dialog State (Task 6)
  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [promptValue, setPromptValue] = useState("");

  const showAlert = useCallback((message: string) => {
    setDialogState({ kind: "alert", message });
  }, []);

  const showConfirm = useCallback((message: string) => {
    return new Promise<boolean>((resolve) => {
      setDialogState({ kind: "confirm", message, resolve });
    });
  }, []);

  const showPrompt = useCallback((message: string, defaultValue = "") => {
    setPromptValue(defaultValue);
    return new Promise<string | null>((resolve) => {
      setDialogState({ kind: "prompt", message, defaultValue, resolve });
    });
  }, []);

  const dismissDialog = useCallback(() => {
    if (!dialogState) return;
    if (dialogState.kind === "confirm") {
      dialogState.resolve(false);
    } else if (dialogState.kind === "prompt") {
      dialogState.resolve(null);
    }
    setDialogState(null);
  }, [dialogState]);

  useEffect(() => {
    if (dialogState?.kind === "prompt") {
      setPromptValue(dialogState.defaultValue);
    }
  }, [dialogState]);

  useEffect(() => {
    if (!dialogState) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        dismissDialog();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [dialogState, dismissDialog]);

  // Phase 5 Profiles & Auto Game Detection
  const [profiles, setProfiles] = useState<ControlProfile[]>(() => loadProfiles());
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => {
    // NOTE: reads from localStorage independently; do not call loadProfiles() again.
    try {
      const storedId = window.localStorage.getItem(SELECTED_PROFILE_STORAGE_KEY);
      return storedId ?? "default-profile";
    } catch {
      return "default-profile";
    }
  });

  useEffect(() => {
    if (!profiles.some((p) => p.id === selectedProfileId)) {
      if (profiles[0]) {
        setSelectedProfileId(profiles[0].id);
      }
    }
  }, []);

  const [globalSettings, _setGlobalSettings] = useState<GlobalGameSettings>(() => loadGlobalGameSettings());
  const [detectedApp, setDetectedApp] = useState<string>("com.unicontrols.companion");
  const [lastAutoSwitchedProfile, setLastAutoSwitchedProfile] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profiles));
    } catch (error) {
      console.error("Unable to save UNI Mobile profiles:", error);
    }
  }, [profiles]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SELECTED_PROFILE_STORAGE_KEY, selectedProfileId);
    } catch (error) {
      console.error("Unable to save selected UNI Mobile profile:", error);
    }
  }, [selectedProfileId]);

  const [devices, setDevices] = useState<AndroidDevice[]>([]);
  const [activeTab, setActiveTab] = useState<string>("mirror");
  const [controlMode, setControlMode] = useState<"normal" | "gaming">(() => {
    try {
      return window.localStorage.getItem("uni-mobile-control-mode") === "gaming" ? "gaming" : "normal";
    } catch {
      return "normal";
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("uni-mobile-control-mode", controlMode);
    } catch {}
  }, [controlMode]);

  // Dockable Toolbar State (Zone C)
  const [toolbarOpen, setToolbarOpen] = useState<boolean>(() => {
    try {
      const s = window.localStorage.getItem("uni_controls_toolbar_open");
      return s !== null ? s === "true" : true;
    } catch {
      return true;
    }
  });

  const [activeToolbarSection, setActiveToolbarSection] = useState<ToolbarSection | null>(() => {
    try {
      const s = window.localStorage.getItem("uni_controls_toolbar_section");
      return (s as ToolbarSection) || "controls";
    } catch {
      return "controls";
    }
  });

  const handleSelectToolbarSection = (sec: ToolbarSection | null) => {
    if (sec === null) {
      setToolbarOpen(false);
      try {
        window.localStorage.setItem("uni_controls_toolbar_open", "false");
      } catch (_) {}
    } else {
      setActiveToolbarSection(sec);
      setToolbarOpen(true);
      try {
        window.localStorage.setItem("uni_controls_toolbar_open", "true");
        window.localStorage.setItem("uni_controls_toolbar_section", sec);
      } catch (_) {}
    }
  };

  // Authoritative ClickEngine for direct left-click touch lifecycle
  const clickEngineRef = useRef<ClickEngine | null>(null);
  if (!clickEngineRef.current) {
    clickEngineRef.current = new ClickEngine({
      mouseInputEnabled: true,
      leftClickEnabled: true,
      scaleMode: "fit",
    });
  }
  const clickEngine = clickEngineRef.current;

  const mouseTouchRef = useRef<MouseTouchController | null>(null);
  if (!mouseTouchRef.current) {
    mouseTouchRef.current = new MouseTouchController();
  }
  const mouseTouch = mouseTouchRef.current;
  const normalKeyboardQueueRef = useRef<Promise<void>>(Promise.resolve());

  const [settings, setSettings] = useState<InteractionSettings>(() => clickEngine.getSettings());
  const [diagnostics, setDiagnostics] = useState<ClickDiagnostics>(() => clickEngine.getDiagnostics());

  // Relative Navigation / Free Look Engine (Fullscreen Only)
  const relativeNavRef = useRef<RelativeNavigationEngine | null>(null);
  if (!relativeNavRef.current) {
    relativeNavRef.current = new RelativeNavigationEngine();
  }
  const relativeNav = relativeNavRef.current;

  const [relativeNavDiag, setRelativeNavDiag] = useState<RelativeNavDiagnostics>(() => relativeNav.getDiagnostics());
  const [relativeNavSettings, setRelativeNavSettings] = useState<RelativeNavSettings>(() => relativeNav.getSettings());
  const fullscreenStageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return relativeNav.subscribe((diag) => {
      setRelativeNavDiag({ ...diag });
    });
  }, [relativeNav]);

  useEffect(() => {
    return clickEngine.subscribe((diag) => {
      setDiagnostics({ ...diag });
    });
  }, [clickEngine]);

  const updateSetting = <K extends keyof InteractionSettings>(key: K, value: InteractionSettings[K]) => {
    clickEngine.updateSettings({ [key]: value });
    setSettings(clickEngine.getSettings());
  };

  const handleResetSettings = () => {
    const fresh = clickEngine.resetSettings();
    clickEngine.resetLifecycle();
    setSettings(fresh);
  };

  const [gamingFullscreen, setGamingFullscreen] = useState(false);
  const [videoRect, setVideoRect] = useState<VideoRect>({ left: 0, top: 0, width: 0, height: 0 });
  const [streamDims, setStreamDims] = useState<{ width: number; height: number }>({
    width: 1080,
    height: 1920,
  });

  const [measuredFps, setMeasuredFps] = useState<number>(60);
  const [detectedHz, setDetectedHz] = useState<number>(144);
  const [renderFps, setRenderFps] = useState<number>(144);

  // Monitor host display refresh rate and canvas render rate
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

  // Synchronize fullscreen state with Relative Navigation Engine
  useEffect(() => {
    relativeNav.setFullscreen(gamingFullscreen);
  }, [relativeNav, gamingFullscreen]);

  // Keyboard shortcut for Fullscreen toggle (F11 / Esc) & Free Look activation ('A' / shortcut)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // In fullscreen, delegate to relative navigation engine (handles 'A' key and Esc unlocking)
      if (gamingFullscreen) {
        const handledByFreeLook = relativeNav.handleKeyDown(e, fullscreenStageRef.current);
        if (handledByFreeLook) return;
      }

      if (e.key === "F11") {
        e.preventDefault();
        setGamingFullscreen((f) => !f);
      } else if (e.key === "Escape") {
        if (gamingFullscreen) {
          e.preventDefault();
          setGamingFullscreen(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [gamingFullscreen, relativeNav]);

  // Window Controls Handlers (Zone A)
  const handleMinimize = async () => {
    try {
      await getCurrentWindow().minimize();
    } catch (_) {}
  };

  const handleMaximize = async () => {
    try {
      await getCurrentWindow().toggleMaximize();
    } catch (_) {}
  };

  const handleClose = async () => {
    try {
      await getCurrentWindow().close();
    } catch (_) {}
  };

  // Discover connected ADB devices
  const refreshDevices = useCallback(async () => {
    try {
      const raw = await invoke<any>("scan_android_devices");
      const list: AndroidDevice[] = Array.isArray(raw) ? raw : (raw?.devices ?? []);
      setDevices(list);
      const authorized = list.find((d) => d.authorized);
      if (authorized) {
        setSelectedDevice(authorized);
        setActiveTab((prev) => (prev === "home" ? prev : authorized.serial));
      }
    } catch (err) {
      console.warn("Scan devices error:", err);
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  // Synchronize port-forward state with ADB when selected device changes
  useEffect(() => {
    if (!selectedDevice) {
      setForwardActive(false);
      setForwardMessage(null);
      setHandshakeData(null);
      setCompanionMessage(null);
      return;
    }

    async function checkExistingForwards() {
      try {
        const forwards = await invoke<AdbForwardEntry[]>("list_adb_forwards", {
          serial: selectedDevice?.serial,
        });
        const active = forwards.some(
          (f) => f.local.includes(String(forwardPort)) || (selectedDevice && f.serial === selectedDevice.serial)
        );
        setForwardActive(active);
        if (active) {
          setForwardMessage(`Active forward: tcp:${forwardPort} -> tcp:${forwardPort}`);
        }
      } catch (err) {
        console.warn("Could not check active port forwards:", err);
      }
    }

    void checkExistingForwards();
  }, [selectedDevice, forwardPort]);

  // Phase 2: Automatic Companion Handshake when forward is established
  useEffect(() => {
    if (!selectedDevice || !forwardActive || handshakeData || companionLoading) return;

    let isMounted = true;
    const timer = setTimeout(async () => {
      try {
        const ack = await invoke<CompanionHandshakeAck>("perform_companion_handshake", {
          localPort: forwardPort,
        });
        if (isMounted) {
          setHandshakeData(ack);
          setCompanionMessage(`✓ Handshake verified with companion v${ack.companionVersion} (Protocol v${ack.protocolVersion})`);
        }
      } catch (err) {
        // Handshake failed or companion not running yet - will retry on next cycle
      }
    }, 600);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [selectedDevice, forwardActive, handshakeData, companionLoading, forwardPort]);

  // Phase 5: Automatic Foreground Game Detection (active only after verified handshake)
  useEffect(() => {
    if (!globalSettings.autoGameDetection || !selectedDevice || !forwardActive || !handshakeData) return;

    let isMounted = true;
    let consecutiveFailures = 0;
    const interval = setInterval(async () => {
      try {
        const res = await invoke<{ type: string; packageName: string }>("get_foreground_app", {
          port: 28100,
          serial: selectedDevice?.serial,
        });
        consecutiveFailures = 0;

        if (isMounted && res && res.packageName && res.packageName !== "unknown") {
          const pkg = res.packageName;
          setDetectedApp(pkg);

          // Find profile matching this package
          const matchingProfile = profiles.find(
            (p) => p.appPackage && (p.appPackage === pkg || pkg.includes(p.appPackage))
          );

          if (matchingProfile) {
            if (selectedProfileId !== matchingProfile.id) {
              setSelectedProfileId(matchingProfile.id);
              setLastAutoSwitchedProfile(matchingProfile.id);
            }
          } else {
            // Revert to default profile when exiting matched game
            const defaultProf = profiles.find((p) => p.isDefault) || profiles[0];
            if (
              defaultProf &&
              lastAutoSwitchedProfile &&
              selectedProfileId === lastAutoSwitchedProfile &&
              selectedProfileId !== defaultProf.id
            ) {
              setSelectedProfileId(defaultProf.id);
              setLastAutoSwitchedProfile(null);
            }
          }
        }
      } catch (err) {
        consecutiveFailures += 1;
        // If connection fails 3 consecutive times, mark handshake disconnected
        if (consecutiveFailures >= 15 && isMounted) {
          setHandshakeData(null);
        }
      }
      }, 3000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [
    globalSettings.autoGameDetection,
    selectedDevice,
    forwardActive,
    handshakeData,
    profiles,
    selectedProfileId,
    lastAutoSwitchedProfile,
  ]);

  async function handleToggleForward(enable: boolean) {
    if (!selectedDevice) return;
    setForwardLoading(true);
    setForwardMessage(null);
    try {
      if (enable) {
        const result = await invoke<AdbForwardResult>("start_adb_forward", {
          serial: selectedDevice.serial,
          localPort: forwardPort,
          remotePort: forwardPort,
        });
        try {
          await invoke<AdbForwardResult>("start_adb_forward", {
            serial: selectedDevice.serial,
            localPort: 28101,
            remotePort: 28101,
          });
        } catch (_) {}
        setForwardActive(true);
        setForwardMessage(result.message);
      } else {
        const result = await invoke<AdbForwardResult>("stop_adb_forward", {
          serial: selectedDevice.serial,
          localPort: forwardPort,
        });
        try {
          await invoke<AdbForwardResult>("stop_adb_forward", {
            serial: selectedDevice.serial,
            localPort: 28101,
          });
        } catch (_) {}
        setForwardActive(false);
        setForwardMessage(result.message);
        setHandshakeData(null);
      }
    } catch (err) {
      setForwardMessage(`Forward failed: ${String(err)}`);
    } finally {
      setForwardLoading(false);
    }
  }

  async function handleInstallCompanion() {
    if (!selectedDevice) return;
    setCompanionLoading(true);
    setCompanionMessage("Installing companion APK via ADB...");
    try {
      const msg = await invoke<string>("install_companion_apk", {
        serial: selectedDevice.serial,
        apkPath: null,
      });
      setCompanionMessage(`✓ ${msg}`);
    } catch (err) {
      setCompanionMessage(`Installation failed: ${String(err)}`);
    } finally {
      setCompanionLoading(false);
    }
  }

  async function handleLaunchCompanion() {
    if (!selectedDevice) return;
    setCompanionLoading(true);
    setCompanionMessage("Launching companion app on device...");
    try {
      const msg = await invoke<string>("launch_companion_app", {
        serial: selectedDevice.serial,
      });
      setCompanionMessage(`✓ ${msg}`);
    } catch (err) {
      setCompanionMessage(`Launch failed: ${String(err)}`);
    } finally {
      setCompanionLoading(false);
    }
  }

  async function handleTestHandshake() {
    if (!selectedDevice) return;
    setCompanionLoading(true);
    setCompanionMessage("Connecting to companion on 127.0.0.1:28100...");
    try {
      const ack = await invoke<CompanionHandshakeAck>("perform_companion_handshake", {
        localPort: forwardPort,
      });
      setHandshakeData(ack);
      setCompanionMessage(`✓ Handshake verified with companion v${ack.companionVersion} (Protocol v${ack.protocolVersion})`);
    } catch (err) {
      setHandshakeData(null);
      setCompanionMessage(`Handshake failed: ${String(err)}`);
    } finally {
      setCompanionLoading(false);
    }
  }

  const activeProfile =
    profiles.find((profile) => profile.id === selectedProfileId) ?? profiles[0];

  function saveProfile(updatedProfile: ControlProfile) {
    if (!updatedProfile) return;
    setProfiles((current) => {
      const exists = current.some((profile) => profile.id === updatedProfile.id);
      return exists
        ? current.map((profile) =>
            profile.id === updatedProfile.id ? updatedProfile : profile
          )
        : [...current, updatedProfile];
    });
  }

  function createProfile() {
    const newProfile: ControlProfile = {
      id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `New Profile ${profiles.length + 1}`,
      game: "Custom Game",
      preset: "Custom",
      appPackage: "",
      mappings: [],
      updatedAt: new Date().toISOString(),
    };

    setProfiles((current) => [...current, newProfile]);
    setSelectedProfileId(newProfile.id);
    setActiveSection("Gaming");
  }

  function duplicateActiveProfile() {
    if (!activeProfile) return;
    const copy: ControlProfile = {
      ...activeProfile,
      id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `${activeProfile.name} Copy`,
      isDefault: false,
      mappings: activeProfile.mappings.map((mapping) => ({
        ...mapping,
        settings: { ...mapping.settings },
      })),
      updatedAt: new Date().toISOString(),
    };
    setProfiles((current) => [...current, copy]);
    setSelectedProfileId(copy.id);
    setActiveSection("Gaming");
  }

  function renameProfile(id: string, name: string) {
    setProfiles((current) =>
      current.map((profile) =>
        profile.id === id
          ? { ...profile, name, updatedAt: new Date().toISOString() }
          : profile
      )
    );
  }

  async function deleteProfile(id: string) {
    if (profiles.length <= 1) return;
    const ok = await showConfirm("Delete this control scheme? This cannot be undone.");
    if (!ok) return;

    const remaining = profiles.filter((profile) => profile.id !== id);
    setProfiles(remaining);

    if (selectedProfileId === id) {
      setSelectedProfileId(remaining[0].id);
    }
  }

  function updateProfilePackage(id: string, appPackage: string) {
    setProfiles((current) =>
      current.map((profile) =>
        profile.id === id
          ? { ...profile, appPackage, updatedAt: new Date().toISOString() }
          : profile
      )
    );
  }

  function setDefaultProfile(id: string) {
    setProfiles((current) =>
      current.map((profile) => ({
        ...profile,
        isDefault: profile.id === id,
        updatedAt: new Date().toISOString(),
      }))
    );
  }

  // HUD Interaction Controls State for Central Viewport & Toolbar
  const [editMode, setEditMode] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [gridStep, setGridStep] = useState<number>(5);
  const [overlaysVisible, setOverlaysVisible] = useState<boolean>(activeProfile.overlaysVisible ?? true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(activeProfile.overlayOpacity ?? 45);
  const [orientation, setOrientation] = useState<"Portrait" | "Landscape">(activeProfile.orientation || "Portrait");
  const [liveOrientation, setLiveOrientation] = useState<"portrait" | "landscape">(
    (activeProfile.orientation || "Portrait").toLowerCase() as "portrait" | "landscape"
  );
  const [pressedKeys, setPressedKeys] = useState<string[]>([]);

  const [mappings, setMappings] = useState<KeyMapping[]>(activeProfile.mappings);
  const historyRef = useRef<KeyMapping[][]>([activeProfile.mappings]);
  const historyIndexRef = useRef<number>(0);
  const [, forceRender] = useState({});

  useEffect(() => {
    setMappings(activeProfile.mappings);
    setOverlaysVisible(activeProfile.overlaysVisible ?? true);
    setOverlayOpacity(activeProfile.overlayOpacity ?? 45);
    setOrientation(activeProfile.orientation || "Portrait");
    setLiveOrientation(activeProfile.orientation === "Landscape" ? "landscape" : "portrait");
    historyRef.current = [activeProfile.mappings];
    historyIndexRef.current = 0;
    setSelectedId(null);
  }, [activeProfile.id]);

  const canUndo = historyIndexRef.current > 0;
  const canRedo = historyIndexRef.current < historyRef.current.length - 1;

  const pushHistory = useCallback((newMappings: KeyMapping[]) => {
    const upToNow = historyRef.current.slice(0, historyIndexRef.current + 1);
    const next = [...upToNow, newMappings];
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    setMappings(newMappings);
    saveProfile({
      ...activeProfile,
      mappings: newMappings,
      orientation,
      overlayOpacity,
      overlaysVisible,
      updatedAt: new Date().toISOString(),
    });
    forceRender({});
  }, [activeProfile, orientation, overlayOpacity, overlaysVisible]);

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current -= 1;
      const previous = historyRef.current[historyIndexRef.current];
      setMappings(previous);
      saveProfile({
        ...activeProfile,
        mappings: previous,
        orientation,
        overlayOpacity,
        overlaysVisible,
        updatedAt: new Date().toISOString(),
      });
      forceRender({});
    }
  }, [activeProfile, orientation, overlayOpacity, overlaysVisible]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1;
      const next = historyRef.current[historyIndexRef.current];
      setMappings(next);
      saveProfile({
        ...activeProfile,
        mappings: next,
        orientation,
        overlayOpacity,
        overlaysVisible,
        updatedAt: new Date().toISOString(),
      });
      forceRender({});
    }
  }, [activeProfile, orientation, overlayOpacity, overlaysVisible]);

  const getStageTouchPoint = (
    clientX: number,
    clientY: number,
    stage: HTMLElement,
  ): NormalizedTouchPoint | null => {
    const rect = stage.getBoundingClientRect();
    const videoW = streamDims.width > 0 ? streamDims.width : (liveOrientation === "landscape" ? 1920 : 1080);
    const videoH = streamDims.height > 0 ? streamDims.height : (liveOrientation === "landscape" ? 1080 : 1920);
    const rendered = calculateVideoRect(rect.width, rect.height, videoW, videoH, settings.scaleMode);
    const relativeX = clientX - rect.left;
    const relativeY = clientY - rect.top;
    if (!isPointInsideVideo(relativeX, relativeY, rect.width, rect.height, rendered, settings.scaleMode)) {
      return null;
    }
    return {
      x: Math.max(0, Math.min(1, (relativeX - rendered.left) / Math.max(1, rendered.width))),
      y: Math.max(0, Math.min(1, (relativeY - rendered.top) / Math.max(1, rendered.height))),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode || controlMode !== "normal" || e.button !== 0 || e.isPrimary === false) return;
    if (
      relativeNav.getState() !== "OFF" ||
      (typeof document !== "undefined" && document.pointerLockElement !== null) ||
      performance.now() - relativeNav.getLastTransitionTime() < 400
    ) {
      e.preventDefault();
      return;
    }
    const point = getStageTouchPoint(e.clientX, e.clientY, e.currentTarget);
    if (!point) return;
    mouseTouch.begin(e.pointerId, e.clientX, e.clientY, point);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (controlMode !== "normal" || editMode) return;
    const point = getStageTouchPoint(e.clientX, e.clientY, e.currentTarget);
    if (point) mouseTouch.move(e.pointerId, e.clientX, e.clientY, point);
  };

  const handleStagePointerCancel = (_e: React.PointerEvent<HTMLDivElement>) => {
    if (controlMode === "normal") void mouseTouch.cancel();
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (controlMode !== "normal" || editMode) return;
    const point = getStageTouchPoint(e.clientX, e.clientY, e.currentTarget);
    if (!point) return;
    e.preventDefault();
    void mouseTouch.scroll(point, e.deltaX, e.deltaY);
  };

  // A short left click remains a tap; a held movement becomes a drag.
  const handleStagePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    const point = getStageTouchPoint(e.clientX, e.clientY, e.currentTarget);
    const wasDrag = controlMode === "normal"
      ? await mouseTouch.end(e.pointerId, point ?? undefined)
      : false;
    if (wasDrag) return;

    if (editMode) return;
    // CRITICAL (Phantom Touch Audit): Prevent synthetic pointerup/center taps during pointer lock and lock transitions
    if (relativeNav.getState() !== "OFF") return;
    if (typeof document !== "undefined" && document.pointerLockElement !== null) return;
    if (performance.now() - relativeNav.getLastTransitionTime() < 400) return;
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const physicalW = streamDims.width > 0 ? streamDims.width : (liveOrientation === "landscape" ? 2400 : 1080);
    const physicalH = streamDims.height > 0 ? streamDims.height : (liveOrientation === "landscape" ? 1080 : 2400);
    const videoW = streamDims.width > 0 ? streamDims.width : (liveOrientation === "landscape" ? 1920 : 1080);
    const videoH = streamDims.height > 0 ? streamDims.height : (liveOrientation === "landscape" ? 1080 : 1920);

    await clickEngine.handleLeftClick(
      e.clientX,
      e.clientY,
      rect,
      videoW,
      videoH,
      physicalW,
      physicalH,
      liveOrientation === "landscape",
      e.button
    );
  };

  useEffect(() => {
    if (controlMode !== "normal" || editMode || activeTab === "home") {
      void mouseTouch.cancel();
    }
    return () => {
      void mouseTouch.cancel();
    };
  }, [controlMode, editMode, activeTab, mouseTouch]);

  // Fullscreen Stage pointer down - strictly isolated:
  // Mouse clicks NEVER activate, deactivate, or toggle Free Look (F1 only)
  const handleFullscreenStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) return;
    if (
      relativeNav.getState() !== "OFF" ||
      (typeof document !== "undefined" && document.pointerLockElement !== null) ||
      performance.now() - relativeNav.getLastTransitionTime() < 400
    ) {
      e.preventDefault();
      return;
    }
  };

  // BlueStacks-style key mapping is active only in Gaming mode.
  useEffect(() => {
    if (editMode || activeTab === "home" || controlMode !== "gaming") return;

    const joystickControllers = new Map<number, JoystickController>();
    const getJoystickController = (mapping: KeyMapping) => {
      let controller = joystickControllers.get(mapping.id);
      if (!controller) {
        controller = new JoystickController();
        joystickControllers.set(mapping.id, controller);
      }
      return controller;
    };
    const getJoystickGeometry = (mapping: KeyMapping): JoystickGeometry => ({
      x: Math.max(0.01, Math.min(0.99, mapping.x / 100)),
      y: Math.max(0.01, Math.min(0.99, mapping.y / 100)),
      radius: Math.max(0.03, Math.min(0.22,
        ((Number(mapping.size) || 80) / 1000) *
        ((Number(mapping.settings?.radius) || 72) / 72)
      )),
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable)
      ) {
        return;
      }

      if (e.repeat) return;
      const keyUpper = e.key.toUpperCase();
      const normKey =
        e.code === "Space" ? "SPACE" :
        e.code === "Tab" ? "TAB" :
        e.code === "Escape" ? "ESC" :
        e.code === "Enter" ? "ENTER" :
        e.code === "Backspace" ? "BACKSPACE" :
        e.code.startsWith("Shift") ? "SHIFT" :
        e.code === "ArrowUp" ? "UP" :
        e.code === "ArrowDown" ? "DOWN" :
        e.code === "ArrowLeft" ? "LEFT" :
        e.code === "ArrowRight" ? "RIGHT" :
        keyUpper;

      const matched = mappings.filter((m) => {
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
            getJoystickController(m).handleKeyDown(normKey, getJoystickGeometry(m));
          }
        });
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const keyUpper = e.key.toUpperCase();
      const normKey =
        e.code === "Space" ? "SPACE" :
        e.code === "Tab" ? "TAB" :
        e.code === "Escape" ? "ESC" :
        e.code === "Enter" ? "ENTER" :
        e.code === "Backspace" ? "BACKSPACE" :
        e.code.startsWith("Shift") ? "SHIFT" :
        e.code === "ArrowUp" ? "UP" :
        e.code === "ArrowDown" ? "DOWN" :
        e.code === "ArrowLeft" ? "LEFT" :
        e.code === "ArrowRight" ? "RIGHT" :
        keyUpper;

      mappings.forEach((mapping) => {
        if (mapping.kind === "dpad" || mapping.kind === "joystick") {
          joystickControllers.get(mapping.id)?.handleKeyUp(normKey, getJoystickGeometry(mapping));
        }
      });
      setPressedKeys((prev) => prev.filter((k) => k !== normKey && k !== keyUpper));
    };

    const handleClear = () => {
      joystickControllers.forEach((controller) => controller.releaseAll());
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
    };
  }, [editMode, activeTab, mappings, controlMode]);

  // Normal Phone mode: send standard laptop typing/navigation keys to Android.
  useEffect(() => {
    if (controlMode !== "normal" || activeTab === "home" || !selectedDevice) return;

    const specialKeyCodes: Record<string, number> = {
      Enter: 66,
      Backspace: 67,
      Tab: 61,
      Escape: 111,
      ArrowUp: 19,
      ArrowDown: 20,
      ArrowLeft: 21,
      ArrowRight: 22,
      Delete: 112,
      Home: 122,
      End: 123,
      PageUp: 92,
      PageDown: 93,
    };

    const handleNormalKeyDown = (event: KeyboardEvent) => {
      const activeElement = document.activeElement;
      if (
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement ||
        (activeElement instanceof HTMLElement && activeElement.isContentEditable) ||
        event.ctrlKey || event.altKey || event.metaKey
      ) {
        return;
      }

      if (event.key.length === 1 && /^[A-Za-z0-9 ]$/.test(event.key)) {
        event.preventDefault();
        const text = event.key;
        const serial = selectedDevice.serial;
        const next = normalKeyboardQueueRef.current
          .catch(() => undefined)
          .then(() => invoke("send_input_text", { text, serial }).then(() => undefined));
        normalKeyboardQueueRef.current = next.catch((error: unknown) => {
          console.warn("Could not send text to Android:", error);
        });
        return;
      }

      const keyCode = specialKeyCodes[event.key];
      if (keyCode === undefined || event.repeat) return;
      event.preventDefault();
      invoke("send_input_key", { keyCode }).catch((error) => {
        console.warn("Could not send Android navigation key:", error);
      });
    };

    window.addEventListener("keydown", handleNormalKeyDown);
    return () => window.removeEventListener("keydown", handleNormalKeyDown);
  }, [controlMode, activeTab, selectedDevice?.serial]);

  const handleAddTool = (tool: HudTool) => {
    const newId = Math.max(0, ...mappings.map((m) => m.id)) + 1;
    const newMapping: KeyMapping = {
      id: newId,
      kind: tool.kind,
      key: tool.defaultKey,
      action: tool.defaultAction,
      x: 50,
      y: 50,
      size: tool.defaultSize,
      opacity: 85,
      settings: defaultSettings(tool.kind),
      gamepadButton: "A",
    };
    pushHistory([...mappings, newMapping]);
    setSelectedId(newId);
  };

  const handleDeleteMapping = (id: number) => {
    const next = mappings.filter((m) => m.id !== id);
    pushHistory(next);
    if (selectedId === id) setSelectedId(null);
  };

  const handleDuplicateMapping = (id: number) => {
    const target = mappings.find((m) => m.id === id);
    if (!target) return;
    const newId = Math.max(0, ...mappings.map((m) => m.id)) + 1;
    const clone: KeyMapping = {
      ...target,
      id: newId,
      x: Math.min(94, target.x + 3),
      y: Math.min(94, target.y + 3),
      action: `${target.action} (Copy)`,
    };
    pushHistory([...mappings, clone]);
    setSelectedId(newId);
  };

  const handleUpdateMapping = (id: number, changes: Partial<KeyMapping>) => {
    const next = mappings.map((m) => (m.id === id ? { ...m, ...changes } : m));
    setMappings(next);
  };

  const handleCommitChange = () => {
    pushHistory(mappings);
  };

  const handleSaveProfile = () => {
    saveProfile({
      ...activeProfile,
      mappings,
      orientation,
      overlayOpacity,
      overlaysVisible,
      updatedAt: new Date().toISOString(),
    });
    showAlert("Profile configuration saved successfully.");
  };

  const handleResetProfile = () => {
    const def = createSampleProfiles().find((p) => p.id === activeProfile.id) || createDefaultProfile();
    pushHistory(def.mappings);
    setOrientation(def.orientation || "Portrait");
    setLiveOrientation(def.orientation === "Landscape" ? "landscape" : "portrait");
    setOverlayOpacity(def.overlayOpacity ?? 45);
    setOverlaysVisible(def.overlaysVisible ?? true);
    showAlert("Layout reset to default configuration.");
  };

  const handleExportProfile = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(activeProfile, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `${activeProfile.name.toLowerCase().replace(/\s+/g, "_")}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportProfile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (parsed && Array.isArray(parsed.mappings)) {
          const importedMappings = parsed.mappings
            .map((m: any, idx: number) => normalizeMapping(m, idx))
            .filter((m: any): m is KeyMapping => m !== null);
          pushHistory(importedMappings);
          showAlert(`Successfully imported ${importedMappings.length} interaction controls.`);
        }
      } catch (err) {
        showAlert(`Failed to import profile: ${err}`);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleToggleOrientation = (orient: "Portrait" | "Landscape") => {
    setOrientation(orient);
    setLiveOrientation(orient === "Landscape" ? "landscape" : "portrait");
    saveProfile({
      ...activeProfile,
      orientation: orient,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <DialogContext.Provider value={{ showAlert, showConfirm, showPrompt }}>
      <main className="uni-desktop-app">
        {/* ═══════════════════════════════════════════════
            ZONE A: TOP WINDOW BAR
            ═══════════════════════════════════════════════ */}
        <header className="uni-zone-topbar" data-tauri-drag-region>
          <div className="uni-topbar-left">
            <div className="uni-topbar-brand" onClick={() => setActiveTab("home")}>
              <div className="uni-brand-badge">
                <Smartphone size={15} />
              </div>
              <span>UNI MOBILE</span>
            </div>

            <div className="uni-topbar-tabs">
              <button
                className={`uni-tab-btn ${activeTab === "home" ? "active" : ""}`}
                onClick={() => setActiveTab("home")}
              >
                <Home size={13} />
                <span>Home</span>
              </button>

              {/* Connected Android Device Tabs */}
              {devices.map((dev) => (
                <button
                  key={dev.serial}
                  className={`uni-tab-btn ${activeTab === dev.serial || (activeTab === "mirror" && selectedDevice?.serial === dev.serial) ? "active" : ""}`}
                  onClick={() => {
                    setSelectedDevice(dev);
                    setActiveTab(dev.serial);
                  }}
                >
                  <Smartphone size={13} color={dev.authorized ? "#25B879" : "#E9A23B"} />
                  <span>{dev.model || dev.serial}</span>
                </button>
              ))}

              {/* If no device in devices list yet, show selectedDevice or Mirroring tab */}
              {devices.length === 0 && selectedDevice && (
                <button
                  className={`uni-tab-btn ${activeTab !== "home" ? "active" : ""}`}
                  onClick={() => setActiveTab(selectedDevice.serial)}
                >
                  <Smartphone size={13} color={selectedDevice.authorized ? "#25B879" : "#E9A23B"} />
                  <span>{selectedDevice.model || selectedDevice.serial}</span>
                </button>
              )}

              {/* Running Application Tab (when foreground game/app detected) */}
              {detectedApp && detectedApp !== "unknown" && detectedApp !== "com.unicontrols.companion" && (
                <div
                  className="uni-tab-btn active"
                  style={{
                    backgroundColor: "rgba(77, 141, 255, 0.15)",
                    borderColor: "#4D8DFF",
                    color: "#4D8DFF",
                  }}
                  title={`Active Foreground Application: ${detectedApp}`}
                >
                  <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#25B879" }} />
                  <span>{detectedApp.split(".").pop() || detectedApp}</span>
                </div>
              )}

              {/* Add / Rescan Devices Tab Button */}
              <button
                className="uni-tab-add-btn"
                onClick={refreshDevices}
                title="Scan / Refresh Connected Android Devices"
              >
                <Plus size={13} />
              </button>
            </div>
          </div>

          <div className="uni-topbar-right">
            {/* Live FPS Telemetry */}
            <div className="uni-topbar-stat">
              <span>Decode: {measuredFps || 60} FPS</span>
              <span style={{ color: "#303949" }}>|</span>
              <span>{detectedHz} Hz</span>
            </div>

            {/* USB Connection Indicator */}
            <div className={`uni-topbar-conn ${selectedDevice ? "connected" : "disconnected"}`}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: selectedDevice ? "#25B879" : "#EF5350" }} />
              <span>{selectedDevice ? "USB Connected" : "No Device"}</span>
            </div>

            {/* Window Controls */}
            <div className="uni-window-controls">
              <button className="uni-win-btn" onClick={handleMinimize} title="Minimize">
                <Minus size={13} />
              </button>
              <button className="uni-win-btn" onClick={handleMaximize} title="Maximize">
                <Square size={11} />
              </button>
              <button className="uni-win-btn close" onClick={handleClose} title="Close">
                <X size={13} />
              </button>
            </div>
          </div>
        </header>

        {/* ═══════════════════════════════════════════════
            ZONE B: CENTRAL ANDROID VIEWPORT & ZONE C: TOOLBAR
            ═══════════════════════════════════════════════ */}
        <section className="uni-zone-viewport">
          {activeTab === "home" ? (
            /* Home / Dashboard View */
            <div className="uni-viewport-content" style={{ overflowY: "auto", padding: "20px" }}>
              {activeSection === "Dashboard" && (
                <DashboardPage
                  onNavigate={(sec) => {
                    if (sec === "Mirroring" || sec === "Gaming") {
                      setActiveTab(selectedDevice?.serial || "mirror");
                    } else {
                      setActiveSection(sec);
                    }
                  }}
                  onOpenOnboarding={() => setShowOnboarding(true)}
                  selectedDevice={selectedDevice}
                  forwardActive={forwardActive}
                  handshakeData={handshakeData}
                  activeProfileName={activeProfile.name}
                  detectedApp={detectedApp}
                />
              )}
              {activeSection === "My Device" && (
                <div>
                  <div style={{ marginBottom: "16px" }}>
                    <button
                      type="button"
                      className="uni-secondary-btn"
                      onClick={() => setActiveSection("Dashboard")}
                      style={{ fontSize: "12px", padding: "4px 10px" }}
                    >
                      ← Back to Dashboard
                    </button>
                  </div>
                  <DevicePage
                    connection={connection}
                    setConnection={setConnection}
                    selectedDevice={selectedDevice}
                    onSelectDevice={setSelectedDevice}
                    onDisconnectDevice={() => setSelectedDevice(null)}
                    forwardActive={forwardActive}
                    forwardPort={forwardPort}
                    onToggleForward={handleToggleForward}
                    forwardLoading={forwardLoading}
                    forwardMessage={forwardMessage}
                    handshakeData={handshakeData}
                    onInstallCompanion={handleInstallCompanion}
                    onLaunchCompanion={handleLaunchCompanion}
                    onTestHandshake={handleTestHandshake}
                    companionLoading={companionLoading}
                    companionMessage={companionMessage}
                  />
                </div>
              )}
              {activeSection === "Profiles" && (
                <div>
                  <div style={{ marginBottom: "16px" }}>
                    <button
                      type="button"
                      className="uni-secondary-btn"
                      onClick={() => setActiveSection("Dashboard")}
                      style={{ fontSize: "12px", padding: "4px 10px" }}
                    >
                      ← Back to Dashboard
                    </button>
                  </div>
                  <ProfilesPage
                    profiles={profiles}
                    selectedProfileId={selectedProfileId}
                    onSelectProfile={setSelectedProfileId}
                    onCreateProfile={createProfile}
                    onDeleteProfile={deleteProfile}
                    onRenameProfile={renameProfile}
                    onUpdateProfilePackage={updateProfilePackage}
                    onSetDefaultProfile={setDefaultProfile}
                  />
                </div>
              )}
              {activeSection === "Settings" && (
                <div>
                  <div style={{ marginBottom: "16px" }}>
                    <button
                      type="button"
                      className="uni-secondary-btn"
                      onClick={() => setActiveSection("Dashboard")}
                      style={{ fontSize: "12px", padding: "4px 10px" }}
                    >
                      ← Back to Dashboard
                    </button>
                  </div>
                  <SettingsPage
                    onOpenOnboarding={() => setShowOnboarding(true)}
                    handshakeData={handshakeData}
                  />
                </div>
              )}
            </div>
          ) : (
            /* Central Android Mirroring Viewport (Primary Focus) */
            <div className="uni-viewport-content">
              {/* Floating Stream Telemetry Badge */}
              <div className="uni-viewport-telemetry">
                <span style={{ color: "#25B879" }}>● Physical Stream</span>
                <span>Decode: {measuredFps || 60} FPS</span>
                <span>Render: {renderFps || detectedHz} FPS ({detectedHz} Hz)</span>
                <span>Capture: 60 FPS</span>
                {diagnostics.latencyMs !== null && (
                  <span style={{ color: "#4D8DFF" }}>{diagnostics.latencyMs}ms Tap</span>
                )}
              </div>

              {/* Floating Quick Action Bar */}
              <div className="uni-viewport-quickbar">
                <button
                  className={`uni-quickbar-btn ${controlMode === "gaming" ? "active" : ""}`}
                  onClick={() => setControlMode((mode) => mode === "normal" ? "gaming" : "normal")}
                  title={controlMode === "normal" ? "Switch to BlueStacks-style Gaming controls" : "Switch to normal phone mouse and keyboard controls"}
                >
                  {controlMode === "normal" ? "Normal Phone Mode" : "Gaming Mode"}
                </button>
                <button
                  className="uni-quickbar-btn"
                  onClick={() =>
                    updateSetting(
                      "scaleMode",
                      settings.scaleMode === "fit" ? "fill" : settings.scaleMode === "fill" ? "stretch" : "fit"
                    )
                  }
                  title="Toggle Display Scaling"
                >
                  Scale: {settings.scaleMode.toUpperCase()}
                </button>

                <button
                  className={`uni-quickbar-btn ${editMode ? "active" : ""}`}
                  onClick={() => setEditMode((m) => !m)}
                  title="Toggle HUD Edit Mode"
                >
                  <SlidersHorizontal size={13} />
                  {editMode ? "Done Editing" : "Edit HUD"}
                </button>

                <button
                  className="uni-quickbar-btn"
                  onClick={() => setGamingFullscreen(true)}
                  title="Fullscreen (F11)"
                >
                  <Maximize2 size={13} /> Fullscreen
                </button>
              </div>

              {/* Central Viewport Stage */}
              <div
                tabIndex={0}
                className="uni-viewport-stage"
                style={{
                  cursor: editMode ? "default" : settings.mouseInputEnabled ? "crosshair" : "default",
                  touchAction: "none",
                }}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerCancel={handleStagePointerCancel}
                onWheel={handleStageWheel}
                onContextMenu={(e) => e.preventDefault()}
              >
                <LiveMirrorCanvas
                  isMirroring={true}
                  scaleMode={settings.scaleMode}
                  disableInput={true}
                  onOrientationChange={(newOrient, dims) => {
                    setLiveOrientation(newOrient);
                    if (dims.width > 0 && dims.height > 0) {
                      setStreamDims(dims);
                    }
                  }}
                  onVideoRectChange={setVideoRect}
                  onMeasuredFpsUpdate={setMeasuredFps}
                  style={{ width: "100%", height: "100%", borderRadius: 0 }}
                />

                {/* HUD Interaction Overlay */}
                <HudOverlayView
                  videoRect={videoRect}
                  mappings={mappings}
                  selectedId={selectedId}
                  editMode={editMode}
                  overlaysVisible={overlaysVisible}
                  showLabels={showLabels}
                  overlayOpacity={overlayOpacity}
                  showGrid={showGrid}
                  snapToGrid={snapToGrid}
                  gridStep={gridStep}
                  pressedKeys={pressedKeys}
                  onSelectMapping={setSelectedId}
                  onUpdateMapping={handleUpdateMapping}
                  onCommitChange={handleCommitChange}
                />
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════
              ZONE C: DOCKABLE SIDE TOOLBAR (7 Sections)
              ═══════════════════════════════════════════════ */}
          <EmulatorToolbar
            isOpen={toolbarOpen}
            activeSection={activeToolbarSection}
            onSelectSection={handleSelectToolbarSection}
            selectedDevice={selectedDevice}
            activeProfile={activeProfile}
            mappings={mappings}
            selectedId={selectedId}
            editMode={editMode}
            onToggleEditMode={() => setEditMode((m) => !m)}
            onSelectMapping={setSelectedId}
            onAddTool={handleAddTool}
            onUpdateMapping={handleUpdateMapping}
            onDeleteMapping={handleDeleteMapping}
            onDuplicateMapping={handleDuplicateMapping}
            showGrid={showGrid}
            onToggleGrid={setShowGrid}
            snapToGrid={snapToGrid}
            onToggleSnap={setSnapToGrid}
            gridStep={gridStep}
            onChangeGridStep={setGridStep}
            overlaysVisible={overlaysVisible}
            onToggleOverlaysVisible={setOverlaysVisible}
            showLabels={showLabels}
            onToggleShowLabels={setShowLabels}
            overlayOpacity={overlayOpacity}
            onChangeOpacity={setOverlayOpacity}
            orientation={orientation}
            onToggleOrientation={handleToggleOrientation}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            undoCount={historyIndexRef.current}
            redoCount={Math.max(0, historyRef.current.length - 1 - historyIndexRef.current)}
            profiles={profiles}
            selectedProfileId={selectedProfileId}
            onSelectProfile={setSelectedProfileId}
            onSaveProfile={handleSaveProfile}
            onDuplicateProfile={duplicateActiveProfile}
            onResetProfile={handleResetProfile}
            onExportProfile={handleExportProfile}
            onImportProfile={handleImportProfile}
            scaleMode={settings.scaleMode}
            onChangeScaleMode={(mode) => updateSetting("scaleMode", mode)}
            streamDims={streamDims}
            measuredFps={measuredFps}
            renderFps={renderFps}
            detectedHz={detectedHz}
            diagnostics={diagnostics}
            onResetSettings={handleResetSettings}
            showAlert={showAlert}
            freeLookSettings={relativeNavSettings}
            freeLookDiag={relativeNavDiag}
            onUpdateFreeLookSettings={(upd) => {
              const fresh = relativeNav.updateSettings(upd);
              setRelativeNavSettings(fresh);
            }}
            onResetFreeLookSettings={() => {
              const fresh = relativeNav.resetSettings();
              setRelativeNavSettings(fresh);
            }}
            isFullscreen={gamingFullscreen}
          />
        </section>

        {/* Fullscreen Overlay Mode when F11 active */}
        {gamingFullscreen && (
          <div className="gf-fullscreen-root">
            <div className="gf-main-area">
              <div
                style={{
                  position: "absolute",
                  top: 16,
                  right: 48,
                  zIndex: 10000,
                  display: "flex",
                  gap: 8,
                  backgroundColor: "rgba(25, 30, 39, 0.95)",
                  padding: "6px 14px",
                  borderRadius: "8px",
                  border: "1px solid #303949",
                  alignItems: "center",
                }}
              >
                <span style={{ color: "#4D8DFF", fontSize: "11px", fontFamily: "monospace" }}>
                  Decode: {measuredFps || 60} FPS | Render: {renderFps || detectedHz} FPS ({detectedHz} Hz)
                </span>
                <button
                  className="uni-secondary-btn"
                  style={{ fontSize: "11px", padding: "4px 8px" }}
                  onClick={() =>
                    updateSetting(
                      "scaleMode",
                      settings.scaleMode === "fit" ? "fill" : settings.scaleMode === "fill" ? "stretch" : "fit"
                    )
                  }
                >
                  Scale: {settings.scaleMode.toUpperCase()}
                </button>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "3px 8px",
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
                </div>
                <button
                  className="uni-secondary-btn"
                  style={{
                    fontSize: "11px",
                    padding: "4px 8px",
                    backgroundColor: editMode ? "rgba(37, 184, 121, 0.2)" : undefined,
                    color: editMode ? "#25B879" : undefined,
                  }}
                  onClick={() => setEditMode((m) => !m)}
                >
                  {editMode ? "Done Editing" : "Edit HUD"}
                </button>
                <button
                  className="uni-primary-btn"
                  style={{ fontSize: "11px", padding: "4px 10px" }}
                  onClick={() => setGamingFullscreen(false)}
                >
                  <Minimize2 size={13} /> Exit (Esc)
                </button>
              </div>

              <div
                tabIndex={0}
                ref={fullscreenStageRef}
                className="emulator-game-stage bs-game-stage"
                style={{
                  position: "relative",
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: relativeNavDiag.isLocked ? "none" : (editMode ? "default" : settings.mouseInputEnabled ? "crosshair" : "default"),
                }}
                onPointerDown={(e) => {
                  handleFullscreenStagePointerDown(e);
                  if (!e.defaultPrevented) handleStagePointerDown(e);
                }}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerCancel={handleStagePointerCancel}
                onWheel={handleStageWheel}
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
                    fontFamily: "Open Sans, sans-serif",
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
                    [{relativeNavSettings.activationKey.toUpperCase()}]
                  </span>
                </div>
                <LiveMirrorCanvas
                  isMirroring={true}
                  scaleMode={settings.scaleMode}
                  disableInput={true}
                  onOrientationChange={(newOrient, dims) => {
                    setLiveOrientation(newOrient);
                    if (dims.width > 0 && dims.height > 0) {
                      setStreamDims(dims);
                    }
                  }}
                  onVideoRectChange={setVideoRect}
                  onMeasuredFpsUpdate={setMeasuredFps}
                  style={{ width: "100%", height: "100%", borderRadius: 0 }}
                />

                <HudOverlayView
                  videoRect={videoRect}
                  mappings={mappings}
                  selectedId={selectedId}
                  editMode={editMode}
                  overlaysVisible={overlaysVisible}
                  showLabels={showLabels}
                  overlayOpacity={overlayOpacity}
                  showGrid={showGrid}
                  snapToGrid={snapToGrid}
                  gridStep={gridStep}
                  pressedKeys={pressedKeys}
                  onSelectMapping={setSelectedId}
                  onUpdateMapping={handleUpdateMapping}
                  onCommitChange={handleCommitChange}
                />
              </div>
            </div>
          </div>
        )}

        <OnboardingModal
          isOpen={showOnboarding}
          onClose={() => setShowOnboarding(false)}
          selectedDevice={selectedDevice}
          onNavigate={(sec) => {
            if (sec === "Mirroring" || sec === "Gaming") {
              setActiveTab(selectedDevice?.serial || "mirror");
            } else {
              setActiveSection(sec);
            }
          }}
        />
      </main>

      {/* Safe Dialog Modal */}
      {dialogState && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={dismissDialog}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 999999,
            padding: "16px",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "#202735",
              color: "#F3F5F8",
              border: "1px solid #303949",
              borderRadius: "8px",
              padding: "20px",
              maxWidth: "420px",
              width: "100%",
              boxShadow: "0 10px 30px rgba(0, 0, 0, 0.6)",
            }}
          >
            <p style={{ margin: "0 0 16px 0", fontSize: "13px", lineHeight: 1.5 }}>
              {dialogState.message}
            </p>
            {dialogState.kind === "prompt" && (
              <input
                type="text"
                value={promptValue}
                onChange={(e) => setPromptValue(e.target.value)}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    dialogState.resolve(promptValue);
                    setDialogState(null);
                  }
                }}
                className="uni-input-field"
                style={{ marginBottom: "16px" }}
              />
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              {dialogState.kind !== "alert" && (
                <button
                  type="button"
                  className="uni-secondary-btn"
                  onClick={dismissDialog}
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                className="uni-primary-btn"
                autoFocus={dialogState.kind !== "prompt"}
                onClick={() => {
                  if (dialogState.kind === "alert") {
                    // alert resolved
                  } else if (dialogState.kind === "confirm") {
                    dialogState.resolve(true);
                  } else if (dialogState.kind === "prompt") {
                    dialogState.resolve(promptValue);
                  }
                  setDialogState(null);
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
}

export default App;
