import React, { useEffect, useState } from 'react'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { apiClient } from '@/lib/api/client'
import { useToast } from '@/contexts/ToastContext'

interface AdminDeletionRequest {
  id: string
  status: 'pending' | 'approved' | 'rejected' | 'completed'
  reason?: string | null
  reviewNotes?: string | null
  createdAt: string
  reviewedAt?: string | null
  user?: {
    id: string
    name: string
    email: string
    role: string
    isActive: boolean
  }
  reviewer?: {
    id: string
    name: string
    role: string
  } | null
}

export default function AdminPrivacyRequestsPage() {
  const { toast } = useToast()
  const [requests, setRequests] = useState<AdminDeletionRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<AdminDeletionRequest | null>(null)
  const [decision, setDecision] = useState<'approved' | 'rejected'>('approved')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const loadRequests = async () => {
    try {
      setLoading(true)
      const res = await apiClient.get<{ success: boolean; data?: AdminDeletionRequest[] }>(
        '/admin/privacy/deletion-requests'
      )
      if (res.success && Array.isArray(res.data)) {
        setRequests(res.data)
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load deletion requests')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadRequests()
  }, [])

  const openModal = (item: AdminDeletionRequest, nextDecision: 'approved' | 'rejected') => {
    setSelected(item)
    setDecision(nextDecision)
    setNotes('')
  }

  const handleProcess = async () => {
    if (!selected) return
    if (!notes.trim()) {
      toast.error('Review notes are required')
      return
    }
    setSubmitting(true)
    try {
      const res = await apiClient.put<{ success: boolean; message?: string }>(
        `/admin/privacy/deletion-requests/${selected.id}`,
        { decision, notes: notes.trim() }
      )
      if (res.success) {
        toast.success(res.message || `Deletion request ${decision}.`)
        setSelected(null)
        loadRequests()
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to process request')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin', 'super_admin', 'dpo']}>
      <AdminLayout
        title="Privacy & Data Deletion Queue"
        subtitle="Proclamation 1321/2024 — Review user data deletion requests, remove stored KYC objects, and anonymize accounts"
      >
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={loadRequests} disabled={loading}>
              Refresh Queue
            </Button>
          </div>

          {loading ? (
            <div className="py-16 text-center text-xs text-text-muted">Loading requests...</div>
          ) : requests.length === 0 ? (
            <Card className="p-10 text-center text-xs text-text-secondary">
              No privacy deletion requests have been submitted.
            </Card>
          ) : (
            <div className="space-y-3">
              {requests.map((item) => (
                <Card key={item.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-lake-deep">
                        {item.user?.name || 'Unknown User'}
                      </span>
                      <Badge
                        variant={
                          item.status === 'completed' || item.status === 'approved'
                            ? 'success'
                            : item.status === 'rejected'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {item.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-text-secondary">
                      {item.user?.email} • Role: {item.user?.role} • Requested{' '}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                    {item.reason && (
                      <p className="text-xs text-text-primary">Reason: {item.reason}</p>
                    )}
                    {item.reviewNotes && (
                      <p className="text-xs text-text-muted">
                        DPO / Admin Note: {item.reviewNotes}
                        {item.reviewer?.name ? ` (${item.reviewer.name})` : ''}
                      </p>
                    )}
                  </div>

                  {item.status === 'pending' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button size="sm" variant="danger" onClick={() => openModal(item, 'approved')}>
                        Approve & Anonymize
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openModal(item, 'rejected')}>
                        Reject
                      </Button>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>

        <Modal
          isOpen={Boolean(selected)}
          onClose={() => setSelected(null)}
          title={
            decision === 'approved'
              ? `Approve Deletion: ${selected?.user?.name || ''}`
              : `Reject Deletion: ${selected?.user?.name || ''}`
          }
        >
          <div className="space-y-4">
            <p className="text-xs text-text-secondary">
              {decision === 'approved'
                ? 'Approving will delete any stored KYC objects from object storage, revoke active sessions, and anonymize personal fields.'
                : 'Explain why this deletion request cannot be fulfilled (e.g. active legal/financial hold).'}
            </p>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Review Notes (Required)
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                placeholder="Record DPO / administrator review decision..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setSelected(null)} disabled={submitting}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant={decision === 'approved' ? 'danger' : 'primary'}
                onClick={handleProcess}
                isLoading={submitting}
              >
                Confirm
              </Button>
            </div>
          </div>
        </Modal>
      </AdminLayout>
    </ProtectedRoute>
  )
}
