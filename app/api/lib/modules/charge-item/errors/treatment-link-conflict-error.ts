// A requested Treatment was priced by another Charge Item, or removed, after the save was validated.
export class TreatmentLinkConflictError extends Error {
  constructor() {
    super(
      'A selected Treatment was just priced by another Charge Item or removed. Check the Treatments and save again.'
    );
    this.name = 'TreatmentLinkConflictError';
  }
}
