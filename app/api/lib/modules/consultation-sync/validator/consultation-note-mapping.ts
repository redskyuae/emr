import {
  AYURVEDA_EXAM_LABELS,
  FAMILY_HISTORY_LABELS,
  MEDICAL_HISTORY_LABELS,
  PHYSICAL_EXAM_LABELS,
  REVIEW_OF_SYSTEMS_LABELS,
  SOCIAL_HISTORY_LABELS,
  type SourceConsultation,
} from '../schemas/consultation-sync-schema';

// Headings written as `**Label:**` blocks, the format the Visit's consultation form writes and
// the Visit Summary reads back. Where a block means the same as one of the form's, it carries
// the form's label (CONSULTATION_LABELS in app/(protected)/visits/[id]/_utils/
// doctor-consultation-note.ts), so the Summary shows it in the same place.
const LABELS = {
  chiefComplaint: 'Chief complaint',
  hpi: 'Present condition / HPI',
  medicalHistory: 'Past medical history',
  familySocialHistory: 'Family / social history',
  examination: 'Examination / red flags',
  prakriti: 'Prakriti',
  vikriti: 'Vikriti / body condition',
  presentingComplaint: 'Presenting complaint',
  reviewOfSystems: 'Review of systems',
  examinationFindings: 'Examination findings',
  ayurvedicExamination: 'Ayurvedic examination',
  impression: 'Impression',
  diagnosisRemarks: 'Diagnosis remarks',
  unmatchedDiagnoses: 'Diagnoses not in the master',
  overLimitDiagnoses: 'Diagnoses over the Visit limit',
  onVisitDiagnoses: 'Notes on diagnoses already on the Visit',
  plan: 'Plan',
  recommendation: 'Recommendation',
  sickLeave: 'Sick leave',
} as const;

const HPI_LABELS = {
  location: 'Location',
  quality: 'Quality',
  severity: 'Severity',
  duration: 'Duration',
  timing: 'Timing',
  context: 'Context',
  modifyingFactor: 'Modifying factors',
  associatedSymptom: 'Associated symptoms',
} as const;

type Illness = SourceConsultation['illnesses'][number];

/**
 * A diagnosis written into the Assessment rather than recorded as a Visit Diagnosis: its code
 * names nothing in the Tenant's Diagnosis Code masters, the Visit has no room left for it, or
 * the Visit already has its code (from the EMR or another consultation) and it brings a
 * narrative, which the Visit's own row is not changed to hold.
 */
export type NotedDiagnosis = {
  code: string | null;
  narrative: string | null;
  description: string | null;
};

// "code — description — narrative", leaving out what is missing or says the same again.
function diagnosisLine(diagnosis: NotedDiagnosis) {
  const description = diagnosis.description ?? diagnosis.narrative;
  const narrative = diagnosis.narrative === description ? null : diagnosis.narrative;

  return [diagnosis.code, description, narrative].filter(Boolean).join(' — ');
}

type ConsultationNoteSections = {
  plan: string | null;
  objective: string | null;
  subjective: string | null;
  assessment: string | null;
};

function labelled(label: string, value: string | null) {
  return value ? `**${label}:**\n\n${value}` : null;
}

function joinBlocks(blocks: (string | null)[]) {
  return blocks.filter(Boolean).join('\n\n') || null;
}

function lines(entries: (string | null)[]) {
  return entries.filter(Boolean).join('\n') || null;
}

function line(label: string, value: string | null) {
  return value ? `${label}: ${value}` : null;
}

// Each labelled field of a group, in the order its labels list them.
function labelledLines<K extends string>(
  labels: Record<K, string>,
  values: Partial<Record<NoInfer<K>, string | null>> | null | undefined
) {
  return (Object.keys(labels) as K[]).map((key) => line(labels[key], values?.[key] ?? null));
}

function findingLines<K extends string>(
  labels: Record<K, string>,
  findings:
    | Partial<Record<NoInfer<K>, { status: string | null; notes: string | null } | null>>
    | null
    | undefined
) {
  return (Object.keys(labels) as K[]).map((key) => {
    const finding = findings?.[key];
    const value = [finding?.status, finding?.notes].filter(Boolean).join(' — ');

    return line(labels[key], value || null);
  });
}

// The current illness first; the Source System's order otherwise.
function orderedIllnesses(illnesses: Illness[]) {
  return [...illnesses].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
}

function hpi(illnesses: Illness[]) {
  const several = illnesses.length > 1;
  const blocks = illnesses.map((illness) => {
    const details = lines(labelledLines(HPI_LABELS, illness));

    // With several illnesses, each block opens with the complaint it describes.
    return several && details && illness.chiefComplaint
      ? `${illness.chiefComplaint}:\n${details}`
      : details;
  });

  return blocks.filter(Boolean).join('\n\n') || null;
}

function subjective(source: SourceConsultation) {
  const illnesses = orderedIllnesses(source.illnesses);
  const pfsh = source.pfsh;
  const family = (Object.keys(FAMILY_HISTORY_LABELS) as (keyof typeof FAMILY_HISTORY_LABELS)[]).map(
    (key) => {
      const answer = pfsh?.family?.[key];
      const value = [answer?.answer, answer?.notes].filter(Boolean).join(' — ');

      return line(FAMILY_HISTORY_LABELS[key], value || null);
    }
  );

  return joinBlocks([
    labelled(LABELS.chiefComplaint, lines(illnesses.map((illness) => illness.chiefComplaint))),
    labelled(LABELS.presentingComplaint, source.endVisit?.presentingComplaint ?? null),
    labelled(LABELS.hpi, hpi(illnesses)),
    labelled(
      LABELS.reviewOfSystems,
      lines(findingLines(REVIEW_OF_SYSTEMS_LABELS, source.reviewOfSystems))
    ),
    labelled(LABELS.medicalHistory, lines(labelledLines(MEDICAL_HISTORY_LABELS, pfsh?.medical))),
    labelled(
      LABELS.familySocialHistory,
      lines([...family, ...labelledLines(SOCIAL_HISTORY_LABELS, pfsh?.social)])
    ),
  ]);
}

// Prakriti and vikriti keep blocks of their own; the other Ayurveda fields share one.
const OTHER_AYURVEDA_LABELS = Object.fromEntries(
  Object.entries(AYURVEDA_EXAM_LABELS).filter(([key]) => key !== 'prakriti' && key !== 'vikriti')
) as Record<Exclude<keyof typeof AYURVEDA_EXAM_LABELS, 'prakriti' | 'vikriti'>, string>;

function objective(source: SourceConsultation) {
  const exam = source.physicalExam;
  const ayurveda = exam?.ayurveda;

  return joinBlocks([
    labelled(LABELS.examination, lines(findingLines(PHYSICAL_EXAM_LABELS, exam))),
    labelled(LABELS.examinationFindings, source.endVisit?.examinationFinding ?? null),
    labelled(LABELS.prakriti, ayurveda?.prakriti ?? null),
    labelled(LABELS.vikriti, ayurveda?.vikriti ?? null),
    labelled(LABELS.ayurvedicExamination, lines(labelledLines(OTHER_AYURVEDA_LABELS, ayurveda))),
  ]);
}

export type NotedDiagnoses = {
  onVisit?: NotedDiagnosis[];
  unmatched?: NotedDiagnosis[];
  overLimit?: NotedDiagnosis[];
};

function assessment(source: SourceConsultation, noted: NotedDiagnoses) {
  const diagnoses = (list: NotedDiagnosis[] = []) => lines(list.map(diagnosisLine));

  return joinBlocks([
    labelled(LABELS.impression, source.impression),
    labelled(LABELS.diagnosisRemarks, source.diagnosisRemarks),
    labelled(LABELS.unmatchedDiagnoses, diagnoses(noted.unmatched)),
    labelled(LABELS.overLimitDiagnoses, diagnoses(noted.overLimit)),
    labelled(LABELS.onVisitDiagnoses, diagnoses(noted.onVisit)),
  ]);
}

function sickLeave(endVisit: SourceConsultation['endVisit']) {
  if (!endVisit?.sickLeave) {
    return null;
  }

  const period = [
    endVisit.sickLeaveFrom ? `from ${endVisit.sickLeaveFrom}` : null,
    endVisit.sickLeaveTo ? `to ${endVisit.sickLeaveTo}` : null,
  ].filter(Boolean);

  return period.length > 0 ? `Granted ${period.join(' ')}` : 'Granted';
}

function plan(source: SourceConsultation) {
  return joinBlocks([
    labelled(LABELS.plan, source.plan),
    labelled(LABELS.recommendation, source.endVisit?.recommendation ?? null),
    labelled(LABELS.sickLeave, sickLeave(source.endVisit)),
  ]);
}

/** The Consultation note's SOAP sections, as labelled blocks; a section with nothing is null. */
export function consultationNoteSections(
  source: SourceConsultation,
  notedDiagnoses: NotedDiagnoses = {}
): ConsultationNoteSections {
  return {
    plan: plan(source),
    objective: objective(source),
    subjective: subjective(source),
    assessment: assessment(source, notedDiagnoses),
  };
}

// A `**Label:**` heading, the marker the Visit Summary classifies notes by.
const HEADING_PATTERN = /\*\*([^*\n]+):\*\*/g;

// Unbolds headings until none is left: unbolding "****Chief complaint:****" once leaves
// "**Chief complaint:**", so one pass is not enough. Each pass removes four asterisks, so this
// ends; bold that is not a heading ("**urgent**") is left as it is.
function withoutHeadings(text: string) {
  let current = text;
  let next = current.replace(HEADING_PATTERN, '$1:');

  while (next !== current) {
    current = next;
    next = current.replace(HEADING_PATTERN, '$1:');
  }

  return current;
}

/**
 * The text of each Progress Note, one per procedure note that has any. The Visit Summary tells
 * notes apart by their headings, not their type (a Treatment Session note is a PROG note too):
 * one starting `**Treatment response:**` is a Treatment Session record, and one holding
 * `**Chief complaint:**` a consultation. So a heading in procedure text keeps its words but
 * loses its bold, and the note always reads as the Progress Note it is.
 */
export function progressNoteTexts(source: SourceConsultation): string[] {
  return source.procedureNotes.flatMap((note) => (note.text ? [withoutHeadings(note.text)] : []));
}
