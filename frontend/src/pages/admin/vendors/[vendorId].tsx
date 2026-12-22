import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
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

export default function AdminVendorDetailPage() {
  const router = useRouter()
  const { toast } = useToast()
  const { vendorId } = router.query as { vendorId: string }

  const [vendorData, setVendorData] = useState<{
    vendor: AdminVendor
    services: any[]
    bookings: any[]
    totalRevenue: number
    avgRating: number
    totalBookings: number
  } | null>(null)
  const [loading, setLoading] = useState(true)

  // Status Action Modal State
  const [statusModalOpen, setStatusModalOpen] = useState(false)
  const [targetStatus, setTargetStatus] = useState<any>('approved')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null)
  const [permits, setPermits] = useState<any[]>([])
  const [permitRejectModal, setPermitRejectModal] = useState<{ open: boolean; permitId: string | null; reason: string }>({
    open: false,
    permitId: null,
    reason: '',
  })
  const [permitSubmitting, setPermitSubmitting] = useState(false)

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
          // ignore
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

  const loadVendor = async () => {
    if (!vendorId) return
    try {
      setLoading(true)
      const res = await adminVendorService.getVendorDetail(vendorId)
      if (res.success && res.data) {
        setVendorData(res.data)
      } else {
        toast.error('Vendor details not found')
      }
      try {
        const permitRes = await apiClient.get<{ success: boolean; data: any[] }>(`/admin/vendors/${vendorId}/permits`)
        if (permitRes?.success && Array.isArray(permitRes.data)) {
          setPermits(permitRes.data)
        }
      } catch {
        // non-fatal if permits endpoint returns empty
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load vendor dossier')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadVendor()
  }, [vendorId])

  const handlePermitDecision = async (permitId: string, decision: 'approve' | 'reject', rejectReason?: string) => {
    if (decision === 'reject' && !rejectReason?.trim()) {
      toast.error('Rejection reason is required')
      return
    }
    setPermitSubmitting(true)
    try {
      const res = await apiClient.post<{ success: boolean; data: any }>(`/admin/permits/${permitId}/decision`, {
        decision,
        ...(rejectReason ? { rejectReason: rejectReason.trim() } : {}),
      })
      if (res?.success) {
        toast.success(`Permit ${decision === 'approve' ? 'approved' : 'rejected'}`)
        setPermitRejectModal({ open: false, permitId: null, reason: '' })
        await loadVendor()
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update permit status')
    } finally {
      setPermitSubmitting(false)
    }
  }

  const openStatusChangeModal = (st: any) => {
    setTargetStatus(st)
    setReason('')
    setStatusModalOpen(true)
  }

  const handleUpdateVendorStatus = async () => {
    if (!vendorId) return
    if ((targetStatus === 'rejected' || targetStatus === 'suspended') && !reason.trim()) {
      toast.error('Reason is required for rejection or suspension')
      return
    }

    setSubmitting(true)
    try {
      const res = await adminVendorService.updateVendorStatus(vendorId, {
        status: targetStatus,
        reason,
      })
      if (res.success) {
        toast.success(`Vendor status changed to ${targetStatus}`)
        setStatusModalOpen(false)
        loadVendor()
      } else {
        toast.error(res.message || 'Status update failed')
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Action failed')
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleEco = async () => {
    if (!vendorData) return
    try {
      const nextVal = !vendorData.vendor.ecoCertification
      const res = await adminVendorService.verifyEcoBadge(vendorId, nextVal)
      if (res.success) {
        toast.success(nextVal ? 'Eco-badge verified on vendor' : 'Eco-badge removed')
        loadVendor()
      }
    } catch (err: any) {
      toast.error('Failed to update eco-certification status')
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Vendor Business Dossier"
        subtitle={`Business verification & performance file for ID: ${vendorId || ''}`}
      >
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href="/admin/vendors">
              <Button size="sm" variant="outline">
                &larr; Back to Vendors
              </Button>
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/admin/vendors/verification">
                <Button size="sm" variant="outline">
                  KYC Verification Queue
                </Button>
              </Link>
              <Link href="/admin/support">
                <Button size="sm" variant="outline">
                  Support &amp; Messages
                </Button>
              </Link>
              <Link href="/vendor/dashboard">
                <Button size="sm" variant="primary">
                  Open Vendor Portal
                </Button>
              </Link>
            </div>
          </div>

          {loading ? (
            <div className="py-24 text-center text-xs text-text-muted">Loading vendor dossier...</div>
          ) : !vendorData ? (
            <Card className="p-8 text-center text-xs text-text-secondary">Vendor not found.</Card>
          ) : (
            <>
              {/* Header Profile Card */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <Card className="p-6 md:col-span-2 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-lake-deep">{vendorData.vendor.businessName}</h2>
                      <p className="text-xs text-text-secondary">
                        Owner: <span className="font-semibold text-text-primary">{vendorData.vendor.user?.name}</span> ({vendorData.vendor.user?.email})
                      </p>
                      {vendorData.vendor.location && typeof vendorData.vendor.location === 'string' && (
                        <p className="text-xs text-text-muted mt-1">📍 {vendorData.vendor.location}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Badge
                        variant={
                          vendorData.vendor.status === 'approved'
                            ? 'success'
                            : vendorData.vendor.status === 'pending'
                            ? 'warning'
                            : 'danger'
                        }
                      >
                        {vendorData.vendor.status}
                      </Badge>
                      {vendorData.vendor.ecoCertification && (
                        <Badge variant="primary">🌿 Eco-Certified</Badge>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-border text-xs">
                    <div>
                      <span className="text-text-muted block text-[11px]">Primary Phone</span>
                      <span className="font-semibold text-text-primary">
                        {vendorData.vendor.contactPhone || vendorData.vendor.user?.phone || 'Not provided'}
                      </span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[11px]">Average Rating</span>
                      <span className="font-semibold text-amber-600">
                        ⭐ {vendorData.avgRating.toFixed(1)} / 5.0
                      </span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[11px]">Published Tours</span>
                      <span className="font-semibold text-lake-deep">{vendorData.services.length}</span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[11px]">Member Since</span>
                      <span className="font-semibold text-text-primary">
                        {new Date(vendorData.vendor.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  {/* Administrative Action Buttons */}
                  <div className="pt-3 border-t border-border flex flex-wrap gap-2">
                    {vendorData.vendor.status !== 'approved' && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => openStatusChangeModal('approved')}
                      >
                        Approve Vendor
                      </Button>
                    )}
                    {vendorData.vendor.status !== 'suspended' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-700 border-red-300"
                        onClick={() => openStatusChangeModal('suspended')}
                      >
                        Suspend Business
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={handleToggleEco}>
                      {vendorData.vendor.ecoCertification ? 'Revoke Eco-Badge' : 'Award Eco-Badge'}
                    </Button>
                  </div>
                </Card>

                {/* Financial KPI Card */}
                <Card className="p-6 flex flex-col justify-between bg-lake-deep text-white">
                  <div>
                    <span className="text-[10px] font-bold text-amber-warm uppercase tracking-widest block">
                      Vendor Performance
                    </span>
                    <h3 className="text-3xl font-black mt-2 text-white">
                      {vendorData.totalRevenue.toLocaleString()} ETB
                    </h3>
                    <p className="text-xs text-gray-300 mt-1">Total verified gross bookings volume</p>
                  </div>

                  <div className="pt-4 border-t border-lake-teal/40 space-y-1.5 text-xs text-gray-300">
                    <div className="flex justify-between">
                      <span>Total Reservations:</span>
                      <span className="font-bold text-white">{vendorData.totalBookings}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Active Offerings:</span>
                      <span className="font-bold text-white">{vendorData.services.length}</span>
                    </div>
                  </div>
                </Card>
              </div>

              {/* KYC Compliance & Application Details */}
              <Card className="p-5 space-y-4">
                <h3 className="text-sm font-bold text-lake-deep">Application &amp; KYC Details</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-text-muted block text-[11px]">Business Type</span>
                    <span className="font-semibold text-text-primary capitalize">
                      {((vendorData.vendor as any).businessType || 'Not specified').replace('_', ' ')}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[11px]">TIN (Masked)</span>
                    <span className="font-mono font-semibold text-text-primary">
                      {(vendorData.vendor as any).tinMasked || 'Not provided'}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[11px]">Owner ID</span>
                    <span className="font-semibold text-text-primary uppercase">
                      {(vendorData.vendor as any).ownerIdType
                        ? `${String((vendorData.vendor as any).ownerIdType).replace('_', ' ')}${(vendorData.vendor as any).ownerIdLast4 ? ` (••${(vendorData.vendor as any).ownerIdLast4})` : ''}`
                        : 'Not provided'}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted block text-[11px]">KYC Status</span>
                    <span className="font-semibold text-lake-deep capitalize">
                      {((vendorData.vendor as any).verificationStatus || vendorData.vendor.status || 'draft').replace('_', ' ')}
                    </span>
                  </div>
                  {(vendorData.vendor as any).subCity && (
                    <div>
                      <span className="text-text-muted block text-[11px]">Sub-City / Kebele</span>
                      <span className="font-semibold text-text-primary">
                        {(vendorData.vendor as any).subCity}
                        {(vendorData.vendor as any).kebele ? `, Kebele ${(vendorData.vendor as any).kebele}` : ''}
                      </span>
                    </div>
                  )}
                  {(vendorData.vendor as any).tradeLicenseMasked && (
                    <div>
                      <span className="text-text-muted block text-[11px]">Trade License</span>
                      <span className="font-mono font-semibold text-text-primary">
                        {(vendorData.vendor as any).tradeLicenseMasked}
                      </span>
                    </div>
                  )}
                  {(vendorData.vendor as any).tourismLicenseMasked && (
                    <div>
                      <span className="text-text-muted block text-[11px]">Tourism License</span>
                      <span className="font-mono font-semibold text-text-primary">
                        {(vendorData.vendor as any).tourismLicenseMasked}
                      </span>
                    </div>
                  )}
                  {(vendorData.vendor as any).submittedAt && (
                    <div>
                      <span className="text-text-muted block text-[11px]">Submitted On</span>
                      <span className="font-semibold text-text-primary">
                        {new Date((vendorData.vendor as any).submittedAt).toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-border">
                  <h4 className="text-xs font-bold text-text-muted uppercase tracking-wider mb-3">
                    Submitted Verification Documents ({vendorData.vendor.documents?.length || 0})
                  </h4>
                  {!vendorData.vendor.documents || vendorData.vendor.documents.length === 0 ? (
                    <p className="text-xs text-text-muted">No uploaded documents on record.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {vendorData.vendor.documents.map((doc, idx) => (
                        <div
                          key={doc.id || idx}
                          className="p-3 rounded-lg border border-border bg-surface-elevated flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-lake-deep truncate">
                              {doc.originalFilename || doc.name || doc.documentType || doc.type}
                            </p>
                            <span className="text-[10px] text-text-muted uppercase font-mono block">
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

                <div className="pt-3 border-t border-border">
                  <h4 className="text-xs font-bold text-text-muted uppercase tracking-wider mb-3">
                    Vendor Permits ({permits.length})
                  </h4>
                  {permits.length === 0 ? (
                    <p className="text-xs text-text-muted">No vendor permits submitted yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {permits.map((p) => (
                        <div
                          key={p.permitId}
                          className="p-3 rounded-lg border border-border bg-surface-elevated flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold text-lake-deep uppercase">{p.permitType}</span>
                              <Badge variant={p.status === 'approved' ? 'success' : p.status === 'rejected' || p.status === 'expired' ? 'danger' : 'warning'}>
                                {p.status}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-text-secondary">
                              {p.permitNumber ? `#${p.permitNumber}` : 'No number'}
                              {p.issuer ? ` • Issuer: ${p.issuer}` : ''}
                              {p.expiresAt ? ` • Expires: ${new Date(p.expiresAt).toLocaleDateString()}` : ''}
                            </p>
                            {p.rejectReason && (
                              <p className="text-[11px] text-red-600">Reason: {p.rejectReason}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {p.status !== 'approved' && (
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={permitSubmitting}
                                onClick={() => handlePermitDecision(p.permitId, 'approve')}
                              >
                                Approve
                              </Button>
                            )}
                            {p.status !== 'rejected' && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={permitSubmitting}
                                onClick={() => setPermitRejectModal({ open: true, permitId: p.permitId, reason: '' })}
                              >
                                Reject
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {(vendorData.vendor as any).verificationHistory?.length > 0 && (
                  <div className="pt-3 border-t border-border">
                    <h4 className="text-xs font-bold text-text-muted uppercase tracking-wider mb-2">
                      KYC Decision History ({(vendorData.vendor as any).verificationHistory.length})
                    </h4>
                    <div className="space-y-2">
                      {(vendorData.vendor as any).verificationHistory.map((item: any) => (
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
                  </div>
                )}
              </Card>

              {/* Offered Tourism Services */}
              <Card className="p-0 overflow-hidden">
                <div className="p-4 border-b border-border">
                  <h3 className="text-sm font-bold text-lake-deep">
                    Tourism Listings ({vendorData.services.length})
                  </h3>
                </div>
                {vendorData.services.length === 0 ? (
                  <div className="py-8 text-center text-xs text-text-muted">No tourism services registered.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] border-b border-border">
                        <tr>
                          <th className="py-2.5 px-4">Service Title</th>
                          <th className="py-2.5 px-4">Price (ETB)</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {vendorData.services.map((svc) => (
                          <tr key={svc._id}>
                            <td className="py-2.5 px-4 font-semibold text-lake-deep">{svc.title}</td>
                            <td className="py-2.5 px-4 font-bold">{svc.price?.toLocaleString()} ETB</td>
                            <td className="py-2.5 px-4">
                              <Badge variant={svc.isActive ? 'success' : 'secondary'}>
                                {svc.isActive ? 'Active' : 'Inactive'}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <Link href={`/admin/services/${svc._id}`}>
                                <Button size="sm" variant="outline">
                                  Inspect &rarr;
                                </Button>
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>

        {/* Status Confirmation Modal */}
        <Modal
          isOpen={statusModalOpen}
          onClose={() => setStatusModalOpen(false)}
          title={`Update Vendor Status: ${targetStatus}`}
          description="Administrative business state change."
        >
          <div className="space-y-4">
            {(targetStatus === 'suspended' || targetStatus === 'rejected') && (
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">
                  Reason for {targetStatus} (Required)
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary focus:ring-1 focus:ring-red-500"
                  placeholder="Record explanation for this business status change..."
                />
              </div>
            )}

            <div className="flex justify-end gap-3 pt-3 border-t border-border">
              <Button size="sm" variant="outline" onClick={() => setStatusModalOpen(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={handleUpdateVendorStatus} disabled={submitting}>
                {submitting ? 'Updating...' : 'Confirm Change'}
              </Button>
            </div>
          </div>
        </Modal>

        <Modal
          isOpen={permitRejectModal.open}
          onClose={() => setPermitRejectModal({ open: false, permitId: null, reason: '' })}
          title="Reject Vendor Permit"
        >
          <div className="space-y-4">
            <p className="text-sm text-text-secondary">Provide a reason for rejecting this permit:</p>
            <textarea
              rows={3}
              value={permitRejectModal.reason}
              onChange={(e) => setPermitRejectModal((prev) => ({ ...prev, reason: e.target.value }))}
              className="w-full p-2.5 rounded-lg border border-border bg-surface text-sm"
              placeholder="e.g. Expired or illegible permit number"
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setPermitRejectModal({ open: false, permitId: null, reason: '' })}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                isLoading={permitSubmitting}
                onClick={() =>
                  permitRejectModal.permitId &&
                  handlePermitDecision(permitRejectModal.permitId, 'reject', permitRejectModal.reason)
                }
              >
                Confirm Rejection
              </Button>
            </div>
          </div>
        </Modal>
      </AdminLayout>
    </ProtectedRoute>
  )
}
