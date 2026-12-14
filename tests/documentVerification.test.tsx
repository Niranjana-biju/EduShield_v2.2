import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import {
  claimService,
  getDocumentVerificationStatus,
  buildSynchronizedDocumentsFromRecords
} from '../src/services/claimService';
import { aiService } from '../src/services/aiService';
import { auditService } from '../src/services/auditService';
import { ClaimsRepo, PoliciesRepo, NotificationsRepo, sanitizeClaim } from '../src/repositories/firestoreRepo';
import { ClaimReviewPage } from '../src/pages/claims/ClaimReviewPage';
import { ClaimDetailPage } from '../src/pages/claims/ClaimDetailPage';
import { EducationClaim, EducationPolicy, UserProfile } from '../src/models/insurance';

const mockUseAuth = vi.fn();

vi.mock('../src/contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

describe('Claim Document Verification Workflow & Synchronization', () => {
  const officerUser: UserProfile = {
    id: 'usr_officer_1',
    uid: 'usr_officer_1',
    email: 'officer@edushield.demo',
    displayName: 'Vikram Mehta (Senior Claims Adjuster)',
    role: 'claims_officer',
    accountStatus: 'APPROVED',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };

  const guardianUser: UserProfile = {
    id: 'usr_guardian_1',
    uid: 'usr_guardian_1',
    email: 'guardian@edushield.demo',
    displayName: 'Rajesh Sharma',
    role: 'guardian',
    accountStatus: 'APPROVED',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };

  const studentUser: UserProfile = {
    id: 'usr_student_1',
    uid: 'usr_student_1',
    email: 'student@edushield.demo',
    displayName: 'Aarav Sharma',
    role: 'student',
    accountStatus: 'APPROVED',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };

  const samplePolicy: EducationPolicy = {
    id: 'pol_test_1',
    policyNumber: 'EDU-2026-1001',
    quoteId: 'qt_test_1',
    planId: 'plan_1',
    planName: 'Comprehensive Shield',
    guardianId: guardianUser.id,
    guardianName: guardianUser.displayName,
    guardianEmail: guardianUser.email,
    studentId: 'stu_1',
    studentName: 'Aarav Sharma',
    universityId: 'univ_iitd',
    universityName: 'Indian Institute of Technology Delhi (IIT Delhi)',
    coverageAmount: 500000,
    totalAnnualPremium: 12000,
    status: 'ACTIVE',
    effectiveDate: '2025-01-01T00:00:00.000Z',
    expiryDate: '2027-01-01T00:00:00.000Z',
    waitingPeriodDays: 30,
    waitingPeriodEndsAt: '2025-01-31T00:00:00.000Z',
    renewalDueDate: '2027-01-01T00:00:00.000Z',
    benefits: [],
    exclusions: [],
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z'
  };

  let storedClaim: EducationClaim;

  beforeEach(() => {
    vi.restoreAllMocks();
    storedClaim = {
      id: 'clm_doc_test',
      claimNumber: 'CLM-2026-999001',
      policyId: samplePolicy.id,
      policyNumber: samplePolicy.policyNumber,
      guardianId: guardianUser.id,
      guardianName: guardianUser.displayName,
      studentId: 'stu_1',
      studentName: 'Aarav Sharma',
      universityId: 'univ_iitd',
      universityName: 'Indian Institute of Technology Delhi (IIT Delhi)',
      claimType: 'CRITICAL_ILLNESS',
      incidentDate: '2026-10-15',
      description: 'Hospitalization claim',
      requestedAmount: 220000,
      eligibleAmount: 500000,
      approvedAmount: 0,
      status: 'ASSESSMENT',
      readinessScore: 100,
      readinessChecklist: [],
      documents: [
        {
          id: 'doc_1',
          claimId: 'clm_doc_test',
          documentType: 'IDENTITY_PROOF',
          fileName: 'Government_Aadhaar_Card.pdf',
          fileSize: 450000,
          fileUrl: '#',
          uploadedAt: '2026-12-09T10:00:00.000Z',
          verifiedByOfficer: false
        },
        {
          id: 'doc_2',
          claimId: 'clm_doc_test',
          documentType: 'MEDICAL_REPORT',
          fileName: 'Hospital_Discharge_Summary.pdf',
          fileSize: 1200000,
          fileUrl: '#',
          uploadedAt: '2026-12-09T10:00:00.000Z',
          verifiedByOfficer: false
        },
        {
          id: 'doc_3',
          claimId: 'clm_doc_test',
          documentType: 'FEE_DEMAND_STATEMENT',
          fileName: 'University_Fee_Demand_Challan.pdf',
          fileSize: 320000,
          fileUrl: '#',
          uploadedAt: '2026-12-09T10:00:00.000Z',
          verifiedByOfficer: false
        }
      ],
      reviews: [],
      universityVerification: {
        id: 'uv_1',
        claimId: 'clm_doc_test',
        universityId: 'univ_iitd',
        universityName: 'Indian Institute of Technology Delhi (IIT Delhi)',
        studentName: 'Aarav Sharma',
        studentRollNo: '2024CS101',
        confirmedAnnualTuition: 220000,
        confirmedOutstandingFee: 220000,
        enrollmentStatusVerified: true,
        status: 'VERIFIED_OUTSTANDING',
        verifiedAmount: 220000,
        verifiedAt: '2026-12-10T10:00:00.000Z',
        verifiedBy: 'Dr. Sunita Deshmukh'
      },
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z'
    };

    vi.spyOn(ClaimsRepo, 'getById').mockImplementation(async (id: string) => {
      return id === storedClaim.id ? sanitizeClaim(JSON.parse(JSON.stringify(storedClaim))) : null;
    });

    vi.spyOn(ClaimsRepo, 'update').mockImplementation(async (id: string, partial: Partial<EducationClaim>) => {
      if (id !== storedClaim.id) return null;
      storedClaim = sanitizeClaim({ ...storedClaim, ...partial });
      return JSON.parse(JSON.stringify(storedClaim));
    });

    vi.spyOn(PoliciesRepo, 'getById').mockResolvedValue(samplePolicy);
    vi.spyOn(NotificationsRepo, 'create').mockResolvedValue({
      id: 'notif_1',
      userId: guardianUser.id,
      title: 'Update',
      message: 'Update',
      type: 'SUCCESS',
      read: false,
      createdAt: new Date().toISOString()
    });
    vi.spyOn(auditService, 'log').mockResolvedValue(undefined as any);
  });

  it('normalizes legacy and explicit document verification states accurately', () => {
    expect(getDocumentVerificationStatus({ verifiedByOfficer: false })).toBe('PENDING');
    expect(getDocumentVerificationStatus({ verifiedByOfficer: true })).toBe('VERIFIED');
    expect(getDocumentVerificationStatus({ verifiedByOfficer: false, verificationStatus: 'REJECTED' })).toBe('REJECTED');

    const sanitized = sanitizeClaim({
      ...storedClaim,
      status: 'PAID',
      documents: [
        { ...storedClaim.documents[0], verifiedByOfficer: true },
        { ...storedClaim.documents[1], verifiedByOfficer: false, verificationStatus: 'REJECTED' },
        { ...storedClaim.documents[2], verifiedByOfficer: false }
      ]
    });

    expect(sanitized.documents[0].verificationStatus).toBe('VERIFIED');
    expect(sanitized.documents[0].verifiedByOfficer).toBe(true);
    expect(sanitized.documents[1].verificationStatus).toBe('REJECTED');
    expect(sanitized.documents[1].verifiedByOfficer).toBe(false);
    // Must NEVER mark unreviewed doc verified merely because claim is PAID
    expect(sanitized.documents[2].verificationStatus).toBe('PENDING');
    expect(sanitized.documents[2].verifiedByOfficer).toBe(false);
  });

  it('verifies and rejects individual documents while leaving unreviewed documents pending and writing audit logs', async () => {
    const afterVerify = await claimService.verifyDocument(
      storedClaim.id,
      'doc_1',
      'VERIFIED',
      'Aadhaar verified against KYC',
      officerUser
    );

    expect(afterVerify.documents[0].verificationStatus).toBe('VERIFIED');
    expect(afterVerify.documents[0].verifiedByOfficer).toBe(true);
    expect(afterVerify.documents[0].verifiedByOfficerId).toBe(officerUser.id);
    expect(afterVerify.documents[0].verifiedByOfficerName).toBe(officerUser.displayName);
    expect(afterVerify.documents[0].verifiedAt).toBeTruthy();
    expect(afterVerify.documents[0].officerRemarks).toBe('Aadhaar verified against KYC');

    expect(afterVerify.documents[1].verificationStatus).toBe('PENDING');
    expect(afterVerify.documents[2].verificationStatus).toBe('PENDING');

    const afterReject = await claimService.verifyDocument(
      storedClaim.id,
      'doc_2',
      'REJECTED',
      'Discharge summary is blurry and missing doctor seal',
      officerUser
    );

    expect(afterReject.documents[0].verificationStatus).toBe('VERIFIED');
    expect(afterReject.documents[1].verificationStatus).toBe('REJECTED');
    expect(afterReject.documents[1].verifiedByOfficer).toBe(false);
    expect(afterReject.documents[1].officerRemarks).toBe('Discharge summary is blurry and missing doctor seal');
    expect(afterReject.documents[2].verificationStatus).toBe('PENDING');

    // Rejected MEDICAL_REPORT should no longer satisfy readiness check
    const aiResult = await aiService.analyzeClaimDocuments(afterReject, samplePolicy);
    expect(aiResult.missingMandatoryItems).toContain('MEDICAL_REPORT');

    expect(auditService.log).toHaveBeenCalledWith(
      'CLAIM_DOCUMENT_VERIFIED',
      'CLAIM',
      storedClaim.id,
      expect.objectContaining({ id: officerUser.id, role: 'claims_officer' }),
      expect.stringContaining('Government_Aadhaar_Card.pdf')
    );
    expect(auditService.log).toHaveBeenCalledWith(
      'CLAIM_DOCUMENT_REJECTED',
      'CLAIM',
      storedClaim.id,
      expect.objectContaining({ id: officerUser.id, role: 'claims_officer' }),
      expect.stringContaining('Hospital_Discharge_Summary.pdf')
    );

    // Confirm persisted reload returns identical document states
    const reloaded = await claimService.getById(storedClaim.id);
    expect(reloaded?.documents.map(d => d.verificationStatus)).toEqual(['VERIFIED', 'REJECTED', 'PENDING']);
  });

  it('enforces role-based authorization and separation of duties on document review', async () => {
    await expect(
      claimService.verifyDocument(storedClaim.id, 'doc_1', 'VERIFIED', 'Bypass check', guardianUser)
    ).rejects.toThrow(/Unauthorized Operation/);

    await expect(
      claimService.verifyDocument(storedClaim.id, 'doc_1', 'VERIFIED', 'Bypass check', studentUser)
    ).rejects.toThrow(/Unauthorized Operation/);

    const selfOfficer: UserProfile = {
      ...officerUser,
      id: guardianUser.id
    };

    await expect(
      claimService.verifyDocument(storedClaim.id, 'doc_1', 'VERIFIED', 'Self approval', selfOfficer)
    ).rejects.toThrow(/Separation of Duties Violation/);
  });

  it('synchronizes already-processed claims ONLY from actual APPROVED review records and preserves later/rejected docs', async () => {
    // PAID claim WITHOUT any APPROVED ClaimReview record must NOT blindly verify docs
    const paidWithoutReview: EducationClaim = {
      ...storedClaim,
      status: 'PAID',
      reviews: []
    };
    const noReviewSync = buildSynchronizedDocumentsFromRecords(paidWithoutReview);
    expect(noReviewSync.syncedCount).toBe(0);
    expect(noReviewSync.documents.every(d => d.verificationStatus === 'PENDING')).toBe(true);

    // PAID claim WITH an APPROVED ClaimReview and one post-approval upload + one rejected doc
    storedClaim = {
      ...storedClaim,
      status: 'PAID',
      documents: [
        ...storedClaim.documents,
        {
          id: 'doc_4_post_approval',
          claimId: storedClaim.id,
          documentType: 'OTHER',
          fileName: 'Late_Receipt.pdf',
          fileSize: 120000,
          fileUrl: '#',
          uploadedAt: '2026-12-15T12:00:00.000Z',
          verifiedByOfficer: false
        }
      ],
      reviews: [
        {
          id: 'rev_approved_1',
          claimId: storedClaim.id,
          officerId: officerUser.id,
          officerName: officerUser.displayName,
          decision: 'APPROVED',
          findings: 'Verified discharge summary and challan',
          reasonCode: 'CRITICAL_ILLNESS_VERIFIED',
          recommendedAmount: 220000,
          reviewedAt: '2026-12-14T05:05:24.890Z'
        }
      ]
    };

    // Explicitly mark doc_3 rejected before sync
    storedClaim.documents[2].verificationStatus = 'REJECTED';
    storedClaim.documents[2].officerRemarks = 'Duplicate challan rejected';

    const syncRes = await claimService.synchronizeClaimDocumentsFromReviews(storedClaim.id, officerUser);
    expect(syncRes.syncedCount).toBe(2);
    expect(syncRes.claim.documents[0].verificationStatus).toBe('VERIFIED');
    expect(syncRes.claim.documents[0].verifiedAt).toBe('2026-12-14T05:05:24.890Z');
    expect(syncRes.claim.documents[1].verificationStatus).toBe('VERIFIED');
    // Explicitly rejected doc remains REJECTED
    expect(syncRes.claim.documents[2].verificationStatus).toBe('REJECTED');
    // Document uploaded AFTER the approval review remains PENDING
    expect(syncRes.claim.documents[3].verificationStatus).toBe('PENDING');
  });

  it('renders interactive Approve/Reject controls on ClaimReviewPage and reflects statuses consistently in ClaimDetailPage', async () => {
    mockUseAuth.mockReturnValue({
      user: officerUser,
      role: 'claims_officer',
      loading: false
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/claims/${storedClaim.id}/review`]}>
        <Routes>
          <Route path="/claims/:id/review" element={<ClaimReviewPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Government_Aadhaar_Card.pdf')).toBeDefined();
    });

    expect(screen.getAllByText('Pending Verification').length).toBe(3);

    // Approve first document, reject second document, leave third pending
    const approveButtons = screen.getAllByRole('button', { name: 'Approve' });
    fireEvent.click(approveButtons[0]);

    await waitFor(() => {
      expect(screen.getByText('Verified')).toBeDefined();
    });

    const rejectButtons = screen.getAllByRole('button', { name: 'Reject' });
    fireEvent.click(rejectButtons[1]);

    await waitFor(() => {
      expect(screen.getByText('Rejected')).toBeDefined();
    });

    expect(screen.getByText('1 Verified • 1 Rejected • 1 Pending Verification')).toBeDefined();

    unmount();

    // Now render ClaimDetailPage as Student/Guardian (after re-login / page switch) and confirm identical persisted statuses
    mockUseAuth.mockReturnValue({
      user: studentUser,
      role: 'student',
      loading: false
    });

    render(
      <MemoryRouter initialEntries={[`/claims/${storedClaim.id}`]}>
        <Routes>
          <Route path="/claims/:id" element={<ClaimDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Government_Aadhaar_Card.pdf')).toBeDefined();
    });

    expect(screen.getByText('Verified')).toBeDefined();
    expect(screen.getByText('Rejected')).toBeDefined();
    expect(screen.getByText('Pending Verification')).toBeDefined();
  });
});
