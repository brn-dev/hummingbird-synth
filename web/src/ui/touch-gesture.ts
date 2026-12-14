// Defer changes on a touch editor until a tap ends or a sideways drag starts.
// The element must allow native vertical panning so the browser can cancel a swipe.
const SLOP = 8;

export class ScrollGesture {
  private start: PointerEvent | null = null;

  defer(event: PointerEvent): boolean {
    if (event.pointerType !== 'touch') return false;
    this.start ??= event;
    return true;
  }

  drag(event: PointerEvent): PointerEvent | null {
    const start = this.start;
    if (!start || start.pointerId !== event.pointerId) return null;
    const dx = Math.abs(event.clientX - start.clientX);
    const dy = Math.abs(event.clientY - start.clientY);
    if (Math.max(dx, dy) < SLOP) return null;
    this.start = null;
    return dx >= dy * 1.3 ? start : null;
  }

  finish(event: PointerEvent): PointerEvent | null {
    const start = this.start;
    if (!start || start.pointerId !== event.pointerId) return null;
    this.start = null;
    return event.type === 'pointerup' && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < SLOP ? start : null;
  }

  clear(): void { this.start = null; }
}
