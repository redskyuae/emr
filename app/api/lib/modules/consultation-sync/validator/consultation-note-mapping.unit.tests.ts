import { describe, expect, it } from 'vitest';

import {
  consultationSyncMessageSchema,
  type SourceConsultation,
} from '../schemas/consultation-sync-schema';
import { consultationNoteSections, progressNoteTexts } from './consultation-note-mapping';

function source(data: Record<string, unknown> = {}): SourceConsultation {
  const parsed = consultationSyncMessageSchema.parse({
    sourceId: 14988,
    sourceVersion: 1,
    hash: 'a'.repeat(64),
    operation: 'upsert',
    data: { visitSourceId: 15074, patientSourceId: 9001, ...data },
  });

  if (parsed.operation !== 'upsert') {
    throw new Error('expected an upsert');
  }

  return parsed.data;
}

describe('consultationNoteSections', () => {
  it('should leave every section null when the consultation says nothing', () => {
    expect(consultationNoteSections(source())).toEqual({
      plan: null,
      objective: null,
      subjective: null,
      assessment: null,
    });
  });

  it('should write the current illness first, with its HPI details', () => {
    const { subjective } = consultationNoteSections(
      source({
        illnesses: [
          { chiefComplaint: 'Headache', location: 'Frontal', isCurrent: false },
          {
            chiefComplaint: 'Low back pain',
            location: 'Lumbar',
            duration: '3 days',
            isCurrent: true,
          },
        ],
      }),
      {}
    );

    expect(subjective).toBe(
      [
        '**Chief complaint:**\n\nLow back pain\nHeadache',
        '**Present condition / HPI:**\n\nLow back pain:\nLocation: Lumbar\nDuration: 3 days\n\nHeadache:\nLocation: Frontal',
      ].join('\n\n')
    );
  });

  it('should not repeat the complaint in the HPI of a single illness', () => {
    const { subjective } = consultationNoteSections(
      source({ illnesses: [{ chiefComplaint: 'Low back pain', severity: '7/10' }] }),
      {}
    );

    expect(subjective).toContain('**Present condition / HPI:**\n\nSeverity: 7/10');
  });

  it('should write review of systems, medical, family and social history', () => {
    const { subjective } = consultationNoteSections(
      source({
        reviewOfSystems: {
          resp: { status: 'Abnormal', notes: 'Wheeze' },
          eyes: { status: 'Normal', notes: null },
          skin: { status: null, notes: null },
          enteredAt: '2026-11-24T09:00:00',
        },
        pfsh: {
          medical: { priorIllness: 'Asthma' },
          family: { diseasesOfFamilyMember: { answer: 'Yes', notes: 'Father: diabetes' } },
          social: { useOfDrugOrAlcohol: 'None' },
        },
        endVisit: { presentingComplaint: 'Back pain after lifting' },
      }),
      {}
    );

    expect(subjective).toContain('**Presenting complaint:**\n\nBack pain after lifting');
    expect(subjective).toContain(
      '**Review of systems:**\n\nEyes: Normal\nRespiratory: Abnormal — Wheeze'
    );
    expect(subjective).not.toContain('Skin');
    expect(subjective).toContain('**Past medical history:**\n\nPrior illness details: Asthma');
    expect(subjective).toContain(
      '**Family / social history:**\n\nDiseases of family members: Yes — Father: diabetes\nDrug or alcohol use: None'
    );
  });

  it('should write the examination with prakriti and vikriti in blocks of their own', () => {
    const { objective } = consultationNoteSections(
      source({
        physicalExam: {
          musculo: { status: 'Abnormal', notes: 'Paraspinal spasm' },
          ayurveda: { prakriti: 'Vata-Pitta', vikriti: 'Vata', nadiPulse: 'Vata', lmp: null },
        },
        endVisit: { examinationFinding: 'Tender L4-L5' },
      }),
      {}
    );

    expect(objective).toBe(
      [
        '**Examination / red flags:**\n\nMusculoskeletal: Abnormal — Paraspinal spasm',
        '**Examination findings:**\n\nTender L4-L5',
        '**Prakriti:**\n\nVata-Pitta',
        '**Vikriti / body condition:**\n\nVata',
        '**Ayurvedic examination:**\n\nNadi (pulse): Vata',
      ].join('\n\n')
    );
  });

  it('should write the impression, remarks and diagnoses no master holds', () => {
    const { assessment } = consultationNoteSections(
      source({ impression: 'Lumbar strain.', diagnosisRemarks: 'Mechanical' }),
      {
        unmatched: [
          { code: 'XYZ1', description: 'Unknown code', narrative: null },
          { code: null, description: 'Described only', narrative: 'Described only' },
        ],
      }
    );

    expect(assessment).toBe(
      [
        '**Impression:**\n\nLumbar strain.',
        '**Diagnosis remarks:**\n\nMechanical',
        '**Diagnoses not in the master:**\n\nXYZ1 — Unknown code\nDescribed only',
      ].join('\n\n')
    );
  });

  it('should write the plan, recommendation and sick leave only when granted', () => {
    const granted = consultationNoteSections(
      source({
        plan: 'Rest, physiotherapy.',
        endVisit: {
          recommendation: 'Review in a week',
          sickLeave: true,
          sickLeaveFrom: '2026-11-24',
          sickLeaveTo: '2026-11-26',
        },
      }),
      {}
    );
    const refused = consultationNoteSections(
      source({ endVisit: { sickLeave: false, sickLeaveFrom: '2026-11-24' } }),
      {}
    );

    expect(granted.plan).toBe(
      [
        '**Plan:**\n\nRest, physiotherapy.',
        '**Recommendation:**\n\nReview in a week',
        '**Sick leave:**\n\nGranted from 2026-11-24 to 2026-11-26',
      ].join('\n\n')
    );
    expect(refused.plan).toBeNull();
  });
});

describe('progressNoteTexts', () => {
  it('should return the text of each procedure note that has any, in order', () => {
    expect(
      progressNoteTexts(
        source({
          procedureNotes: [
            { id: 1, text: 'Abhyanga done' },
            { id: 2, text: '  ' },
            { text: 'Swedana' },
          ],
        })
      )
    ).toEqual(['Abhyanga done', 'Swedana']);
  });

  it('should keep the words of a heading but drop its bold, so the Visit Summary cannot misread it', () => {
    expect(
      progressNoteTexts(
        source({
          procedureNotes: [
            { text: '**Treatment response:**\n\nTolerated well' },
            { text: 'Reviewed **Chief complaint:** back pain, **not a heading**' },
          ],
        })
      )
    ).toEqual([
      'Treatment response:\n\nTolerated well',
      'Reviewed Chief complaint: back pain, **not a heading**',
    ]);
  });

  it('should unbold headings that unbolding once would leave bold', () => {
    const [treatment, consultation] = progressNoteTexts(
      source({
        procedureNotes: [
          { text: '****Treatment response:****\n\nTolerated well' },
          { text: 'Seen. ******Chief complaint:****** back pain, **urgent**' },
        ],
      })
    );

    expect(treatment).toBe('Treatment response:\n\nTolerated well');
    expect(consultation).toBe('Seen. Chief complaint: back pain, **urgent**');
    expect(`${treatment}${consultation}`).not.toMatch(/\*\*[^*\n]+:\*\*/);
  });

  it('should never write a Treatment Session note heading', () => {
    const [text] = progressNoteTexts(source({ procedureNotes: [{ text: 'Abhyanga done' }] }));

    expect(text.startsWith('**Treatment response:**')).toBe(false);
  });
});
