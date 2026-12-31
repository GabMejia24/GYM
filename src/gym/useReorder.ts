import {
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

/** How long a row is held before it lifts, and how far the pointer may move meanwhile. */
const HOLD_MS = 400;
const SLOP = 8;
/** Heights from the top and bottom of the screen where a lifted row scrolls the page. */
const TOP_EDGE = 80;
// The floating tab bar covers the bottom of a phone screen.
const BOTTOM_EDGE = 150;
/** The most the page scrolls in one frame at 60 Hz, the rate the speeds are written for. */
const MAX_STEP = 14;
const FRAME_MS = 1000 / 60;
/** A frame that comes late, such as after a stall, does not make the page jump. */
const MAX_FRAME_MS = 50;

/** The same array when nothing moves. */
export function reordered<T>(items: T[], from: number, to: number): T[] {
  const inside = (index: number) => index >= 0 && index < items.length;
  if (from === to || !inside(from) || !inside(to)) return items;
  return items.toSpliced(from, 1).toSpliced(to, 0, items[from]!);
}

type Drag = { from: number; to: number; offset: number; height: number };

type Gesture = {
  /** Whether the rows are still the ones pressed, in their order. */
  intact(): boolean;
  /** Ends it, moving the row to where it is only when `drop` is true. */
  end(drop: boolean): void;
};

/** Where the lifted row would land: past every row whose middle its leading edge has crossed. */
function landing(boxes: DOMRect[], from: number, offset: number) {
  const top = boxes[from]!.top + offset;
  const bottom = boxes[from]!.bottom + offset;
  const middle = (box: DOMRect) => box.top + box.height / 2;
  let to = from;
  // Only on the side it moves to: the other edge of a tall row would pull it back.
  if (offset > 0) while (to + 1 < boxes.length && bottom > middle(boxes[to + 1]!)) to++;
  if (offset < 0) while (to > 0 && top < middle(boxes[to - 1]!)) to--;
  return to;
}

/**
 * Follows one press on a row until it is released: it lifts after a while, and from then on
 * the row goes with the pointer. Everything it listens to or schedules is undone when it ends.
 */
function followPress(
  press: ReactPointerEvent<HTMLElement>,
  rows: HTMLElement[],
  on: { lift(): void; drag(drag: Drag | null): void; drop(from: number, to: number): void; end(): void },
): Gesture {
  const { pointerId, clientX: startX, clientY: startY } = press;
  const row = press.currentTarget;
  const list = row.parentElement!;
  const from = rows.indexOf(row);
  const startPageY = startY + window.scrollY;
  let pointerY = startY;
  /** Where each row was on the page when it lifted; nothing before that. */
  let boxes: DOMRect[] | undefined;
  let to = from;
  /** How far the row was last drawn from its place. */
  let shown: number | undefined;
  let frame = 0;
  /** When the page was last scrolled, and what is left of a pixel since. */
  let scrolledAt: number | undefined;
  let carry = 0;

  // A row moved by a transform may measure a hair more or less than it did in its place.
  const sameHeight = (r: HTMLElement, i: number) =>
    !boxes || Math.abs(r.getBoundingClientRect().height - boxes[i]!.height) < 1;
  const intact = () =>
    list.isConnected &&
    list.children.length === rows.length &&
    rows.every((r, i) => list.children[i] === r && sameHeight(r, i));

  function follow() {
    const box = boxes![from]!;
    const moved = pointerY + window.scrollY - startPageY;
    // Never beyond the list.
    const offset = Math.min(Math.max(moved, boxes![0]!.top - box.top), boxes!.at(-1)!.bottom - box.bottom);
    // The others move only when it does, so there is nothing new to draw.
    if (offset === shown) return;
    shown = offset;
    to = landing(boxes!, from, offset);
    on.drag({ from, to, offset, height: box.height });
  }

  /** How far to scroll now: only toward where the row was taken, and only while the list goes on. */
  function step() {
    const above = TOP_EDGE - pointerY;
    const below = pointerY - (window.innerHeight - BOTTOM_EDGE);
    const speed = (depth: number) => Math.min(Math.ceil(depth / 5), MAX_STEP);
    if (above > 0 && pointerY < startY - SLOP && boxes![0]!.top - window.scrollY < TOP_EDGE) return -speed(above);
    const end = boxes!.at(-1)!.bottom - window.scrollY;
    if (below > 0 && pointerY > startY + SLOP && end > window.innerHeight - BOTTOM_EDGE) return speed(below);
    return 0;
  }

  function stopScrolling() {
    cancelAnimationFrame(frame);
    frame = 0;
    scrolledAt = undefined;
    carry = 0;
  }

  // By the time gone by, so that the speed is the same whatever the screen refreshes at.
  function scroll(time: number) {
    const speed = step();
    if (!speed) return stopScrolling();
    carry += (speed * Math.min(time - (scrolledAt ?? time), MAX_FRAME_MS)) / FRAME_MS;
    scrolledAt = time;
    // Whole pixels: a browser may round a smaller scroll away.
    const by = Math.trunc(carry);
    if (by) {
      carry -= by;
      const before = window.scrollY;
      window.scrollBy(0, by);
      // The end of the page.
      if (window.scrollY === before) return stopScrolling();
      follow();
    }
    frame = requestAnimationFrame(scroll);
  }

  function lift() {
    boxes = rows.map((r) => {
      const { left, top, width, height } = r.getBoundingClientRect();
      return new DOMRect(left, top + window.scrollY, width, height);
    });
    window.getSelection()?.removeAllRanges();
    navigator.vibrate?.(10);
    on.lift();
    follow();
  }

  const timer = window.setTimeout(lift, HOLD_MS);

  const listeners = new AbortController();
  const { signal } = listeners;

  function end(drop: boolean) {
    window.clearTimeout(timer);
    stopScrolling();
    listeners.abort();
    on.end();
    if (!boxes) return;
    on.drag(null);
    if (drop && intact() && to !== from) on.drop(from, to);
  }

  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId !== pointerId) return;
      pointerY = event.clientY;
      if (!boxes) {
        // Moved before lifting: it is a scroll, or a slip.
        if (Math.hypot(event.clientX - startX, event.clientY - startY) > SLOP) end(false);
        return;
      }
      follow();
      frame ||= requestAnimationFrame(scroll);
    },
    { signal },
  );
  window.addEventListener('pointerup', (event) => event.pointerId === pointerId && end(true), { signal });
  // Such as when the browser takes the gesture to scroll.
  window.addEventListener('pointercancel', (event) => event.pointerId === pointerId && end(false), { signal });
  window.addEventListener('blur', () => end(false), { signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !boxes) return;
      event.preventDefault();
      end(false);
    },
    { signal },
  );
  // With the mouse wheel, say: the row stays under the pointer.
  window.addEventListener('scroll', () => boxes && follow(), { signal });
  document.addEventListener('selectstart', (event) => boxes && event.preventDefault(), { signal });

  return { intact, end };
}

/**
 * Hold a row of a list down to lift it, and drag it to another place, with a finger, a pen or
 * a mouse. The rows are the children of one element, one for each of the `count` items.
 */
export function useReorder({ count, onMove }: { count: number; onMove(from: number, to: number): void }): {
  dragging: number | null;
  rowProps(index: number): HTMLAttributes<HTMLLIElement>;
} {
  const [drag, setDrag] = useState<Drag | null>(null);
  const gesture = useRef<Gesture>(null);
  /** A row was lifted by the last press, so the click that follows it is not one. */
  const lifted = useRef(false);
  const move = useRef(onMove);

  useLayoutEffect(() => {
    move.current = onMove;
    // What was pressed changed underneath: dropping it now could move another item.
    if (gesture.current && !gesture.current.intact()) gesture.current.end(false);
  });

  useEffect(() => {
    // Keeps a lifted row's finger from scrolling the page. It is there from the start because
    // Safari ignores one added once the finger is down, and it does nothing until then.
    const holdStill = (event: TouchEvent) => {
      if (lifted.current && gesture.current) event.preventDefault();
    };
    document.addEventListener('touchmove', holdStill, { passive: false });
    return () => {
      document.removeEventListener('touchmove', holdStill);
      gesture.current?.end(false);
    };
  }, []);

  function onPointerDown(event: ReactPointerEvent<HTMLLIElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    // One whose release never came.
    gesture.current?.end(false);
    lifted.current = false;
    // The − and + of the row are only for touching.
    if ((event.target as Element).closest('.stepper')) return;
    const rows = [...event.currentTarget.parentElement!.children] as HTMLElement[];
    if (count < 2 || rows.length !== count) return;
    gesture.current = followPress(event, rows, {
      lift: () => (lifted.current = true),
      drag: setDrag,
      drop: (from, to) => move.current(from, to),
      end: () => (gesture.current = null),
    });
  }

  function shift(index: number) {
    if (!drag) return 0;
    const { from, to, offset, height } = drag;
    if (index === from) return offset;
    if (index > from && index <= to) return -height;
    if (index < from && index >= to) return height;
    return 0;
  }

  return {
    dragging: drag?.from ?? null,
    rowProps: (index) => ({
      // Only while dragging: once dropped, the rows are in their places at once.
      className: drag ? (index === drag.from ? 'lifted' : 'shifting') : undefined,
      style: shift(index) ? { transform: `translateY(${shift(index)}px)` } : undefined,
      onPointerDown,
      // The phone's menu for a long press.
      onContextMenu: (event) => { if (event.button !== 2 || gesture.current) event.preventDefault(); },
      onClickCapture: (event) => {
        // A click from the keyboard has no detail, and is never the end of a drag.
        if (!lifted.current || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
      },
    }),
  };
}
