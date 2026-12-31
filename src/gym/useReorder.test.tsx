import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reordered, useReorder } from '@/gym/useReorder';

describe('reordered', () => {
  const items = ['a', 'b', 'c', 'd'];

  it('moves one item and leaves the others in their order', () => {
    expect(reordered(items, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(reordered(items, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(items).toEqual(['a', 'b', 'c', 'd']);
  });

  it.each([
    [1, 1],
    [-1, 0],
    [0, 4],
  ])('answers the same array when nothing moves (%s to %s)', (from, to) => {
    expect(reordered(items, from, to)).toBe(items);
  });
});

type ListProps = { rows: string[]; onMove: (from: number, to: number) => void; onRender?: () => void };

function List({ rows, onMove, onRender }: ListProps) {
  const { dragging, rowProps } = useReorder({ count: rows.length, onMove });
  onRender?.();
  // As a session with nothing left in it: no list at all.
  if (!rows.length) return <p>Empty</p>;
  return (
    <ul data-dragging={dragging ?? ''}>
      {rows.map((name, index) => (
        <li key={name} {...rowProps(index)}>
          <button type="button">{name}</button>
        </li>
      ))}
    </ul>
  );
}

/** Rows of different heights: a from 0 to 50, b to 150, c to 210. */
const HEIGHTS: Record<string, [number, number]> = { a: [0, 50], b: [50, 100], c: [150, 60] };

function layOut(places = HEIGHTS) {
  for (const row of screen.getAllByRole('listitem')) {
    const [top, height] = places[row.textContent!]!;
    row.getBoundingClientRect = () => new DOMRect(0, top - window.scrollY, 300, height);
  }
}

const finger = { pointerId: 1, isPrimary: true, button: 0, clientX: 10 };
const li = (name: string) => screen.getByRole('button', { name }).closest('li')!;
const press = (name: string, clientY: number) => fireEvent.pointerDown(li(name), { ...finger, clientY });
const moveTo = (clientY: number) => fireEvent.pointerMove(window, { ...finger, clientY });
const release = () => fireEvent.pointerUp(window, finger);
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const dragging = () => screen.getByRole('list').dataset.dragging;

describe('useReorder', () => {
  let scrolled = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    scrolled = 0;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrolled);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
    window.scrollBy = vi.fn((_x: unknown, y?: number) => void (scrolled += y!)) as typeof window.scrollBy;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setup(rows = ['a', 'b', 'c'], places = HEIGHTS) {
    const onMove = vi.fn();
    const onRender = vi.fn();
    const view = render(<List rows={rows} onMove={onMove} onRender={onRender} />);
    layOut(places);
    return { onMove, onRender, ...view };
  }

  /** Rows of these heights, one under another, named a, b, c… */
  function stack(heights: number[]) {
    const rows = heights.map((_, i) => String.fromCharCode(97 + i));
    let top = 0;
    const places = Object.fromEntries(
      heights.map((height, i): [string, [number, number]] => [rows[i]!, [(top += height) - height, height]]),
    );
    return { rows, places };
  }

  /** Lifts the row at `from`, takes it past one end of the list and drops it there. */
  async function takeToEnd(heights: number[], from: number, direction: 1 | -1) {
    const { rows, places } = stack(heights);
    const { onMove, unmount } = setup(rows, places);
    const [top, height] = places[rows[from]!]!;
    press(rows[from]!, top + height / 2);
    await wait(400);
    moveTo(direction * 5000);
    const shifts = rows.map((name) => li(name).style.transform);
    release();
    unmount();
    return { shifts, drops: onMove.mock.calls };
  }

  it.each([
    [[112, 64, 64], 0, 2, ['translateY(128px)', 'translateY(-112px)', 'translateY(-112px)']],
    [[64, 64, 112], 2, 0, ['translateY(112px)', 'translateY(112px)', 'translateY(-128px)']],
    [
      [112, 64, 64, 64, 64],
      0,
      4,
      ['translateY(256px)', ...Array<string>(4).fill('translateY(-112px)')],
    ],
    [
      [64, 64, 64, 64, 112],
      4,
      0,
      [...Array<string>(4).fill('translateY(112px)'), 'translateY(-256px)'],
    ],
    [[160, 64], 0, 1, ['translateY(64px)', 'translateY(-160px)']],
    [[64, 160], 1, 0, ['translateY(160px)', 'translateY(-64px)']],
  ])('takes a row taller than the others to the end (%s, %i to %i)', async (heights, from, to, shifts) => {
    const result = await takeToEnd(heights, from, to > from ? 1 : -1);
    expect(result.shifts).toEqual(shifts);
    expect(result.drops).toEqual([[from, to]]);
  });

  it.each([
    [[64, 112, 160]],
    [[64, 160, 112]],
    [[112, 64, 160]],
    [[112, 160, 64]],
    [[160, 64, 112]],
    [[160, 112, 64]],
  ])('takes any row to either end, in any order of heights (%s)', async (heights) => {
    for (const from of [0, 1, 2]) {
      expect((await takeToEnd(heights, from, 1)).drops).toEqual(from === 2 ? [] : [[from, 2]]);
      expect((await takeToEnd(heights, from, -1)).drops).toEqual(from === 0 ? [] : [[from, 0]]);
    }
  });

  it('is not put off by a hair of difference in the height of a moved row, but is by a real one', async () => {
    const { rows, places } = stack([61, 84]);
    for (const [change, dropped] of [
      [0.00002, true],
      [20, false],
    ] as const) {
      const { onMove, unmount } = setup(rows, places);
      press('b', 100);
      await wait(400);
      // As a browser measures it once a transform has moved it.
      layOut({ ...places, b: [61, 84 + change] });
      moveTo(10);
      moveTo(5);
      release();
      expect(onMove.mock.calls).toEqual(dropped ? [[1, 0]] : []);
      unmount();
    }
  });

  it('lifts a row only after 400 ms', async () => {
    setup();
    press('a', 25);
    await wait(399);
    expect(dragging()).toBe('');
    await wait(1);
    expect(dragging()).toBe('0');
    expect(li('a')).toHaveClass('lifted');
  });

  it('shifts the others by the height of the lifted row, whatever theirs', async () => {
    const { onMove } = setup();
    press('a', 25);
    await wait(400);
    // Its bottom, at 50, passes the middle of b, at 100.
    moveTo(80);
    expect(li('a').style.transform).toBe('translateY(55px)');
    expect(li('b').style.transform).toBe('translateY(-50px)');
    expect(li('c').style.transform).toBe('');
    release();
    expect(onMove.mock.calls).toEqual([[0, 1]]);
    expect(li('a').style.transform).toBe('');
    expect(li('a')).not.toHaveClass('lifted');
  });

  it('takes a tall row to either end, and not beyond the list', async () => {
    const { onMove } = setup();
    press('b', 100);
    await wait(400);
    moveTo(900);
    expect(li('b').style.transform).toBe('translateY(60px)');
    expect(li('c').style.transform).toBe('translateY(-100px)');
    release();
    press('b', 100);
    await wait(400);
    moveTo(-900);
    expect(li('b').style.transform).toBe('translateY(-50px)');
    expect(li('a').style.transform).toBe('translateY(100px)');
    release();
    expect(onMove.mock.calls).toEqual([
      [1, 2],
      [1, 0],
    ]);
  });

  it('leaves the page to scroll until the hold completes', async () => {
    setup();
    const touch = () => fireEvent.touchMove(document.body);
    expect(touch()).toBe(true);
    press('a', 25);
    expect(touch()).toBe(true);
    await wait(400);
    // False: the default, scrolling, was prevented.
    expect(touch()).toBe(false);
    release();
    expect(touch()).toBe(true);
  });

  it.each([
    ['down', 10, 34],
    ['sideways', 19, 25],
  ])('gives up the hold when the finger moves more than 8 px %s', async (_, clientX, clientY) => {
    setup();
    press('a', 25);
    fireEvent.pointerMove(window, { ...finger, clientX, clientY });
    await wait(400);
    expect(dragging()).toBe('');
  });

  it('keeps the hold through a small tremor', async () => {
    setup();
    press('a', 25);
    moveTo(33);
    await wait(400);
    expect(dragging()).toBe('0');
  });

  it.each([
    ['a second finger', { isPrimary: false }],
    ['the right button', { button: 2 }],
  ])('does not lift with %s', async (_, other) => {
    setup();
    fireEvent.pointerDown(li('a'), { ...finger, ...other, clientY: 25 });
    await wait(400);
    expect(dragging()).toBe('');
  });

  it('does not lift the only row there is', async () => {
    setup(['a']);
    press('a', 25);
    await wait(400);
    expect(dragging()).toBe('');
  });

  it('keeps the click that follows a drag to itself, and only that one', async () => {
    setup();
    const clicked = vi.fn();
    screen.getByRole('list').addEventListener('click', clicked);
    const button = screen.getByRole('button', { name: 'a' });
    press('a', 25);
    await wait(400);
    release();
    fireEvent.click(button, { detail: 1 });
    expect(clicked).not.toHaveBeenCalled();
    // From the keyboard, with no press before it.
    fireEvent.click(button);
    press('a', 25);
    release();
    fireEvent.click(button, { detail: 1 });
    expect(clicked).toHaveBeenCalledTimes(2);
  });

  it('keeps the phone from opening its menu over a row', () => {
    setup();
    const button=screen.getByRole('button', { name: 'a' });
    expect(fireEvent.contextMenu(button)).toBe(false);
    expect(fireEvent.contextMenu(button,{button:2})).toBe(true);
  });

  it('scrolls the page near the edges while the list goes on, and follows with the row', async () => {
    setup();
    // The screen ends at 300: c, down to 210, is below the zone that scrolls.
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(300);
    press('a', 25);
    await wait(400);
    moveTo(200);
    await wait(2000);
    // Until the end of the list is in sight, and no further.
    expect(scrolled).toBeGreaterThan(0);
    expect(scrolled).toBeLessThan(80);
    expect(li('a').style.transform).toBe('translateY(160px)');
    const down = scrolled;
    moveTo(10);
    await wait(2000);
    expect(down).toBeGreaterThan(scrolled);
    expect(scrolled).toBeLessThanOrEqual(0);
  });

  it('does not scroll for a row lifted near an edge and not moved toward it', async () => {
    setup();
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(200);
    press('b', 100);
    await wait(400);
    moveTo(98);
    await wait(500);
    expect(scrolled).toBe(0);
  });

  it.each([
    ['another row arrives', ['d', 'a', 'b', 'c']],
    ['the order changes', ['b', 'a', 'c']],
  ])('drops nothing when %s underneath', async (_, rows) => {
    const { onMove, rerender } = setup();
    press('a', 25);
    await wait(400);
    moveTo(80);
    rerender(<List rows={rows} onMove={onMove} />);
    expect(dragging()).toBe('');
    release();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('drops nothing when the whole list goes', async () => {
    const { onMove, rerender } = setup();
    press('a', 25);
    await wait(400);
    moveTo(80);
    rerender(<List rows={[]} onMove={onMove} />);
    expect(fireEvent.touchMove(document.body)).toBe(true);
    release();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('renders again only when the row or the others move', async () => {
    const { onRender } = setup();
    press('a', 25);
    await wait(400);
    moveTo(900);
    const renders = onRender.mock.calls.length;
    // Still at the end of the list, and then the page scrolls with the row already there.
    moveTo(950);
    fireEvent.scroll(window);
    expect(onRender).toHaveBeenCalledTimes(renders);
  });

  it.each([453, 470])('scrolls as fast at 60 frames a second as at 120 (pointer at %i)', async (clientY) => {
    let next: FrameRequestCallback | undefined;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => ((next = callback), 1));
    vi.stubGlobal('cancelAnimationFrame', () => (next = undefined));

    /** How far the page scrolls in half a second, after the first frame. */
    async function halfSecond(rate: number) {
      scrolled = 0;
      const { rows, places } = stack([50, 100, 2000]);
      const { unmount } = setup(rows, places);
      press('a', 25);
      await wait(400);
      moveTo(clientY);
      for (let frame = 0; frame <= rate / 2; frame++) {
        const callback = next!;
        next = undefined;
        act(() => callback((frame * 1000) / rate));
      }
      unmount();
      return scrolled;
    }

    const slow = await halfSecond(60);
    expect(slow).toBeGreaterThan(20);
    expect(Math.abs((await halfSecond(120)) - slow)).toBeLessThanOrEqual(1);
  });

  it('leaves no timer or listener behind when it goes', async () => {
    const { onMove, unmount } = setup();
    press('a', 25);
    await wait(400);
    unmount();
    expect(fireEvent.touchMove(document.body)).toBe(true);
    release();
    expect(onMove).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
