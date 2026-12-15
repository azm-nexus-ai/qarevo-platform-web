/**
 * Error text for people, in the interface language.
 *
 * Browser code in lib/ cannot use next-intl hooks, and the API writes its refusals in English. The
 * root layout registers a translator (components/i18n/ErrorTranslator) whenever the interface is
 * not English, and `getApiErrorDetail` (lib/api) applies it:
 * - a message lib/ code wrote (also one it put in an ApiError) is looked up here by its English wording;
 * - an API refusal with a known `error_code` gets its translated reason.
 * Messages live in the `clientErrors` namespace. tests/client-errors.test.cjs checks that every
 * message thrown in lib/ is listed, so a new one cannot reach a German reader untranslated.
 */

/** English message written in lib/ → `clientErrors` key. */
export const CLIENT_MESSAGES: Readonly<Record<string, string>> = {
  'This session does not belong to this portal.': 'sessionWrongPortal',
  'Your account changed in another tab. Reload this page.': 'accountChangedOtherTab',
  'Your session changed. Sign in again before saving.': 'sessionChangedSignIn',
  'Passkey registration was cancelled.': 'passkeyRegistrationCancelled',
  'Passkey sign-in was cancelled.': 'passkeySignInCancelled',
  'This browser does not support passkeys.': 'passkeyUnsupported',
  'The server could not establish a secure session. Please sign in again.': 'secureSessionFailed',
  'Your page changed. Return to the original portal and retry.': 'pageChanged',
  'Your session changed in another tab. Reload this page.': 'sessionChangedOtherTab',
  'Your session changed. Reload this page.': 'sessionChanged',
  "We couldn't renew your session right now. Please try again shortly.": 'sessionRenewalFailed',
  'Automatic session renewal requires a current browser on HTTPS or localhost. Your draft has been kept.': 'sessionRenewalUnsupported',
  'Secure request verification is unavailable. Please retry.': 'requestVerificationUnavailable',
  'Secure sessions require a current browser on HTTPS or localhost. Please update your browser.': 'secureSessionUnsupported',
  'The appointment time could not be verified. Please choose another time.': 'slotUnverified',
  'This appointment time is no longer available. Go back and choose another time.': 'slotGone',
  'Invalid appointment time': 'invalidAppointmentTime',
  'Confirm your clinical session before creating this record.': 'clinicalSessionUnconfirmed',
  'The creation details could not be prepared. Review the form and try again.': 'creationNotPrepared',
  'Enter a valid local date and time. This time may not exist because the clocks change.': 'localTimeInvalid',
  'This local time occurs twice because the clocks change. Choose an unambiguous time or leave the existing scheduled time unchanged.': 'localTimeAmbiguous',
  'Invalid absence reference or page.': 'absenceReferenceInvalid',
  'Reload the current record before saving.': 'reloadBeforeSaving',
  'Choose a photo of at least 16 × 16 pixels.': 'photoTooSmall',
  'This photo could not be read. Choose another file.': 'photoUnreadable',
  'This photo is too detailed to upload. Choose another one.': 'photoTooDetailed',
  'Your browser could not prepare this photo. Try another browser.': 'photoBrowserFailed',
  'Choose a JPEG, PNG, WebP or HEIC photo.': 'photoType',
  'This file is empty. Choose another photo.': 'photoEmpty',
  'Choose a photo smaller than 20 MB.': 'photoTooLarge',
  'This browser cannot read HEIC photos. Choose a JPEG or PNG, or change your camera to “Most compatible”.': 'photoHeic',
  'This document link has expired. Request fresh access.': 'documentLinkExpired',
  'Document access could not be verified. Close this dialog, refresh the requests and try again.': 'documentAccessUnverified',
  'Session status is unavailable. Please retry.': 'sessionStatusUnavailable',
  'Enter a valid verification email address.': 'verificationEmailInvalid',
  'Sign-in provider availability could not be verified.': 'socialAvailabilityUnverified',
  'The sign-in portal does not match this account.': 'socialPortalMismatch',
  'The sign-in provider returned an invalid callback URL. Ask the administrator to correct this environment’s provider configuration.': 'socialCallbackInvalid',
  'This sign-in provider is configured for a different environment. Use the matching web site and API, or ask the administrator to correct the callback origin.': 'socialWrongEnvironment',
  'This sign-in request expired or does not match this browser tab. Start again.': 'socialRequestExpired',
  'This sign-in request is missing. Start again in this browser tab.': 'socialRequestMissing',
  'Unexpected sign-in provider destination.': 'socialDestinationUnexpected',
  'No camera was found. You can continue with audio.': 'noCamera',
  'No microphone was found. Connect a microphone and retry.': 'noMicrophone',
  'The read status could not be confirmed. Please retry.': 'readStatusUnconfirmed',
  'Your session has expired. Please sign in again.': 'sessionExpired',
  'The service returned an unexpected response. Please retry.': 'unexpectedResponse',
  'This record has no usable write version. Reload the saved records, then reopen it before saving or deleting.': 'recordVersionMissing',
  'Choose a non-empty medical document.': 'medicalDocumentEmpty',
  'Choose a file of 3 MB or smaller. Larger uploads are not supported in this development environment.': 'medicalDocumentTooLarge',
}

/** API `error_code` of a refusal a person can meet → `clientErrors` key. */
export const REFUSAL_CODES: Readonly<Record<string, string>> = {
  // Clinician triage (doctor portal). EPISODE_NOT_FOUND and CONSENT_REQUIRED come only from the triage routes.
  TRIAGE_FORBIDDEN: 'triageForbidden', CONSENT_REQUIRED: 'triageConsentRequired', TRIAGE_CLOSED: 'triageClosed',
  TRIAGE_STALE: 'triageStale', EPISODE_UNAVAILABLE: 'triageEpisodeUnavailable', TRIAGE_UNAVAILABLE: 'triageUnavailable',
  TRIAGE_CONTEXT_MISMATCH: 'triageContextMismatch', TRIAGE_UNCONFIRMED: 'triageUnconfirmed', EPISODE_NOT_FOUND: 'triageCaseNotFound',
  BOOKING_TIME_PAST: 'bookingTimePast', BOOKING_TIME_TAKEN: 'bookingTimeTaken', BOOKING_CONFLICTS_EXISTING: 'bookingConflictsExisting',
  EPISODE_ALREADY_BOOKED: 'episodeAlreadyBooked', BOOKING_CHANGED: 'bookingChanged', BOOKING_SERVICE_UNAVAILABLE: 'bookingServiceUnavailable',
  TREATING_ENTITY_NOT_BOOKABLE: 'treatingEntityNotBookable', TREATING_ENTITY_REQUIRED: 'treatingEntityRequired',
  SELF_PAY_PRICE_CONFIRMATION_REQUIRED: 'selfPayPriceConfirmationRequired',
  // Clinical records: authoring, publication, completion and publication history.
  RECORD_CONTEXT_MISMATCH: 'recordContextMismatch', RECORD_CONSULTATION_MISMATCH: 'recordConsultationMismatch',
  RECORD_NOT_EDITABLE: 'recordNotEditable', PUBLICATION_VERSION_MISMATCH: 'publicationVersionMismatch',
  PUBLICATION_UNCONFIRMED: 'publicationUnconfirmed', CONSULTATION_EPISODE_MISSING: 'consultationEpisodeMissing',
  CONSULTATION_NOT_STARTED: 'consultationNotStarted', APPOINTMENT_NOT_COMPLETABLE: 'appointmentNotCompletable',
  VIDEO_SESSION_ACTIVE: 'videoSessionActive', CLINICAL_RECORD_REQUEST_REFUSED: 'clinicalRecordRequestRefused',
  CLINICAL_RECORD_SERVICE_UNAVAILABLE: 'clinicalRecordServiceUnavailable',
  CLINICAL_RECORD_ACCESS_DENIED: 'clinicalRecordAccessDenied', PUBLICATION_NOT_FOUND: 'publicationNotFound',
  PUBLICATION_HISTORY_CONFLICT: 'publicationHistoryConflict',
  CLINICAL_RECORD_ACCESS_ENDED: 'clinicalRecordAccessEnded',
  PUBLICATION_REQUEST_INVALID: 'publicationRequestInvalid',
  PUBLICATION_HISTORY_UNAVAILABLE: 'publicationHistoryUnavailable',
  VIDEO_CONSULTATION_CLOSED: 'videoConsultationClosed', VIDEO_APPOINTMENT_INACTIVE: 'videoAppointmentInactive', VIDEO_ROOM_NOT_OPEN: 'videoRoomNotOpen',
  VIDEO_WINDOW_ENDED: 'videoWindowEnded', VIDEO_CALL_ENDED: 'videoCallEnded', VIDEO_RECORD_UNVERIFIED: 'videoRecordUnverified',
  VIDEO_END_NOT_ALLOWED: 'videoEndNotAllowed', EPISODE_CONSENT_REQUIRED: 'episodeConsentRequired', EPISODE_AI_CONSENT_MISSING: 'episodeAiConsentMissing',
  EPISODE_CLOSED: 'episodeClosed', PHONE_ALREADY_REGISTERED: 'phoneAlreadyRegistered', EMAIL_CHANGE_UNAVAILABLE: 'emailChangeUnavailable',
  PROFILE_CONFLICT: 'profileConflict', PASSKEY_ALREADY_REGISTERED: 'passkeyAlreadyRegistered',
  PUBLICATION_RECEIPT_MISMATCH: 'publicationReceiptMismatch', RECORD_REVIEW_REQUIRED: 'recordReviewRequired',
  RECORD_NOT_PUBLISHED: 'recordNotPublished', COMPLETION_UNCONFIRMED: 'completionUnconfirmed',
  // Booking calendar, profile images, uploads, medication reports, social sign-in and work certificates.
  CLINICIAN_ABSENCE_INVALID: 'clinicianAbsenceInvalid', CLINICIAN_CALENDAR_INCOMPLETE: 'clinicianCalendarIncomplete',
  BOOKING_TIME_NOT_PUBLISHED: 'bookingTimeNotPublished', BOOKING_TIME_UNAVAILABLE: 'bookingTimeUnavailable',
  PROFILE_IMAGE_TYPE: 'profileImageType', PROFILE_IMAGE_TOO_LARGE: 'profileImageTooLarge',
  PROFILE_IMAGE_DIMENSIONS: 'profileImageDimensions', PROFILE_IMAGE_ANIMATED: 'profileImageAnimated',
  PROFILE_IMAGE_UNREADABLE: 'profileImageUnreadable', PROFILE_IMAGE_EXTERNAL_URL: 'profileImageExternalUrl',
  UPLOAD_ID_REUSED: 'uploadIdReused', DOCUMENT_CHANGE_UNCONFIRMED: 'documentChangeUnconfirmed',
  FILE_STORAGE_UNAVAILABLE: 'fileStorageUnavailable', UPLOAD_CHANGED: 'uploadChanged',
  UPLOAD_UNCONFIRMED: 'uploadUnconfirmed', DOCUMENT_DELETE_NOT_ALLOWED: 'documentDeleteNotAllowed',
  LAB_RESULT_NOTE_TOO_LONG: 'labResultNoteTooLong', MEDICATION_ID_MISMATCH: 'medicationIdMismatch',
  MEDICATION_AMBIGUOUS: 'medicationAmbiguous', MEDICATION_NEEDS_CLARIFICATION: 'medicationNeedsClarification',
  ADHERENCE_REPORT_INVALID: 'adherenceReportInvalid', SOCIAL_PROVIDER_UNAVAILABLE: 'socialProviderUnavailable',
  SOCIAL_SIGN_IN_EXPIRED: 'socialRequestExpired', SOCIAL_SIGN_IN_UNVERIFIED: 'socialSignInUnverified',
  SOCIAL_IDENTITY_IN_USE: 'socialIdentityInUse', SOCIAL_PROVIDER_ALREADY_LINKED: 'socialProviderAlreadyLinked',
  SOCIAL_IDENTITY_CONFLICT: 'socialIdentityConflict', SOCIAL_PORTAL_NOT_ALLOWED: 'socialPortalNotAllowed',
  WORK_CERTIFICATE_TOO_EARLY: 'workCertificateTooEarly', WORK_CERTIFICATE_KIND_REQUIRED: 'workCertificateKindRequired',
  WORK_CERTIFICATE_DATES_INVERTED: 'workCertificateDatesInverted',
  // Practice lifecycle, invitations and memberships; administrator time-off and approval decisions.
  RELOAD_REQUIRED: 'reloadRequired', PRACTICE_OWNER_REQUIRED: 'practiceOwnerRequired',
  CREATION_REFERENCE_CONFLICT: 'creationReferenceConflict', ADMIN_REASON_INVALID: 'adminReasonInvalid',
  PRACTICE_NOT_DRAFT: 'practiceNotDraft', PRACTICE_NOT_SUBMITTED: 'practiceNotSubmitted',
  PRACTICE_NOT_SUSPENDED: 'practiceNotSuspended', PRACTICE_REVOKE_CLINICIANS_ONLY: 'practiceRevokeCliniciansOnly',
  PRACTICE_INVITATION_DECIDED: 'practiceInvitationDecided', PRACTICE_IDENTITY_REVIEW: 'practiceIdentityReview',
  PRACTICE_SUSPENDED: 'practiceSuspended', PRACTICE_ALREADY_MEMBER: 'practiceAlreadyMember',
  PRACTICE_SCHEDULE_DAYS: 'practiceScheduleDays', TIME_OFF_CHANGED: 'timeOffChanged',
  TIME_OFF_DECISION_RECORDED: 'timeOffDecisionRecorded', TIME_OFF_ALREADY_DECIDED: 'timeOffAlreadyDecided',
  CLINICIAN_EMAIL_UNVERIFIED: 'clinicianEmailUnverified',
  // Codes the API already sent before this list knew them: booking safety and self-pay, practice
  // verification and evidence, administrator accounts, clinical safety content and operations.
  SAFETY_SCREEN_REQUIRED: 'safetyScreenRequired', SAFETY_SCREEN_CHANGED: 'safetyScreenChanged',
  SAFETY_SCREEN_UNAVAILABLE: 'safetyScreenUnavailable', ANSWER_EVERY_QUESTION: 'answerEveryQuestion',
  SELF_PAY_CONFIRMATION_REQUIRED: 'selfPayConfirmationRequired',
  EMAIL_VERIFICATION_NOT_ALLOWED: 'emailVerificationNotAllowed', PORTAL_ACCESS_DENIED: 'socialPortalNotAllowed',
  TWO_FACTOR_SETUP_REQUIRED: 'twoFactorSetupRequired', INDEPENDENT_PRACTICE_EXISTS: 'independentPracticeExists',
  JURISDICTION_UNSUPPORTED: 'jurisdictionUnsupported', TREATING_ENTITY_PORTAL_MISMATCH: 'treatingEntityPortalMismatch',
  TREATING_ENTITY_VERIFICATION_DISABLED: 'treatingEntityVerificationDisabled',
  LEGAL_DOCUMENT_CHANGED: 'legalDocumentChanged', LEGAL_DOCUMENT_UNKNOWN: 'legalDocumentUnknown',
  SELF_PAY_FEE_INVALID: 'selfPayFeeInvalid', EVIDENCE_REQUIREMENT_UNKNOWN: 'evidenceRequirementUnknown',
  EVIDENCE_CLINICIAN_REQUIRED: 'evidenceClinicianRequired', EVIDENCE_TYPE_UNSUPPORTED: 'evidenceTypeUnsupported',
  EVIDENCE_EMPTY: 'evidenceEmpty', EVIDENCE_TOO_LARGE: 'evidenceTooLarge',
  EVIDENCE_STORAGE_UNAVAILABLE: 'fileStorageUnavailable', VERIFICATION_NO_CLINICIANS: 'verificationNoClinicians',
  VERIFICATION_INCOMPLETE: 'verificationIncomplete', VERIFICATION_ALREADY_SUBMITTED: 'verificationAlreadySubmitted',
  VERIFICATION_CHANGED: 'verificationChanged', VERIFICATION_DECIDED: 'verificationDecided',
  VERIFICATION_ENTITY_SUSPENDED: 'verificationEntitySuspended', VERIFICATION_SELF_APPROVAL: 'verificationSelfApproval',
  VERIFICATION_FOUR_EYES: 'verificationFourEyes', ACCOUNT_NOT_FOUND: 'accountNotFound', INVALID_ROLE: 'invalidRole',
  INVALID_STATUS: 'invalidStatus', ADMIN_ROLE_NOT_PERMITTED: 'adminRoleNotPermitted', OWN_ACCOUNT: 'ownAccount',
  REASON_REQUIRED: 'reasonRequired', NOT_ACTIVE: 'accountNotSuspendable', NOT_SUSPENDED: 'accountNotSuspended',
  DELETION_PENDING: 'deletionPending', NO_DELETION_PENDING: 'noDeletionPending',
  CONFIRMATION_MISMATCH: 'confirmationMismatch', CONTACT_DATA_ERASED: 'contactDataErased',
  ERASURE_NOT_ENABLED: 'erasureNotEnabled', ERASURE_PLAN_CHANGED: 'erasurePlanChanged',
  CLINICAL_SAFETY_DISABLED: 'clinicalSafetyDisabled',
  CLINICAL_CONTENT_PERMISSION_REQUIRED: 'clinicalContentPermissionRequired',
  INVALID_SAFETY_CONTENT: 'invalidSafetyContent', VERSION_CHANGED: 'versionChanged', CONTENT_CHANGED: 'contentChanged',
  FOUR_EYES_REQUIRED: 'fourEyesRequired', TIME_OFF_APPOINTMENT_CONFLICT: 'timeOffAppointmentConflict',
  SETTLEMENT_DISABLED: 'settlementDisabled', DOCUMENT_STORAGE_NOT_CONFIGURED: 'documentStorageNotConfigured',
  // Clinical records, lab plans, clinical-content versions and settlement statements
  INTAKE_ALREADY_SUBMITTED: 'intakeAlreadySubmitted', LAB_NAME_REQUIRED: 'labNameRequired',
  LAB_VISIT_TIME_INVALID: 'labVisitTimeInvalid', AVAILABILITY_SETTINGS_INCOMPLETE: 'availabilitySettingsIncomplete',
  SAVED_RECORD_NEEDS_REVIEW: 'savedRecordNeedsReview', LAB_RESULT_CHANGED: 'labResultChanged',
  PERMISSION_ALREADY_HELD: 'permissionAlreadyHeld', VERSION_STATUS_NOT_ALLOWED: 'versionStatusNotAllowed',
  VERSION_CREATED_CONCURRENTLY: 'versionCreatedConcurrently', SETTLEMENT_PERIOD_INVALID: 'settlementPeriodInvalid',
  STATEMENT_ALREADY_ISSUED: 'statementAlreadyIssued', STATEMENT_EMPTY: 'statementEmpty',
  // Passwords, passkeys, uploads, messages and the admin delivery queues
  CURRENT_PASSWORD_INCORRECT: 'currentPasswordIncorrect', PASSWORD_UNCHANGED: 'passwordUnchanged',
  PASSKEY_CHALLENGE_INVALID: 'passkeyChallengeInvalid', PASSKEY_CHALLENGE_EXPIRED: 'passkeyChallengeExpired',
  PASSKEY_RESPONSE_INVALID: 'passkeyResponseInvalid', FILE_EMPTY: 'fileEmpty', FILE_TOO_LARGE: 'fileTooLarge',
  FILE_TYPE_UNSUPPORTED: 'fileTypeUnsupported', SETTLEMENT_STATEMENT_CHANGED: 'settlementStatementChanged',
  MESSAGE_RECIPIENT_REQUIRED: 'messageRecipientRequired', INSURANCE_ALREADY_EXISTS: 'insuranceAlreadyExists',
  CLINICIAN_BOOKING_NOT_AVAILABLE: 'clinicianBookingNotAvailable',
  CLINICAL_DELIVERY_DISABLED: 'clinicalDeliveryDisabled', CLINICAL_DELIVERY_IN_PROGRESS: 'clinicalDeliveryInProgress',
  WORKFLOW_RECONCILIATION_DISABLED: 'workflowReconciliationDisabled',
  WORKFLOW_DELIVERY_UNAVAILABLE: 'workflowDeliveryUnavailable',
  PUBLICATION_RECIPIENT_UNAVAILABLE: 'publicationRecipientUnavailable',
  // Documents shared with an appointment
  APPOINTMENT_DOCUMENTS_DISABLED: 'appointmentDocumentsDisabled', DOCUMENT_NOT_SHAREABLE: 'documentNotShareable',
  APPOINTMENT_DOCUMENTS_CLOSED: 'appointmentDocumentsClosed', APPOINTMENT_DOCUMENT_LIMIT: 'appointmentDocumentLimit',
  DOCUMENT_ACCESS_UNRECORDED: 'documentAccessUnrecorded',
  APPOINTMENT_COMPLETES_IN_WORKSPACE: 'appointmentCompletesInWorkspace', CANCELLATION_REASON_REQUIRED: 'cancellationReasonRequired',
  APPOINTMENT_NOT_CHANGEABLE: 'appointmentNotChangeable', NO_SHOW_TOO_EARLY: 'noShowTooEarly', PATIENT_JOINED_VIDEO: 'patientJoinedVideo',
  APPOINTMENT_STATUS_NOT_ALLOWED: 'appointmentStatusNotAllowed',
  // GOÄ fee codes for a private or self-pay visit
  FEE_CODES_DISABLED: 'feeCodesDisabled', FEE_VISIT_NOT_HELD: 'feeVisitNotHeld', FEE_COVERAGE_STATUTORY: 'feeCoverageStatutory',
  FEE_VISIT_NOT_STARTED: 'feeVisitNotStarted', FEE_SELECTION_VERSION_REQUIRED: 'feeSelectionVersionRequired',
  FEE_SELECTION_CHANGED: 'feeSelectionChanged', FEE_CODE_UNKNOWN: 'feeCodeUnknown', FEE_CODE_DUPLICATE: 'feeCodeDuplicate',
  FEE_FACTOR_OUT_OF_RANGE: 'feeFactorOutOfRange', FEE_JUSTIFICATION_TOO_LONG: 'feeJustificationTooLong',
  FEE_JUSTIFICATION_REQUIRED: 'feeJustificationRequired', FEE_CODE_COMBINATION: 'feeCodeCombination',
  FEE_SELECTION_RELEASED: 'feeSelectionReleased', FEE_SELECTION_EMPTY: 'feeSelectionEmpty', FEE_CATALOG_NOT_REVIEWED: 'feeCatalogNotReviewed',
  // Reviews of a completed visit
  REVIEW_APPOINTMENT_REQUIRED: 'reviewAppointmentRequired', REVIEW_APPOINTMENT_NOT_COMPLETED: 'reviewAppointmentNotCompleted',
  REVIEW_ALREADY_EXISTS: 'reviewAlreadyExists', REVIEW_NOT_FOUND: 'reviewNotFound',
  REVIEW_PATIENT_PROFILE_MISSING: 'reviewPatientProfileMissing', REVIEW_CLINICIAN_MISSING: 'reviewClinicianMissing',
}

type Translate = (key: string) => string
let translate: Translate | null = null

/** Set by the root layout for a non-English interface; null keeps the English wording. */
export function registerErrorTranslator(next: Translate | null) { translate = next }

/** A message lib/ code wrote, in the interface language when it is known here. */
export function translateClientMessage(message: string): string {
  const key = CLIENT_MESSAGES[message]
  return key && translate ? translate(key) : message
}

/** The translated reason for a known API refusal, or null (English interface, or unknown code). */
export function translateRefusal(code: string | null | undefined): string | null {
  const key = code ? REFUSAL_CODES[code] : undefined
  return key && translate ? translate(key) : null
}
