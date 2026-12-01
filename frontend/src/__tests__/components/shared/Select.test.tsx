// Copyright JAMF Software, LLC

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';

import { Select } from '../../../components/shared/Select';

const OPTIONS = [
  { value: 'a', label: 'alpha' },
  { value: 'b', label: 'beta' },
  { value: 'c', label: 'gamma' },
];

const Harness: React.FC<{ onChange?: (v: string) => void; initial?: string }> = ({
  onChange,
  initial = '',
}) => {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="sel">Pick</label>
      <Select
        id="sel"
        value={value}
        options={OPTIONS}
        placeholder="Choose"
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
      <button type="button">outside</button>
    </>
  );
};

describe('Select', () => {
  it('shows the placeholder and selects an option with the mouse', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    const combo = screen.getByRole('combobox', { name: 'Pick' });
    expect(combo).toHaveTextContent('Choose');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await user.click(combo);
    expect(combo).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('option', { name: 'beta' }));

    expect(onChange).toHaveBeenCalledWith('b');
    expect(combo).toHaveTextContent('beta');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(combo).toHaveFocus();
  });

  it('marks the selected option and starts on it', async () => {
    const user = userEvent.setup();
    render(<Harness initial="c" />);
    const combo = screen.getByRole('combobox', { name: 'Pick' });
    await user.click(combo);
    const gamma = screen.getByRole('option', { name: 'gamma' });
    expect(gamma).toHaveAttribute('aria-selected', 'true');
    expect(combo).toHaveAttribute('aria-activedescendant', gamma.id);
  });

  it('supports keyboard navigation', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const combo = screen.getByRole('combobox', { name: 'Pick' });

    combo.focus();
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('c');

    await user.keyboard('{ArrowDown}{Home}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('b');

    await user.keyboard('{ArrowDown}{End}{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('closes on an outside click without changing the value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial="a" />);
    await user.click(screen.getByRole('combobox', { name: 'Pick' }));
    await user.click(screen.getByRole('button', { name: 'outside' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens upwards when there is no room below', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const combo = screen.getByRole('combobox', { name: 'Pick' });
    vi.spyOn(combo, 'getBoundingClientRect').mockReturnValue({
      top: window.innerHeight - 40,
      bottom: window.innerHeight - 8,
      left: 10,
      width: 200,
    } as DOMRect);
    await user.click(combo);
    const list = screen.getByRole('listbox');
    expect(list.style.bottom).toBe('44px');
    expect(list.style.top).toBe('');
  });
});
