/**
 * Input Engine for UNI Controls
 * 
 * Basic input dispatch for keyboard and mouse clicks.
 */

import { invoke } from "@tauri-apps/api/core";

export type InputMode = "play" | "edit";

export interface InputEngineConfig {
  getMode: () => InputMode;
  onLatencyUpdate?: (latencyMs: number) => void;
  onError?: (err: unknown) => void;
}

export class InputEngine {
  private config: InputEngineConfig;

  constructor(config: InputEngineConfig) {
    this.config = config;
  }

  public updateConfig(config: Partial<InputEngineConfig>) {
    this.config = { ...this.config, ...config };
  }

  public static normalizeKey(rawKey: string): string {
    const keyMap: Record<string, string> = {
      " ": "SPACE",
      ArrowUp: "UP",
      ArrowDown: "DOWN",
      ArrowLeft: "LEFT",
      ArrowRight: "RIGHT",
      Control: "CTRL",
      Shift: "SHIFT",
      Alt: "ALT",
      Escape: "ESC",
      Enter: "ENTER",
      Tab: "TAB",
      Backspace: "BACKSPACE",
    };
    return keyMap[rawKey] || rawKey.toUpperCase();
  }

  /**
   * Dispatches a single tap to the Android device (Left or Right Click)
   */
  public async dispatchTap(normX: number, normY: number, durationMs: number = 40): Promise<void> {
    if (this.config.getMode() === "edit") return;
    const t0 = performance.now();
    try {
      await invoke("send_input_tap", { x: normX, y: normY, duration: durationMs });
      this.config.onLatencyUpdate?.(Math.max(2, Math.round(performance.now() - t0)));
    } catch (err) {
      this.config.onError?.(err);
    }
  }

  public releaseAll(): void {
    // No-op for basic click mode
  }
}
