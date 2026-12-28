import type { TherapistFormValues } from './therapist-form-schema';

// Only fields that render a FieldError; any other server message falls back to the form error.
// Each pattern is the fixed start of the server message: the submitted value comes after it,
// so matching the start keeps a value such as "Staff code 123" from picking the wrong field.
const FIELD_ERROR_PREFIXES: Array<{ field: keyof TherapistFormValues; prefixes: string[] }> = [
  { field: 'name', prefixes: ['Name '] },
  { field: 'email', prefixes: ['Email ', 'A Staff member with this email'] },
  { field: 'password', prefixes: ['Password '] },
  { field: 'staffCode', prefixes: ['Staff code'] },
  { field: 'registrationNumber', prefixes: ['Therapist registration number'] },
  { field: 'dateOfBirth', prefixes: ['Date of birth '] },
];

export function getServerErrorField(error: string): keyof TherapistFormValues | undefined {
  return FIELD_ERROR_PREFIXES.find(({ prefixes }) =>
    prefixes.some((prefix) => error.startsWith(prefix))
  )?.field;
}
