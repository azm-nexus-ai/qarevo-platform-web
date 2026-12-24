import type { PublishedClinicalRecord } from '../../lib/clinical-record'

export const consultation = '66666666-6666-4666-8666-666666666666'
export const workspace = '/doctor/workspace/' + consultation
export const original: PublishedClinicalRecord = {
  id: '77777777-7777-4777-8777-777777777777', episode_id: '88888888-8888-4888-8888-888888888888',
  consultation_id: consultation, revision: 1, version: 5, language: 'en', summary: 'Synthetic original',
  history: 'Synthetic history', findings: 'Synthetic findings', assessment: 'Synthetic assessment',
  plan: 'Synthetic plan', safety_net: 'Synthetic follow up', amendment_reason: null,
  authored_by: 'synthetic-doctor', approved_by: 'synthetic-doctor', published_at: '2030-07-10T08:00:00Z',
  created_at: '2030-07-10T07:45:00Z', updated_at: '2030-07-10T08:00:00Z',
}
export const correctionId = '99999999-9999-4999-8999-999999999999'
