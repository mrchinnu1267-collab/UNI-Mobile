/**
 * Held-touch controller for Android movement controls.
 *
 * Uses one continuous touch lifecycle:
 *   DOWN at the control origin -> MOVE while direction changes -> UP on release.
 *
 * All commands are serialized so a delayed DOWN/MOVE cannot arrive after UP.
 * The companion transport can preserve a held touch. The ADB fallback is best-effort
 * and must not be treated as a multi-pointer transport.
 */
import { invoke } from "@tauri-apps/api/core";

export type JoystickLifecycleState = "IDLE" | "PRESSED" | "MOVING" | "RELEASED";

export interface JoystickGeometry {
  x: number;
  y: number;
  radius: number;
}

type Point = { x: number; y: number };

const MOVE_KEYS = new Set(["W", "A", "S", "D", "UP", "DOWN", "LEFT", "RIGHT"]);

export class JoystickController {
  private state: JoystickLifecycleState = "IDLE";
  private sessionId = 0;
  private activeKeys = new Set<string>();
  private pointerDown = false;
  private pointerVector = { dx: 0, dy: 0 };
  private touchActive = false;
  private lastPoint: Point = { x: 0.5, y: 0.5 };
  private commandQueue: Promise<void> = Promise.resolve();
  private onLatencyUpdate?: (latencyMs: number) => void;
  private onStateChange?: (state: JoystickLifecycleState) => void;

  constructor(callbacks?: {
    onLatencyUpdate?: (latencyMs: number) => void;
    onStateChange?: (state: JoystickLifecycleState) => void;
  }) {
    this.onLatencyUpdate = callbacks?.onLatencyUpdate;
    this.onStateChange = callbacks?.onStateChange;
  }

  public getState(): JoystickLifecycleState {
    return this.state;
  }

  public isMoving(): boolean {
    return this.state === "MOVING";
  }

  private setState(next: JoystickLifecycleState): void {
    if (this.state === next) return;
    this.state = next;
    this.onStateChange?.(next);
  }

  private enqueue(
    command: "send_input_touch_down" | "send_input_touch_move" | "send_input_touch_up",
    point: Point,
    session: number,
    allowAfterRelease = false,
  ): void {
    const startedAt = performance.now();
    const next = this.commandQueue.catch(() => undefined).then(async () => {
      if (!allowAfterRelease && session !== this.sessionId) return;
      await invoke(command, { x: point.x, y: point.y });
      if (command !== "send_input_touch_up" && session === this.sessionId) {
        this.onLatencyUpdate?.(Math.max(1, Math.round(performance.now() - startedAt)));
      }
    });
    this.commandQueue = next.catch((error: unknown) => {
      console.warn("Held-touch command failed:", error);
      if (!allowAfterRelease && session === this.sessionId) {
        this.release();
      }
    });
  }

  private ensureTouchDown(geometry: JoystickGeometry, session: number): void {
    if (this.touchActive) return;
    this.lastPoint = { x: geometry.x, y: geometry.y };
    this.touchActive = true;
    this.enqueue("send_input_touch_down", this.lastPoint, session);
  }

  public handleKeyDown(key: string, geometry: JoystickGeometry): void {
    const normalized = key.toUpperCase();
    if (!MOVE_KEYS.has(normalized)) return;
    const wasIdle = this.state === "IDLE";
    this.activeKeys.add(normalized);
    if (wasIdle) {
      this.sessionId += 1;
      this.setState("PRESSED");
    }
    this.startOrUpdateMovement(geometry);
  }

  public handleKeyUp(key: string, geometry: JoystickGeometry): void {
    this.activeKeys.delete(key.toUpperCase());
    if (this.activeKeys.size === 0 && !this.pointerDown) {
      this.release();
      return;
    }
    this.startOrUpdateMovement(geometry);
  }

  public handlePointerDown(normX: number, normY: number, geometry: JoystickGeometry): void {
    if (this.state === "IDLE") {
      this.sessionId += 1;
      this.setState("PRESSED");
    }
    this.pointerDown = true;
    this.updatePointerVector(normX, normY, geometry);
    this.startOrUpdateMovement(geometry);
  }

  public handlePointerMove(normX: number, normY: number, geometry: JoystickGeometry): void {
    if (!this.pointerDown) return;
    this.updatePointerVector(normX, normY, geometry);
    this.startOrUpdateMovement(geometry);
  }

  public handlePointerUp(geometry: JoystickGeometry): void {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    this.pointerVector = { dx: 0, dy: 0 };
    if (this.activeKeys.size === 0) {
      this.release();
    } else {
      this.startOrUpdateMovement(geometry);
    }
  }

  private updatePointerVector(normX: number, normY: number, geometry: JoystickGeometry): void {
    this.pointerVector = { dx: normX - geometry.x, dy: normY - geometry.y };
  }

  private getCurrentVector(): { dx: number; dy: number } {
    let dx = 0;
    let dy = 0;
    if (this.activeKeys.has("W") || this.activeKeys.has("UP")) dy -= 1;
    if (this.activeKeys.has("S") || this.activeKeys.has("DOWN")) dy += 1;
    if (this.activeKeys.has("A") || this.activeKeys.has("LEFT")) dx -= 1;
    if (this.activeKeys.has("D") || this.activeKeys.has("RIGHT")) dx += 1;
    if (this.pointerDown) {
      dx = this.pointerVector.dx;
      dy = this.pointerVector.dy;
    }
    return { dx, dy };
  }

  private startOrUpdateMovement(geometry: JoystickGeometry): void {
    const session = this.sessionId;
    this.ensureTouchDown(geometry, session);

    const { dx, dy } = this.getCurrentVector();
    const length = Math.hypot(dx, dy);
    if (length < 0.005) {
      this.setState("PRESSED");
      return;
    }

    const radius = Math.max(0.01, Math.min(0.25, geometry.radius));
    const intensity = this.pointerDown ? Math.min(1, length / radius) : 1;
    const target = {
      x: Math.max(0.01, Math.min(0.99, geometry.x + (dx / length) * radius * intensity)),
      y: Math.max(0.01, Math.min(0.99, geometry.y + (dy / length) * radius * intensity)),
    };

    this.lastPoint = target;
    this.setState("MOVING");
    this.enqueue("send_input_touch_move", target, session);
  }

  /** Release the active touch and cancel any queued movement from its session. */
  public release(): void {
    const hadTouch = this.touchActive;
    const releasePoint = this.lastPoint;
    this.sessionId += 1;
    this.activeKeys.clear();
    this.pointerDown = false;
    this.pointerVector = { dx: 0, dy: 0 };
    this.touchActive = false;
    this.setState("RELEASED");
    if (hadTouch) {
      this.enqueue("send_input_touch_up", releasePoint, this.sessionId, true);
    }
    this.setState("IDLE");
  }

  public releaseAll(): void {
    this.release();
  }

  public destroy(): void {
    this.releaseAll();
  }
}
