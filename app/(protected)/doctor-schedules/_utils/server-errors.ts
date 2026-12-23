/**
 * Sorts API errors by the form field they are about, using the first pattern that matches. Errors
 * about no field are returned in `general`.
 */
export function sortServerErrors<Field extends string>(
  errors: string[],
  patterns: readonly (readonly [Field, RegExp])[]
) {
  const general: string[] = [];
  const byField: { field: Field; message: string }[] = [];

  for (const message of errors) {
    const match = patterns.find(([, pattern]) => pattern.test(message));

    if (match) {
      byField.push({ field: match[0], message });
    } else {
      general.push(message);
    }
  }

  return { general, byField };
}
