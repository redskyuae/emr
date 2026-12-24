import { z } from 'zod';

import {
  hasNoNul,
  isWellFormedText,
  optionalText,
  sourceDateTime,
  sourceIdentifier,
  sourceRecordSchema,
  type SourceStamp,
} from '../../source-sync/schemas/source-sync-schema';

/** The Review of Systems entries a Source Consultation carries, with the label each takes. */
export const REVIEW_OF_SYSTEMS_LABELS = {
  constitutional: 'Constitutional',
  eyes: 'Eyes',
  enmt: 'ENMT',
  cardio: 'Cardiovascular',
  resp: 'Respiratory',
  gastro: 'Gastrointestinal',
  genitoMale: 'Genitourinary (male)',
  genitoFemale: 'Genitourinary (female)',
  musculo: 'Musculoskeletal',
  skin: 'Skin',
  neuro: 'Neurological',
  psychiatric: 'Psychiatric',
  endocrine: 'Endocrine',
  hematologic: 'Hematologic / lymphatic',
  allergic: 'Allergic / immunologic',
} as const;

/** The Physical Exam systems a Source Consultation carries, with the label each takes. */
export const PHYSICAL_EXAM_LABELS = {
  constitutional: 'Constitutional',
  eyes: 'Eyes',
  enmt: 'ENMT',
  cardio: 'Cardiovascular',
  resp: 'Respiratory',
  gastro: 'Gastrointestinal',
  genitoMale: 'Genitourinary (male)',
  genitoFemale: 'Genitourinary (female)',
  neck: 'Neck',
  chest: 'Chest',
  lymphatic: 'Lymphatic',
  musculo: 'Musculoskeletal',
  skin: 'Skin',
  neuro: 'Neurological',
  psychiatry: 'Psychiatric',
} as const;

/** The Ayurveda examination fields; prakriti and vikriti have labels of their own in the note. */
export const AYURVEDA_EXAM_LABELS = {
  prakriti: 'Prakriti',
  vikriti: 'Vikriti',
  dietOther: 'Diet (other)',
  vikritiOther: 'Vikriti (other)',
  prakritiParikshaOther: 'Prakriti pariksha (other)',
  aharaDietHabits: 'Ahara (diet habits)',
  viharaLifestyle: 'Vihara (lifestyle)',
  sleepPatterns: 'Sleep patterns',
  bowelHabits: 'Bowel habits',
  addictions: 'Addictions',
  saraTissueQuality: 'Sara (tissue quality)',
  samhananaBodyBuild: 'Samhanana (body build)',
  pramanaMeasurement: 'Pramana (measurement)',
  satmyaSuitability: 'Satmya (suitability)',
  satvaMentalStrength: 'Satva (mental strength)',
  aharaShaktiAppetite: 'Ahara shakti (appetite)',
  vyayamaShaktiExerciseCapacity: 'Vyayama shakti (exercise capacity)',
  vayaAge: 'Vaya (age)',
  lmp: 'LMP',
  contraception: 'Contraception',
  obstetricHistory: 'Obstetric history',
  nadiPulse: 'Nadi (pulse)',
  malaStool: 'Mala (stool)',
  mutraUrine: 'Mutra (urine)',
  jihvaTongue: 'Jihva (tongue)',
  shabdaVoice: 'Shabda (voice)',
  sparshaSkin: 'Sparsha (skin)',
  drikEyes: 'Drik (eyes)',
  akrutiBodyBuild: 'Akruti (body build)',
  menstrualCycleStatus: 'Menstrual cycle',
  vataStatus: 'Vata',
  pittaStatus: 'Pitta',
  kaphaStatus: 'Kapha',
  vikritiVataStatus: 'Vikriti vata',
  vikritiPittaStatus: 'Vikriti pitta',
  vikritiKaphaStatus: 'Vikriti kapha',
  dualStatus: 'Dual dosha',
  tridoshicStatus: 'Tridoshic',
} as const;

/** The Past Medical History answers, with the label each takes. */
export const MEDICAL_HISTORY_LABELS = {
  priorIllnessStatus: 'Prior illness',
  priorIllness: 'Prior illness details',
  priorOperationStatus: 'Prior operations',
  currentMedicationStatus: 'Current medication',
  medicineAllergy: 'Medicine allergy',
  foodAllergy: 'Food allergy',
  otherAllergyStatus: 'Other allergy',
  otherAllergy: 'Other allergy details',
  immunizationStatus: 'Immunization',
  feedingStatus: 'Feeding',
} as const;

/** The Family History questions, with the label each takes. */
export const FAMILY_HISTORY_LABELS = {
  healthStatusOfFamilyMember: 'Health status of family members',
  specificDiseasesRelatedProblem: 'Specific diseases related to the problem',
  diseasesOfFamilyMember: 'Diseases of family members',
} as const;

/** The Social History answers, with the label each takes. */
export const SOCIAL_HISTORY_LABELS = {
  maritalOrLiving: 'Marital / living situation',
  currentEmployment: 'Current employment',
  employmentStatus: 'Employment status',
  occupationalHistory: 'Occupational history',
  useOfDrugOrAlcohol: 'Drug or alcohol use',
  alcoholDrinkingStatus: 'Alcohol drinking',
  levelOfEducation: 'Level of education',
  otherRelevantSocial: 'Other social history',
} as const;

// Optional flags: a Source System that leaves one out means false.
function optionalFlag(field: string) {
  return z
    .boolean({ error: `${field} must be true or false.` })
    .nullable()
    .optional()
    .transform((value) => value ?? false);
}

function optionalNumber(field: string) {
  return z
    .number({ error: `${field} must be a number.` })
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

// A measurement the Source System sends as text ("78") or, in places, as a number.
function measurementText(field: string) {
  return z
    .union([z.string(), z.number()], { error: `${field} must be text or a number.` })
    .nullable()
    .optional()
    .transform((value) => (value === null || value === undefined ? null : String(value).trim()))
    .refine(hasNoNul, `${field} must not contain a NUL character.`)
    .refine(isWellFormedText, `${field} must not contain a broken character.`)
    .transform((value) => value || null);
}

// A list the Source System may leave out or send as null; either reads as empty.
function optionalList<T extends z.ZodTypeAny>(field: string, item: T) {
  return z
    .array(item, { error: `${field} must be a list.` })
    .nullable()
    .optional()
    .transform((value) => value ?? []);
}

function optionalGroup<T extends z.ZodRawShape>(field: string, shape: T) {
  return z
    .object(shape, { error: `${field} must be an object.` })
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

function textFields<K extends string>(group: string, labels: Record<K, string>) {
  return Object.fromEntries(
    Object.keys(labels).map((key) => [key, optionalText(`${group}.${key}`)])
  ) as Record<K, ReturnType<typeof optionalText>>;
}

function findingFields<K extends string>(group: string, labels: Record<K, string>) {
  return Object.fromEntries(
    Object.keys(labels).map((key) => [
      key,
      optionalGroup(`${group}.${key}`, {
        status: optionalText(`${group}.${key}.status`),
        notes: optionalText(`${group}.${key}.notes`),
      }),
    ])
  ) as Record<
    K,
    ReturnType<
      typeof optionalGroup<{
        status: ReturnType<typeof optionalText>;
        notes: ReturnType<typeof optionalText>;
      }>
    >
  >;
}

function answerFields<K extends string>(group: string, labels: Record<K, string>) {
  return Object.fromEntries(
    Object.keys(labels).map((key) => [
      key,
      optionalGroup(`${group}.${key}`, {
        answer: optionalText(`${group}.${key}.answer`),
        notes: optionalText(`${group}.${key}.notes`),
      }),
    ])
  ) as Record<
    K,
    ReturnType<
      typeof optionalGroup<{
        answer: ReturnType<typeof optionalText>;
        notes: ReturnType<typeof optionalText>;
      }>
    >
  >;
}

// Only the Source Consultation fields the EMR stores are validated; everything else is dropped
// so a value the EMR never reads cannot reject a consultation. Dropped: doctorName, startedAt,
// assessmentCompleted, visitEnded, isActive, the E/M fields (emCode, emDescription, historyLevel,
// hpiLevel, pfshLevel, rosCount, physicalExamLevel, mdm, mdmSelected), painEpisodes, the Patient
// history lists (medicalConditions, currentMedications, priorOperations, allergies, smoking,
// physicalActivity, pregnancies, immunizations, growth, problems, prescriptions), addenda,
// procedures, labs, consents, and the encounter, discharge and education parts of endVisit.
// See docs/source-sync-consultation-excluded.json.
const sourceConsultationSchema = z.object(
  {
    visitSourceId: sourceIdentifier('visitSourceId'),
    patientSourceId: sourceIdentifier('patientSourceId'),
    mrn: optionalText('mrn'),
    endedAt: sourceDateTime('endedAt'),
    visitEndedAt: sourceDateTime('visitEndedAt'),
    assessmentCompletedAt: sourceDateTime('assessmentCompletedAt'),
    impression: optionalText('impression'),
    diagnosisRemarks: optionalText('diagnosisRemarks'),
    plan: optionalText('plan'),
    vitalSigns: optionalList(
      'vitalSigns',
      z.object(
        {
          setId: optionalNumber('vitalSigns.setId'),
          takenAt: sourceDateTime('vitalSigns.takenAt'),
          name: optionalText('vitalSigns.name'),
          value: measurementText('vitalSigns.value'),
          unit: optionalText('vitalSigns.unit'),
        },
        { error: 'vitalSigns must hold objects.' }
      )
    ),
    painAssessments: optionalList(
      'painAssessments',
      z.object(
        {
          enteredAt: sourceDateTime('painAssessments.enteredAt'),
          score: optionalNumber('painAssessments.score'),
        },
        { error: 'painAssessments must hold objects.' }
      )
    ),
    illnesses: optionalList(
      'illnesses',
      z.object(
        {
          chiefComplaint: optionalText('illnesses.chiefComplaint'),
          location: optionalText('illnesses.location'),
          quality: optionalText('illnesses.quality'),
          severity: optionalText('illnesses.severity'),
          duration: optionalText('illnesses.duration'),
          timing: optionalText('illnesses.timing'),
          context: optionalText('illnesses.context'),
          modifyingFactor: optionalText('illnesses.modifyingFactor'),
          associatedSymptom: optionalText('illnesses.associatedSymptom'),
          isCurrent: optionalFlag('illnesses.isCurrent'),
        },
        { error: 'illnesses must hold objects.' }
      )
    ),
    diagnoses: optionalList(
      'diagnoses',
      z.object(
        {
          code: optionalText('diagnoses.code'),
          description: optionalText('diagnoses.description'),
          narrative: optionalText('diagnoses.narrative'),
          isPrimary: optionalFlag('diagnoses.isPrimary'),
        },
        { error: 'diagnoses must hold objects.' }
      )
    ),
    procedureNotes: optionalList(
      'procedureNotes',
      z.object(
        { text: optionalText('procedureNotes.text') },
        { error: 'procedureNotes must hold objects.' }
      )
    ),
    reviewOfSystems: optionalGroup(
      'reviewOfSystems',
      findingFields('reviewOfSystems', REVIEW_OF_SYSTEMS_LABELS)
    ),
    pfsh: optionalGroup('pfsh', {
      medical: optionalGroup('pfsh.medical', textFields('pfsh.medical', MEDICAL_HISTORY_LABELS)),
      family: optionalGroup('pfsh.family', answerFields('pfsh.family', FAMILY_HISTORY_LABELS)),
      social: optionalGroup('pfsh.social', textFields('pfsh.social', SOCIAL_HISTORY_LABELS)),
    }),
    physicalExam: optionalGroup('physicalExam', {
      ...findingFields('physicalExam', PHYSICAL_EXAM_LABELS),
      ayurveda: optionalGroup(
        'physicalExam.ayurveda',
        textFields('physicalExam.ayurveda', AYURVEDA_EXAM_LABELS)
      ),
    }),
    endVisit: optionalGroup('endVisit', {
      presentingComplaint: optionalText('endVisit.presentingComplaint'),
      examinationFinding: optionalText('endVisit.examinationFinding'),
      recommendation: optionalText('endVisit.recommendation'),
      sickLeave: optionalFlag('endVisit.sickLeave'),
      sickLeaveFrom: optionalText('endVisit.sickLeaveFrom'),
      sickLeaveTo: optionalText('endVisit.sickLeaveTo'),
      hasSignature: optionalFlag('endVisit.hasSignature'),
    }),
  },
  { error: 'data must be a Source Consultation object.' }
);

export type SourceConsultation = z.infer<typeof sourceConsultationSchema>;

export const consultationSyncMessageSchema = sourceRecordSchema(sourceConsultationSchema);

/** What the EMR holds for a Source Consultation: its Consultation note, deleted or not. */
export type SyncedConsultationNote = {
  id: number;
  isDeleted: boolean;
  sourceVersion: number | null;
  sourceHash: string | null;
};

/** The Visit a Source Consultation belongs to, with what checking and authoring it needs. */
export type ConsultationVisit = {
  id: number;
  patientId: number;
  patientMrn: string;
  checkedInAt: Date;
  doctorUserId: string | null;
  patientSourceId: number | null;
};

export type SyncedNoteValues = {
  plan: string | null;
  status: 'draft' | 'signed';
  signedAt: Date | null;
  objective: string | null;
  noteTypeId: number;
  subjective: string | null;
  assessment: string | null;
};

export type SyncedVitalSignValues = {
  bmi: number | null;
  spo2: number | null;
  notes: string | null;
  heightCm: number | null;
  weightKg: number | null;
  systolic: number | null;
  pulseBpm: number | null;
  respRate: number | null;
  diastolic: number | null;
  painScore: number | null;
  recordedAt: Date;
  temperatureC: number | null;
};

export type SyncedDiagnosisValues = {
  notes: string | null;
  sortOrder: number;
  codeSystem: 'ICD10CM' | 'AYURVEDA';
  diagnosisType: 'PRINCIPAL' | 'SECONDARY';
  diagnosisCodeId: number | null;
  ayurvedaDiagnosisCodeId: number | null;
};

/** A Visit Diagnosis already on the Visit that a Source Consultation does not own. */
export type OtherVisitDiagnosis = Pick<
  SyncedDiagnosisValues,
  'codeSystem' | 'diagnosisType' | 'diagnosisCodeId' | 'ayurvedaDiagnosisCodeId'
>;

/** Everything one Source Consultation writes under its Visit. */
export type SyncedConsultationValues = {
  visitId: number;
  patientId: number;
  diagnoses: SyncedDiagnosisValues[];
  vitalSigns: SyncedVitalSignValues[];
  authorUserId: string;
  progressNotes: SyncedNoteValues[];
  consultationNote: SyncedNoteValues;
};

/** A Source Consultation whose Visit has not arrived yet, held until Visit Sync brings it in. */
export type ParkedConsultation = {
  stamp: SourceStamp;
  message: unknown;
  visitSourceId: number;
};

export type ConsultationSyncPlan =
  | { action: 'skip'; reason: 'stale'; tenantId: string; stamp: SourceStamp; noteId?: number }
  | { action: 'record-removal'; tenantId: string; stamp: SourceStamp }
  | { action: 'park'; tenantId: string; parked: ParkedConsultation }
  | {
      action: 'write';
      tenantId: string;
      stamp: SourceStamp;
      values: SyncedConsultationValues;
    }
  | { action: 'remove'; tenantId: string; stamp: SourceStamp; noteId: number };

export type ConsultationSyncOutcome = {
  outcome: 'created' | 'updated' | 'removed' | 'skipped' | 'parked';
  sourceId: number;
  noteId: number | null;
};
