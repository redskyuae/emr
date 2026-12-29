// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PhoneNumberInput } from './phone-number-input';

function renderInput(initial = '') {
  const onChange = vi.fn();

  function Harness() {
    const [value, setValue] = useState(initial);

    return createElement(PhoneNumberInput, {
      id: 'phone',
      value,
      onChange: (phone: string) => {
        onChange(phone);
        setValue(phone);
      },
    });
  }

  render(createElement(Harness));

  return {
    onChange,
    user: userEvent.setup(),
    input: screen.getByRole<HTMLInputElement>('textbox'),
    picker: () => screen.getByRole('combobox', { name: /^Country code/ }),
  };
}

describe('PhoneNumberInput', () => {
  beforeAll(() => {
    // The country list uses both, and jsdom has neither.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    Element.prototype.scrollIntoView = () => {};
  });

  afterEach(cleanup);

  it('should start as an empty UAE number with a flag', () => {
    const { input, picker } = renderInput();

    expect(input.value).toBe('');
    expect(screen.getByText('+971')).toBeTruthy();
    expect(picker().querySelector('svg')).not.toBeNull();
  });

  it('should show a saved phone in any format without rewriting it', () => {
    const { input, onChange } = renderInput('+91-9876543210');

    expect(screen.getByText('+91')).toBeTruthy();
    expect(input.value).toBe('9876543210');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('should drop the leading 0 and anything that is not a digit', async () => {
    const { user, input, onChange } = renderInput();

    await user.type(input, '050-123 45a67');

    expect(input.value).toBe('501234567');
    expect(onChange).toHaveBeenLastCalledWith('+971501234567');
  });

  it('should be an empty string again once cleared, and keep its country', async () => {
    const { user, input, onChange } = renderInput('+919876543210');

    await user.clear(input);

    expect(onChange).toHaveBeenLastCalledWith('');
    expect(screen.getByText('+91')).toBeTruthy();
  });

  it.each([
    ['india', /India/, '+91'],
    ['+91', /India/, '+91'],
    ['1', /United States/, '+1'],
    ['uae', /United Arab Emirates/, '+971'],
  ])('should list the best match first when searching %s', async (search, name, dialCode) => {
    const { user, picker } = renderInput('+33612345678');

    await user.click(picker());
    await user.type(screen.getByPlaceholderText('Search country or code…'), search);

    const [first] = screen.getAllByRole('option');
    expect(first.textContent).toMatch(name);

    await user.click(first);
    expect(picker().getAttribute('aria-label')).toContain(dialCode);
  });

  it('should keep the number when another country is picked', async () => {
    const { user, input, picker, onChange } = renderInput('+9719876543210');

    await user.click(picker());
    await user.click(screen.getByRole('option', { name: /^India/ }));

    expect(input.value).toBe('9876543210');
    expect(onChange).toHaveBeenLastCalledWith('+919876543210');
  });

  it('should use a country picked before the number is typed', async () => {
    const { user, input, picker, onChange } = renderInput();

    await user.click(picker());
    await user.click(screen.getByRole('option', { name: /^India/ }));
    await user.type(input, '9876543210');

    expect(onChange).toHaveBeenLastCalledWith('+919876543210');
  });

  it('should take the country from a pasted international number', async () => {
    const { user, input, onChange } = renderInput();

    await user.click(input);
    await user.paste('+91 98765-43210');

    expect(input.value).toBe('9876543210');
    expect(onChange).toHaveBeenLastCalledWith('+919876543210');
  });
});
