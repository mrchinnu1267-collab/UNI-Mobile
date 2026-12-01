import { invoke } from "@tauri-apps/api/core";

export interface NormalizedTouchPoint {
  x: number;
  y: number;
}

type TouchCommand = "send_input_touch_down" | "send_input_touch_move" | "send_input_touch_up";

/**
 * Converts a physical mouse drag into one Android touch lifecycle.
 * Movement events are coalesced while a command is in flight; UP is always
 * queued after the last pending MOVE so the phone does not retain a pressed touch.
 */
export class MouseTouchController {
  private pointerId: number | null = null;
  private startClientX = 0;
  private startClientY = 0;
  private startPoint: NormalizedTouchPoint = { x: 0.5, y: 0.5 };
  private lastPoint: NormalizedTouchPoint = { x: 0.5, y: 0.5 };
  private dragging = false;
  private queue: Promise<void> = Promise.resolve();
  private pendingMove: NormalizedTouchPoint | null = null;
  private movePump: Promise<void> | null = null;

  public begin(
    pointerId: number,
    clientX: number,
    clientY: number,
    point: NormalizedTouchPoint,
  ): void {
    if (this.pointerId !== null) this.cancel();
    this.pointerId = pointerId;
    this.startClientX = clientX;
    this.startClientY = clientY;
    this.startPoint = point;
    this.lastPoint = point;
    this.dragging = false;
    this.pendingMove = null;
  }

  public move(
    pointerId: number,
    clientX: number,
    clientY: number,
    point: NormalizedTouchPoint,
  ): void {
    if (this.pointerId !== pointerId) return;
    this.lastPoint = point;

    if (!this.dragging) {
      const distance = Math.hypot(clientX - this.startClientX, clientY - this.startClientY);
      if (distance < 6) return;
      this.dragging = true;
      void this.enqueue("send_input_touch_down", this.startPoint);
    }

    this.pendingMove = point;
    void this.pumpMoves();
  }

  /**
   * Returns true when this pointer became a drag, so the caller must not
   * additionally dispatch a click/tap on pointer-up.
   */
  public async end(pointerId: number, point?: NormalizedTouchPoint): Promise<boolean> {
    if (this.pointerId !== pointerId) return false;
    if (point) {
      this.lastPoint = point;
      if (this.dragging) this.pendingMove = point;
    }
    const wasDrag = this.dragging;
    this.pointerId = null;

    if (wasDrag) {
      await this.pumpMoves();
      await this.enqueue("send_input_touch_up", this.lastPoint);
    }

    this.dragging = false;
    this.pendingMove = null;
    return wasDrag;
  }

  public async cancel(): Promise<void> {
    if (this.pointerId === null) return;
    const wasDrag = this.dragging;
    this.pointerId = null;
    if (wasDrag) {
      await this.pumpMoves();
      await this.enqueue("send_input_touch_up", this.lastPoint);
    }
    this.dragging = false;
    this.pendingMove = null;
  }

  public async scroll(point: NormalizedTouchPoint, deltaX: number, deltaY: number): Promise<void> {
    const dx = Math.max(-0.12, Math.min(0.12, deltaX / 1200));
    const dy = Math.max(-0.12, Math.min(0.12, deltaY / 1200));
    if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) return;

    const endX = Math.max(0.01, Math.min(0.99, point.x + dx));
    const endY = Math.max(0.01, Math.min(0.99, point.y + dy));
    const next = this.queue.catch(() => undefined).then(() =>
      invoke("send_input_swipe", {
        startX: point.x,
        startY: point.y,
        endX,
        endY,
        duration: 140,
      }).then(() => undefined),
    );
    this.queue = next.catch((error: unknown) => {
      console.warn("Android mouse-wheel gesture failed:", error);
    });
    await this.queue;
  }

  private enqueue(command: TouchCommand, point: NormalizedTouchPoint): Promise<void> {
    const next = this.queue.catch(() => undefined).then(() =>
      invoke(command, { x: point.x, y: point.y }).then(() => undefined),
    );
    this.queue = next.catch((error: unknown) => {
      console.warn("Android mouse-touch command failed:", error);
    });
    return this.queue;
  }

  private async pumpMoves(): Promise<void> {
    if (this.movePump) {
      await this.movePump;
      return;
    }

    this.movePump = (async () => {
      while (this.pendingMove) {
        const nextPoint = this.pendingMove;
        this.pendingMove = null;
        await this.enqueue("send_input_touch_move", nextPoint);
      }
    })();

    try {
      await this.movePump;
    } finally {
      this.movePump = null;
      if (this.pendingMove) await this.pumpMoves();
    }
  }
}
