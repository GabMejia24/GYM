import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setUnsaved } from '@/lib/unsaved';
import { UpdatePrompt } from '@/shell/UpdatePrompt';

const update = vi.fn(async () => {});
let needRefresh = false;

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [needRefresh, () => {}], updateServiceWorker: update }),
}));

beforeEach(() => update.mockClear());

describe('UpdatePrompt', () => {
  it('stays hidden while there is nothing new', () => {
    needRefresh = false;
    const { container } = render(<UpdatePrompt />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers the new version', async () => {
    needRefresh = true;
    render(<UpdatePrompt />);
    expect(screen.getByRole('status')).toHaveTextContent('Hay una versión nueva');
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(update).toHaveBeenCalledWith(true);
  });

  const WHY = 'Guarda o reintenta tus cambios antes de actualizar.';

  it('just waits while a change is being saved', () => {
    needRefresh = true;
    setUnsaved('saving');
    render(<UpdatePrompt />);
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeDisabled();
    expect(screen.queryByText(WHY)).not.toBeInTheDocument();
    act(() => setUnsaved('none'));
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeEnabled();
  });

  it('says why it waits when something could not be saved', () => {
    needRefresh = true;
    setUnsaved('failed');
    render(<UpdatePrompt />);
    const button = screen.getByRole('button', { name: 'Actualizar' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(WHY);
    act(() => setUnsaved('none'));
    expect(screen.queryByText(WHY)).not.toBeInTheDocument();
  });

  it('can be put off until the next load', async () => {
    needRefresh = true;
    const { container } = render(<UpdatePrompt />);
    await userEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
    expect(container).toBeEmptyDOMElement();
    expect(update).not.toHaveBeenCalled();
  });
});
