// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it } from 'vitest';

import type { BookAppointmentFormValues } from '../_utils/book-appointment-form-schema';
import { BookingRemarks } from './booking-remarks';

afterEach(cleanup);

function Form({ isProcedure }: { isProcedure: boolean }) {
  const { control } = useForm<BookAppointmentFormValues>({ defaultValues: { remarks: '' } });
  return createElement(BookingRemarks, { control, isProcedure });
}

describe('BookingRemarks', () => {
  it('should show the Remarks field of a Procedure right away', async () => {
    render(createElement(Form, { isProcedure: true }));

    await userEvent.type(screen.getByLabelText('Remarks'), 'Use warm oil');

    expect(screen.getByLabelText<HTMLTextAreaElement>('Remarks').value).toBe('Use warm oil');
  });

  it('should keep the Remarks of a Consultation folded until opened', async () => {
    render(createElement(Form, { isProcedure: false }));
    expect(screen.queryByLabelText('Remarks')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /Operational remarks/ }));

    expect(screen.getByLabelText('Remarks')).toBeTruthy();
  });
});
