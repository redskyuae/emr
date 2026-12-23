import { describe, expect, it } from 'vitest';

import { sortServerErrors } from './server-errors';

const patterns = [
  ['toDate', /^To date\b/],
  ['fromDate', /^From date\b/],
] as const;

describe('sortServerErrors', () => {
  it('should put each error on the field of the first matching pattern', () => {
    expect(
      sortServerErrors(
        ['From date cannot be in the past.', 'To date must be on or after from date'],
        patterns
      )
    ).toEqual({
      general: [],
      byField: [
        { field: 'fromDate', message: 'From date cannot be in the past.' },
        { field: 'toDate', message: 'To date must be on or after from date' },
      ],
    });
  });

  it('should keep errors about no field in the general list', () => {
    expect(sortServerErrors(['Internal Server Error'], patterns)).toEqual({
      general: ['Internal Server Error'],
      byField: [],
    });
  });
});
