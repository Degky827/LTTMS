import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { adminUserService } from '@/features/admin/services/adminUserService'
import { adminAuditService } from '@/features/admin/services/adminAuditService'
import { adminFinanceService } from '@/features/admin/services/adminFinanceService'
import { adminRefundService } from '@/features/admin/services/adminRefundService'
import { adminReviewService } from '@/features/admin/services/adminReviewService'
import { AdminUser } from '@/features/admin/types'
import { useToast } from '@/contexts/ToastContext'

export default function AdminFraudMonitoringPage() {
  const { toast } = useToast()
  const [suspendedUsers, setSuspendedUsers] = useState<AdminUser[]>([])
  const [lockedUsers, setLockedUsers] = useState<AdminUser[]>([])
  const [failedPayments, setFailedPayments] = useState<any[]>([])
  const [pendingRefunds, setPendingRefunds] = useState<any[]>([])
  const [flaggedReviews, setFlaggedReviews] = useState<any[]>([])
  const [securityEvents, setSecurityEvents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const loadSignals = async () => {
    try {
      setLoading(true)
      const [suspRes, lockRes, payRes, refRes, revRes, auditRes] = await Promise.allSettled([
        adminUserService.getUsers({ status: 'suspended', limit: 20 }),
        adminUserService.getUsers({ status: 'locked', limit: 20 }),
        adminFinanceService.getPayments({ status: 'failed', limit: 20 }),
        adminRefundService.getRefunds({ status: 'pending', limit: 20 }),
        adminReviewService.getReviews({ flagged: 'true', limit: 20 }),
        adminAuditService.getAuditLogs({ limit: 25 }),
      ])

      if (suspRes.status === 'fulfilled' && suspRes.value.success && suspRes.value.data) {
        setSuspendedUsers(suspRes.value.data)
      }
      if (lockRes.status === 'fulfilled' && lockRes.value.success && lockRes.value.data) {
        setLockedUsers(lockRes.value.data)
      }
      if (payRes.status === 'fulfilled' && payRes.value.success && payRes.value.data) {
        setFailedPayments(payRes.value.data)
      }
      if (refRes.status === 'fulfilled' && refRes.value.success && refRes.value.data) {
        setPendingRefunds(refRes.value.data)
      }
      if (revRes.status === 'fulfilled' && revRes.value.success && revRes.value.data) {
        setFlaggedReviews(revRes.value.data)
      }
      if (auditRes.status === 'fulfilled' && auditRes.value.success && auditRes.value.data) {
        setSecurityEvents(auditRes.value.data)
      }
    } catch (err: any) {
      toast.error('Failed to load fraud monitoring signals')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadSignals()
  }, [])

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Fraud Monitoring & Risk Signals"
        subtitle="Monitor suspended or locked accounts, failed payment attempts, pending refunds, and security events"
      >
        <div className="space-y-6">
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={loadSignals}>
              Refresh Signals
            </Button>
          </div>

          {/* Risk Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-text-secondary uppercase">Suspended Accounts</p>
              <p className="text-2xl font-bold text-red-600 mt-1">{suspendedUsers.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-text-secondary uppercase">Locked Accounts</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">{lockedUsers.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-text-secondary uppercase">Failed Payments</p>
              <p className="text-2xl font-bold text-lake-deep mt-1">{failedPayments.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-text-secondary uppercase">Pending Refunds</p>
              <p className="text-2xl font-bold text-lake-teal mt-1">{pendingRefunds.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-text-secondary uppercase">Flagged Reviews</p>
              <p className="text-2xl font-bold text-rose-600 mt-1">{flaggedReviews.length}</p>
            </Card>
          </div>

          {loading ? (
            <Card className="p-12 text-center text-xs text-text-muted">
              Analyzing platform risk signals...
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Flagged / Suspended / Locked Users */}
              <Card className="p-0 overflow-hidden">
                <div className="p-4 border-b border-border flex items-center justify-between">
                  <h3 className="text-sm font-bold text-lake-deep">Suspended &amp; Locked Users</h3>
                  <Link href="/admin/tourists" className="text-xs font-semibold text-lake-teal hover:underline">
                    View Tourists &rarr;
                  </Link>
                </div>
                {suspendedUsers.length === 0 && lockedUsers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-text-secondary">
                    No suspended or locked accounts detected.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {[...suspendedUsers, ...lockedUsers].slice(0, 10).map((u) => (
                      <div key={u._id} className="p-4 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-bold text-lake-deep">{u.name}</p>
                          <p className="text-[11px] text-text-secondary">{u.email}</p>
                          {u.suspendedReason && (
                            <p className="text-[11px] text-red-600 mt-0.5">{u.suspendedReason}</p>
                          )}
                        </div>
                        <Badge variant={u.isSuspended ? 'danger' : 'warning'}>
                          {u.isSuspended ? 'Suspended' : 'Locked'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Failed Payments */}
              <Card className="p-0 overflow-hidden">
                <div className="p-4 border-b border-border flex items-center justify-between">
                  <h3 className="text-sm font-bold text-lake-deep">Failed Payment Attempts</h3>
                  <Link href="/admin/payments" className="text-xs font-semibold text-lake-teal hover:underline">
                    All Payments &rarr;
                  </Link>
                </div>
                {failedPayments.length === 0 ? (
                  <div className="p-8 text-center text-xs text-text-secondary">
                    No failed payment transactions recorded.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {failedPayments.slice(0, 10).map((p: any) => (
                      <div key={p.id || p._id} className="p-4 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-mono font-bold text-lake-deep">{p.txRef || p.id}</p>
                          <p className="text-[11px] text-text-secondary">
                            {p.amount} ETB • {p.createdAt ? new Date(p.createdAt).toLocaleString() : ''}
                          </p>
                        </div>
                        <Badge variant="danger">Failed</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Recent Audit / Security Events */}
              <Card className="p-0 overflow-hidden lg:col-span-2">
                <div className="p-4 border-b border-border flex items-center justify-between">
                  <h3 className="text-sm font-bold text-lake-deep">Recent Audit &amp; Security Events</h3>
                  <Link href="/admin/audit-logs" className="text-xs font-semibold text-lake-teal hover:underline">
                    Full Audit Trail &rarr;
                  </Link>
                </div>
                {securityEvents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-text-secondary">
                    No recent audit events.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] tracking-wider border-b border-border">
                        <tr>
                          <th className="py-2.5 px-4">Action</th>
                          <th className="py-2.5 px-4">Target</th>
                          <th className="py-2.5 px-4">IP Address</th>
                          <th className="py-2.5 px-4">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {securityEvents.slice(0, 10).map((ev) => (
                          <tr key={ev._id || ev.id || ev.timestamp || ev.createdAt} className="hover:bg-[#F8FAF9]/60">
                            <td className="py-2.5 px-4 font-mono font-semibold text-lake-deep">{ev.action}</td>
                            <td className="py-2.5 px-4 text-text-secondary">{ev.targetType || ev.targetEntity || 'System'}</td>
                            <td className="py-2.5 px-4 font-mono text-[11px]">{ev.ipAddress || '—'}</td>
                            <td className="py-2.5 px-4 text-text-secondary">
                              {(ev.timestamp || ev.createdAt) ? new Date(ev.timestamp || ev.createdAt).toLocaleString() : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      </AdminLayout>
    </ProtectedRoute>
  )
}
