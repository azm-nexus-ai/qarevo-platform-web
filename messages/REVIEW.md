# Wording that needs professional review

The message files are written by engineering. Before production, these groups need review by a native-speaking professional in the field. The final MVP report lists any that are still open.

| Area | Keys | Reviewer |
| --- | --- | --- |
| Medical wording (symptoms, red flags, consultation, certificates) | `consultation.*`, `safety.*`, `certificates.*` once converted | Clinician |
| Physician clinical record form (field names, guidance and validation) | `recordEditor.fields.*`, `recordEditor.fieldRequired`, `recordEditor.fieldTooLong` | Clinician |
| Prescription and care plan form problems | `doctorAuthoring.problem*` | Clinician |
| Clinician triage: urgency levels, their hints and order, safety-check results (placeholders until the medical lead confirms the levels, deliverable 57) | `doctorTriage.level.*`, `doctorTriage.form.*`, `doctorTriage.safety.*`, `doctorTriage.intro` | Clinician |
| Prices and fees (PAngV, GOÄ references, self-pay confirmation, the owner's self-pay price, what settlement counts of a call) | `booking.price.*`, `verification.fee.*`, `callAttendance.finalNote`, `callAttendance.openNote`, `settlement.*` once converted | Legal / tax advisor |
| GOÄ fee codes on the physician's appointment page and the billing step of the case status line: multiplier, reason and release wording, the German code descriptions served by the API (short summaries, not the official wording) and the fee-code refusals (deliverable 62) | `doctorAppointment.fees.*`, `doctorConsultation.caseStatus.billing*`, `doctorConsultation.caseStatus.openFees`, `clientErrors.fee*` | Billing expert (GOÄ) |
| Legal notices and consent wording | any key ending in `Consent`, `Notice` or `Terms` | Legal |

Legal documents (platform agreement, AVV, patient terms, privacy notice) and clinical safety content are not here: the API serves them per locale.
