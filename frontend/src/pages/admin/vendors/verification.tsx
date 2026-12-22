import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { adminVendorService } from '@/features/admin/services/adminVendorService'
import { AdminVendor, AdminVendorDocument } from '@/features/admin/types'
import { useToast } from '@/contexts/ToastContext'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'

export default function AdminVendorVerificationQueuePage() {
  const { toast } = useToast()
  const [vendors, setVendors] = useState<AdminVendor[]>([])
  const [loading, setLoading] = useState(true)

  // Review Modal State
  const [selectedVendor, setSelectedVendor] = useState<AdminVendor | null>(null)
  const [reviewModalOpen, setReviewModalOpen] = useState(false)
  const [actionDecision, setActionDecision] = useState<'approved' | 'rejected' | 'suspended'>('approved')
  const [decisionReason, setDecisionReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null)
  const [permitSubmittingId, setPermitSubmittingId] = useState<string | null>(null)
  const [rejectingPermitId, setRejectingPermitId] = useState<string | null>(null)
  const [permitRejectReason, setPermitRejectReason] = useState('')

  const loadPendingVendors = async () => {
    try {
      setLoading(true)
      const [pendingRes, submittedRes, reviewRes] = await Promise.all([
        adminVendorService.getVendors({ status: 'pending', limit: 50 }),
        adminVendorService.getVendors({ status: 'submitted', limit: 50 }),
        adminVendorService.getVendors({ status: 'under_review', limit: 50 }),
      ])
      const combined = [
        ...(reviewRes.success && reviewRes.data ? reviewRes.data : []),
        ...(submittedRes.success && submittedRes.data ? submittedRes.data : []),
        ...(pendingRes.success && pendingRes.data ? pendingRes.data : []),
      ]
      const seen = new Set<string>()
      const deduped = combined.filter((v) => {
        const key = String(v._id || v.id || '')
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
      })
      setVendors(deduped)
    } catch (err: any) {
      toast.error(err.message || 'Failed to load verification queue')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPendingVendors()
  }, [])

  const openReviewModal = (vendor: AdminVendor, decision: 'approved' | 'rejected' | 'suspended') => {
    setSelectedVendor(vendor)
    setActionDecision(decision)
    setDecisionReason('')
    setReviewModalOpen(true)
  }

  const handleViewDocument = async (doc: AdminVendorDocument) => {
    if (!doc.id) {
      if (doc.url && doc.url.startsWith('http')) {
        window.open(doc.url, '_blank', 'noopener,noreferrer')
      } else {
        toast.error('Document ID is missing for secure download')
      }
      return
    }

    setDownloadingDocId(doc.id)
    try {
      const base = apiClient.getBaseURL().replace(/\/+$/, '')
      const response = await fetch(`${base}/vendors/verification/documents/${doc.id}/download`, {
        method: 'GET',
        credentials: 'include',
      })

      if (!response.ok) {
        let errMsg = `Download failed (${response.status})`
        try {
          const errJson = await response.json()
          if (errJson?.message) errMsg = errJson.message
        } catch {
          // ignore non-JSON error
        }
        throw new Error(errMsg)
      }

      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('application/json')) {
        const payload = await response.json()
        const signedUrl = payload?.data?.url || payload?.url
        if (signedUrl) {
          window.open(signedUrl, '_blank', 'noopener,noreferrer')
          return
        }
      }

      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      window.open(objectUrl, '_blank', 'noopener,noreferrer')
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    } catch (err: any) {
      toast.error(err.message || 'Unable to open KYC document')
    } finally {
      setDownloadingDocId(null)
    }
  }

  const handlePermitDecision = async (permitId: string, decision: 'approve' | 'reject', rejectReason?: string) => {
    if (decision === 'reject' && !rejectReason?.trim()) {
      toast.error('Please enter a rejection reason for the permit')
      return
    }
    setPermitSubmittingId(permitId)
    try {
      const res = await apiClient.post<{ success: boolean }>(API_ENDPOINTS.ADMIN.PERMIT_DECISION(permitId), {
        decision,
        ...(rejectReason ? { rejectReason: rejectReason.trim() } : {}),
      })
      if (res?.success) {
        toast.success(`Permit ${decision === 'approve' ? 'approved' : 'rejected'}`)
        setRejectingPermitId(null)
        setPermitRejectReason('')
        await loadPendingVendors()
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update permit decision')
    } finally {
      setPermitSubmittingId(null)
    }
  }

  const handleExecuteDecision = async () => {
    if (!selectedVendor) return
    if (!decisionReason.trim()) {
      toast.error(`A reason must be recorded when marking a vendor as ${actionDecision}`)
      return
    }

    const vendorId = String(selectedVendor._id || selectedVendor.id)
    setSubmitting(true)
    try {
      const res = await adminVendorService.updateVendorStatus(vendorId, {
        status: actionDecision,
        reason: decisionReason.trim(),
      })

      if (res.success) {
        toast.success(
          actionDecision === 'approved'
            ? `Vendor ${selectedVendor.businessName} approved! Account role upgraded to vendor.`
            : `Vendor ${selectedVendor.businessName} updated to ${actionDecision}.`
        )
        setReviewModalOpen(false)
        loadPendingVendors()
      } else {
        toast.error(res.message || 'Action failed')
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Failed to process decision')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Vendor KYC Verification Queue"
        subtitle="Review trade licenses, maritime permits, and eco-tourism dossiers for onboarding tourism providers"
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <Link href="/admin/vendors">
              <Button size="sm" variant="outline">
                &larr; All Vendors Directory
              </Button>
            </Link>
            <Button size="sm" variant="outline" onClick={loadPendingVendors} disabled={loading}>
              Refresh Queue
            </Button>
          </div>

          {loading ? (
            <div className="py-24 text-center text-xs text-text-muted">
              Loading verification applications...
            </div>
          ) : vendors.length === 0 ? (
            <Card className="p-12 text-center space-y-3">
              <div className="text-4xl">🎉</div>
              <h3 className="text-base font-bold text-lake-deep">Verification Queue Clean!</h3>
              <p className="text-xs text-text-secondary max-w-md mx-auto">
                There are currently no tourism businesses pending review. All vendor dossiers have been processed.
              </p>
            </Card>
          ) : (
            <div className="space-y-4">
              {vendors.map((vendor) => (
                <Card key={vendor._id} className="p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h3 className="text-base font-bold text-lake-deep">{vendor.businessName}</h3>
                        {(vendor as any).businessNameAm && (
                          <span className="text-xs text-text-secondary">({(vendor as any).businessNameAm})</span>
                        )}
                        <Badge variant="warning">
                          {((vendor as any).verificationStatus || vendor.status || 'pending').replace('_', ' ')}
                        </Badge>
                      </div>
                      <p className="text-xs text-text-secondary">
                        Submitted by <span className="font-semibold text-text-primary">{vendor.user?.name}</span> ({vendor.user?.email}) on {new Date((vendor as any).submittedAt || vendor.createdAt).toLocaleDateString()}
                      </p>
                      {vendor.location && typeof vendor.location === 'string' && (
                        <p className="text-xs text-text-muted mt-0.5">📍 {vendor.location}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => openReviewModal(vendor, 'approved')}
                      >
                        Approve Vendor
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-700 border-red-300"
                        onClick={() => openReviewModal(vendor, 'rejected')}
                      >
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-amber-800 border-amber-300"
                        onClick={() => openReviewModal(vendor, 'suspended')}
                      >
                        Suspend
                      </Button>
                      <Link href={`/admin/vendors/${vendor._id || vendor.id}`}>
                        <Button size="sm" variant="outline">
                          Full Dossier
                        </Button>
                      </Link>
                    </div>
                  </div>

                  {/* Application Details Grid */}
                  <div className="pt-3 border-t border-border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-[11px] text-text-muted block">Business Type</span>
                      <span className="font-semibold text-text-primary capitalize">
                        {((vendor as any).businessType || 'Not specified').replace('_', ' ')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-muted block">Contact Phone</span>
                      <span className="font-semibold text-text-primary">
                        {(vendor as any).phone || vendor.contactPhone || vendor.user?.phone || 'Not provided'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-muted block">TIN (Masked)</span>
                      <span className="font-mono font-semibold text-text-primary">
                        {(vendor as any).tinMasked || 'Not provided'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-muted block">Owner ID</span>
                      <span className="font-semibold text-text-primary uppercase">
                        {(vendor as any).ownerIdType
                          ? `${String((vendor as any).ownerIdType).replace('_', ' ')}${(vendor as any).ownerIdLast4 ? ` (••${(vendor as any).ownerIdLast4})` : ''}`
                          : 'Not provided'}
                      </span>
                    </div>
                    {(vendor as any).subCity && (
                      <div>
                        <span className="text-[11px] text-text-muted block">Sub-City / Kebele</span>
                        <span className="font-semibold text-text-primary">
                          {(vendor as any).subCity}
                          {(vendor as any).kebele ? `, Kebele ${(vendor as any).kebele}` : ''}
                        </span>
                      </div>
                    )}
                    {(vendor as any).lakeArea && (
                      <div>
                        <span className="text-[11px] text-text-muted block">Lake Area</span>
                        <span className="font-semibold text-text-primary">{(vendor as any).lakeArea}</span>
                      </div>
                    )}
                    {(vendor as any).tradeLicenseMasked && (
                      <div>
                        <span className="text-[11px] text-text-muted block">Trade License</span>
                        <span className="font-mono font-semibold text-text-primary">
                          {(vendor as any).tradeLicenseMasked}
                        </span>
                      </div>
                    )}
                    {(vendor as any).tourismLicenseMasked && (
                      <div>
                        <span className="text-[11px] text-text-muted block">Tourism License</span>
                        <span className="font-mono font-semibold text-text-primary">
                          {(vendor as any).tourismLicenseMasked}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Documents Section */}
                  <div className="pt-3 border-t border-border">
                    <span className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-2">
                      Submitted Compliance Documents ({vendor.documents?.length || 0})
                    </span>

                    {!vendor.documents || vendor.documents.length === 0 ? (
                      <p className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                        ⚠️ No official verification documents have been uploaded to this application yet.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {vendor.documents.map((doc, idx) => (
                          <div
                            key={doc.id || idx}
                            className="p-3 rounded-lg border border-border bg-surface-elevated flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-lake-deep truncate">
                                {doc.originalFilename || doc.name || doc.documentType || doc.type}
                              </p>
                              <span className="text-[10px] text-text-muted uppercase font-mono">
                                {doc.documentType || doc.type}
                                {doc.status ? ` • ${doc.status}` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleViewDocument(doc)}
                              disabled={downloadingDocId === doc.id}
                              className="text-xs font-semibold text-lake-teal hover:underline shrink-0 disabled:opacity-50"
                            >
                              {downloadingDocId === doc.id ? 'Opening...' : 'View / Download'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Vendor Permits (Stage 1-3) */}
                  <div className="pt-3 border-t border-border">
                    <span className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-2">
                      Submitted Permits ({((vendor as any).permits || []).length})
                    </span>
                    {!((vendor as any).permits) || (vendor as any).permits.length === 0 ? (
                      <p className="text-xs text-text-muted">No vendor permits submitted yet.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {((vendor as any).permits as any[]).map((permit) => {
                          const pid = String(permit.permitId || permit.id)
                          return (
                            <div
                              key={pid}
                              className="p-3 rounded-lg border border-border bg-surface-elevated space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-lake-deep uppercase">
                                    {String(permit.permitType || '').replace(/_/g, ' ')}
                                  </p>
                                  <p className="text-[11px] text-text-muted font-mono">
                                    #{permit.permitNumber || 'N/A'}
                                    {permit.expiresAt
                                      ? ` • Exp: ${new Date(permit.expiresAt).toLocaleDateString()}`
                                      : ''}
                                  </p>
                                </div>
                                <Badge
                                  variant={
                                    permit.status === 'approved'
                                      ? 'success'
                                      : permit.status === 'rejected' || permit.status === 'expired'
                                      ? 'danger'
                                      : 'warning'
                                  }
                                >
                                  {permit.status}
                                </Badge>
                              </div>
                              {permit.rejectReason && (
                                <p className="text-[11px] text-red-600">Reason: {permit.rejectReason}</p>
                              )}
                              {permit.status !== 'approved' && (
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={permitSubmittingId === pid}
                                    onClick={() => handlePermitDecision(pid, 'approve')}
                                  >
                                    {permitSubmittingId === pid ? 'Saving...' : 'Approve Permit'}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={permitSubmittingId === pid}
                                    onClick={() => {
                                      setRejectingPermitId(pid)
                                      setPermitRejectReason('')
                                    }}
                                  >
                                    Reject Permit
                                  </Button>
                                </div>
                              )}
                              {rejectingPermitId === pid && (
                                <div className="flex gap-2 pt-1">
                                  <input
                                    type="text"
                                    value={permitRejectReason}
                                    onChange={(e) => setPermitRejectReason(e.target.value)}
                                    placeholder="Rejection reason..."
                                    className="flex-1 px-2 py-1 text-xs border border-border rounded bg-surface"
                                  />
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    disabled={permitSubmittingId === pid}
                                    onClick={() => handlePermitDecision(pid, 'reject', permitRejectReason)}
                                  >
                                    Confirm
                                  </Button>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Verification Decision History */}
                  <div className="pt-3 border-t border-border">
                    <span className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-2">
                      KYC Decision History ({vendor.verificationHistory?.length || 0})
                    </span>

                    {!vendor.verificationHistory || vendor.verificationHistory.length === 0 ? (
                      <p className="text-xs text-text-muted">No verification decisions recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {vendor.verificationHistory.map((item) => (
                          <div
                            key={item.id}
                            className="p-2.5 rounded-lg border border-border bg-surface-elevated text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                          >
                            <div>
                              <span className="font-semibold text-lake-deep uppercase">{item.action}</span>
                              {item.previousStatus && item.newStatus && (
                                <span className="text-text-muted ml-2">
                                  ({item.previousStatus} → {item.newStatus})
                                </span>
                              )}
                              {(item.reason || item.notes) && (
                                <p className="text-text-secondary mt-0.5">{item.reason || item.notes}</p>
                              )}
                            </div>
                            <div className="text-[11px] text-text-muted shrink-0">
                              {item.actor?.name ? `${item.actor.name} • ` : ''}
                              {new Date(item.createdAt).toLocaleString()}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Decision Modal */}
        <Modal
          isOpen={reviewModalOpen}
          onClose={() => setReviewModalOpen(false)}
          title={
            actionDecision === 'approved'
              ? `Approve Vendor Application: ${selectedVendor?.businessName}`
              : actionDecision === 'suspended'
              ? `Suspend Vendor: ${selectedVendor?.businessName}`
              : `Reject Application: ${selectedVendor?.businessName}`
          }
          description={
            actionDecision === 'approved'
              ? 'Approving upgrades the owner user role to "vendor" and allows them to publish tourism services on the marketplace.'
              : actionDecision === 'suspended'
              ? 'Suspending deactivates the vendor listings and records the reason in the audit trail.'
              : 'Record the feedback explaining why this vendor dossier was rejected or requires revisions.'
          }
        >
          <div className="space-y-4">
            {actionDecision === 'approved' && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <p className="font-bold">Confirmation Summary:</p>
                <p>• Verification status will be stamped as "approved".</p>
                <p>• An automated approval confirmation email will be dispatched to {selectedVendor?.user?.email}.</p>
                <p>• The vendor will immediately gain permission to publish listings to Lake Tana tourists.</p>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                {actionDecision === 'approved'
                  ? 'Approval Reason / Verification Note (Required)'
                  : actionDecision === 'suspended'
                  ? 'Reason for Suspension (Required)'
                  : 'Reason for Rejection / Required Corrections (Required)'}
              </label>
              <textarea
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                rows={4}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary focus:ring-1 focus:ring-lake-teal"
                placeholder={
                  actionDecision === 'approved'
                    ? 'e.g. Verified Amhara Trade License #12345 and valid maritime passenger permit.'
                    : 'e.g. Maritime vessel passenger safety license expired / Business TIN certificate image is unreadable...'
                }
              />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-border">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setReviewModalOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant={actionDecision === 'approved' ? 'primary' : 'danger'}
                onClick={handleExecuteDecision}
                disabled={submitting}
              >
                {submitting
                  ? 'Processing...'
                  : actionDecision === 'approved'
                  ? 'Confirm Approval'
                  : actionDecision === 'suspended'
                  ? 'Confirm Suspension'
                  : 'Confirm Rejection'}
              </Button>
            </div>
          </div>
        </Modal>
      </AdminLayout>
    </ProtectedRoute>
  )
}
