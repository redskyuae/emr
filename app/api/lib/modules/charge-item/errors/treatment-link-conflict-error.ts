// The Treatments changed after the save was validated: by default, a requested one was priced by
// another Charge Item or removed.
export class TreatmentLinkConflictError extends Error {
  constructor(
    message = 'A selected Treatment was just priced by another Charge Item or removed. Check the Treatments and save again.'
  ) {
    super(message);
    this.name = 'TreatmentLinkConflictError';
  }
}
