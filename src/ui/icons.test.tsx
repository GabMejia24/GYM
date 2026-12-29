import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, Icon } from './icons';

// The three tabs, the settings button and the way out of training.
const ICON_COUNT = 5;

describe('Icon', () => {
  it('lists every icon', () => {
    expect(ICON_NAMES).toHaveLength(ICON_COUNT);
  });

  it.each(ICON_NAMES)('draws %s with at least one shape', (name) => {
    const { container } = render(<Icon name={name} />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('path, circle, rect')).not.toBeNull();
  });

  it('is hidden from screen readers without a title', () => {
    const { container } = render(<Icon name="navHoy" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('role');
    expect(svg).not.toHaveAttribute('aria-label');
  });

  it('has an accessible name with a title', () => {
    const { getByRole } = render(<Icon name="navAjustes" title="Ajustes" />);
    const svg = getByRole('img', { name: 'Ajustes' });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg).not.toHaveAttribute('aria-hidden');
  });
});
