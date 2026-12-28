import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sheet } from '@/ui/Sheet';

let reduced = false;
const ghost = () => document.querySelector('.sheet-ghost');

/** jsdom has no animations; this is how the app tells that a browser does. */
function animating(on: boolean) {
  if (on) Element.prototype.animate = () => ({}) as Animation;
  else delete (Element.prototype as { animate?: unknown }).animate;
}

beforeEach(() => {
  reduced = false;
  animating(true);
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
});
afterEach(() => {
  animating(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  ghost()?.remove();
});

function Sheets({ which }: { which: string | null }) {
  return (
    which && (
      <Sheet key={which} title={which} onClose={() => {}}>
        <input aria-label="Nombre" defaultValue="" />
      </Sheet>
    )
  );
}

describe('a closing sheet', () => {
  it('leaves at once, and a lifeless copy animates out', async () => {
    const { rerender } = render(<Sheets which="Uno" />);
    screen.getByLabelText<HTMLInputElement>('Nombre').value = 'Escrito';
    rerender(<Sheets which={null} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => {});
    expect(ghost()).toHaveAttribute('inert');
    expect(ghost()).toHaveAttribute('aria-hidden', 'true');
    expect(ghost()!.querySelector('input')!.value).toBe('Escrito');
    expect(ghost()!.querySelector('[id]')).toBeNull();
    ghost()!.querySelector('.sheet-ghost-panel')!.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(ghost()).toBeNull();
  });

  it('is removed even if the end is never reported', async () => {
    vi.useFakeTimers();
    const { rerender } = render(<Sheets which="Uno" />);
    rerender(<Sheets which={null} />);
    await act(async () => {});
    expect(ghost()).not.toBeNull();
    vi.advanceTimersByTime(500);
    expect(ghost()).toBeNull();
  });

  it.each([
    ['less movement is asked for', () => (reduced = true)],
    ['the browser cannot animate', () => animating(false)],
  ])('just goes when %s', async (_, arrange) => {
    arrange();
    const { rerender } = render(<Sheets which="Uno" />);
    rerender(<Sheets which={null} />);
    await act(async () => {});
    expect(ghost()).toBeNull();
  });

  it('is not copied when another takes its place, which does not come in again', async () => {
    const { rerender } = render(<Sheets which="Uno" />);
    rerender(<Sheets which="Dos" />);
    await act(async () => {});
    expect(ghost()).toBeNull();
    expect(screen.getByRole('dialog')).toHaveClass('swapped');
  });

  it('still comes in under StrictMode', async () => {
    render(
      <StrictMode>
        <Sheets which="Uno" />
      </StrictMode>,
    );
    await act(async () => {});
    expect(screen.getByRole('dialog')).not.toHaveClass('swapped');
    expect(ghost()).toBeNull();
  });
});
