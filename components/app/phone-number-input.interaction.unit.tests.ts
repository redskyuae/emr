// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { getPhoneError } from '@/lib/phone-numbers';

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

  it.each([
    ['an incomplete number', '+52 1234567', '1234567', '+521234567', 'Mexico +52'],
    ['an incomplete number with 00', '0052 1234567', '1234567', '+521234567', 'Mexico +52'],
    ['a number after a hidden mark', '\u202a+52 1234567', '1234567', '+521234567', 'Mexico +52'],
    ['an invalid number', '+1 111 111 1111', '1111111111', '+11111111111', 'Canada +1'],
    ['a number that is too long', '+91 98765432101', '98765432101', '+9198765432101', 'India +91'],
  ])(
    'should keep the country of %s pasted while UAE is selected',
    async (_case, pasted, number, phone, country) => {
      const { user, input, picker, onChange } = renderInput();

      await user.click(input);
      await user.paste(pasted);

      expect(input.value).toBe(number);
      expect(onChange).toHaveBeenLastCalledWith(phone);
      expect(picker().getAttribute('aria-label')).toContain(country);
      expect(getPhoneError(phone)).not.toBeNull();
    }
  );

  it('should replace a number of one country with a pasted number of another', async () => {
    const { user, input, picker, onChange } = renderInput('+919876543210');

    await user.tripleClick(input);
    await user.paste('+966 51 234 5678');

    expect(input.value).toBe('512345678');
    expect(onChange).toHaveBeenLastCalledWith('+966512345678');
    expect(picker().getAttribute('aria-label')).toContain('Saudi Arabia +966');
  });

  it('should read the country code when an international number is typed', async () => {
    const { user, input, onChange } = renderInput();

    await user.type(input, '+521234567');

    expect(input.value).toBe('1234567');
    expect(onChange).toHaveBeenLastCalledWith('+521234567');
  });

  it('should keep a number with an unsupported country code as entered', async () => {
    const { user, input, picker, onChange } = renderInput();

    await user.click(input);
    // Read as a UAE number, 35242345 would be a valid landline.
    await user.paste('+352 42345');

    expect(input.value).toBe('+35242345');
    expect(screen.queryByText('+971')).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith('+35242345');
    expect(getPhoneError('+35242345')).toBe('Phone must start with a supported country code.');

    // Picking a country starts again rather than moving the digits under it.
    await user.click(picker());
    await user.click(screen.getByRole('option', { name: /^United Arab Emirates/ }));

    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('should read a pasted local number under the selected country', async () => {
    const { user, input, onChange } = renderInput('+919123456780');

    await user.tripleClick(input);
    await user.paste('098765 43210');

    expect(input.value).toBe('9876543210');
    expect(onChange).toHaveBeenLastCalledWith('+919876543210');
  });
});
