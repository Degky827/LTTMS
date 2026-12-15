import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { adminFinanceService } from '@/features/admin/services/adminFinanceService'
import { AdminSettlement } from '@/features/admin/types'
import { useToast } from '@/contexts/ToastContext'

type TabKey =
  | 'transactions'
  | 'revenue'
  | 'invoices'
  | 'settlements'
  | 'payouts'
  | 'settings'
  | 'reports'

export default function AdminCommissionsPage() {
  const { toast } = useToast()
  const [activeTab, setActiveTab] = useState<TabKey>('transactions')
  const [loading, setLoading] = useState(true)

  // Revenue Overview
  const [revenuePeriod, setRevenuePeriod] = useState<'daily' | 'monthly' | 'yearly'>('monthly')
  const [revenueSummary, setRevenueSummary] = useState<any>(null)

  // Transactions
  const [commissions, setCommissions] = useState<any[]>([])
  const [txSearch, setTxSearch] = useState('')
  const [txStatus, setTxStatus] = useState('')
  const [txSettlementStatus, setTxSettlementStatus] = useState('')
  const [txPage, setTxPage] = useState(1)
  const [txTotalPages, setTxTotalPages] = useState(1)
  const [txTotal, setTxTotal] = useState(0)

  // Invoices & Vendor Balances
  const [invoices, setInvoices] = useState<any[]>([])
  const [vendorBalances, setVendorBalances] = useState<any[]>([])
  const [billingMonth, setBillingMonth] = useState(new Date().toISOString().slice(0, 7))
  const [generatingInvoices, setGeneratingInvoices] = useState(false)

  // Platform Commission Settlements Received
  const [commissionSettlements, setCommissionSettlements] = useState<any[]>([])
  const [recordModalOpen, setRecordModalOpen] = useState(false)
  const [recVendorId, setRecVendorId] = useState('')
  const [recInvoiceId, setRecInvoiceId] = useState('')
  const [recAmount, setRecAmount] = useState('')
  const [recMethod, setRecMethod] = useState<'monthly_vendor_payment' | 'aggregator_split'>('monthly_vendor_payment')
  const [recRef, setRecRef] = useState('')
  const [recNotes, setRecNotes] = useState('')
  const [recordingSettlement, setRecordingSettlement] = useState(false)

  // Vendor Payout Settlements (existing flow)
  const [payouts, setPayouts] = useState<AdminSettlement[]>([])
  const [selectedPayout, setSelectedPayout] = useState<AdminSettlement | null>(null)
  const [payoutModalOpen, setPayoutModalOpen] = useState(false)
  const [payoutAction, setPayoutAction] = useState<'approve' | 'reject'>('approve')
  const [payoutRejectionReason, setPayoutRejectionReason] = useState('')
  const [submittingPayoutReview, setSubmittingPayoutReview] = useState(false)
  const [completeModalOpen, setCompleteModalOpen] = useState(false)
  const [bankReference, setBankReference] = useState('')
  const [submittingComplete, setSubmittingComplete] = useState(false)

  // Commission Settings (0-10%, default 5%)
  const [defaultRatePct, setDefaultRatePct] = useState<number>(5)
  const [onboardingZeroEnabled, setOnboardingZeroEnabled] = useState(false)
  const [onboardingZeroDays, setOnboardingZeroDays] = useState<number>(30)
  const [settlementMode, setSettlementMode] = useState<'monthly_vendor_payment' | 'aggregator_split'>('monthly_vendor_payment')
  const [savingSettings, setSavingSettings] = useState(false)

  // Financial Report Filters
  const [reportStartDate, setReportStartDate] = useState('')
  const [reportEndDate, setReportEndDate] = useState('')
  const [reportVendorId, setReportVendorId] = useState('')
  const [reportBookingId, setReportBookingId] = useState('')
  const [reportSettlementStatus, setReportSettlementStatus] = useState('')
  const [exportingReport, setExportingReport] = useState(false)

  const loadAll = async () => {
    try {
      setLoading(true)
      const [revRes, txRes, invRes, cSetRes, payRes, setRes] = await Promise.allSettled([
        adminFinanceService.getRevenueSummary(revenuePeriod),
        adminFinanceService.getCommissions({
          search: txSearch.trim() || undefined,
          status: txStatus || undefined,
          settlementStatus: txSettlementStatus || undefined,
          page: txPage,
          limit: 15,
        }),
        adminFinanceService.getCommissionInvoices(),
        adminFinanceService.getCommissionSettlements(),
        adminFinanceService.getSettlements({ limit: 50 }),
        adminFinanceService.getCommissionSettings(),
      ])

      if (revRes.status === 'fulfilled' && revRes.value.success) {
        setRevenueSummary(revRes.value.data)
      }
      if (txRes.status === 'fulfilled' && txRes.value.success) {
        setCommissions(txRes.value.data || [])
        setTxTotal((txRes.value as any).total || 0)
        setTxTotalPages((txRes.value as any).pages || 1)
      }
      if (invRes.status === 'fulfilled' && invRes.value.success && invRes.value.data) {
        setInvoices(invRes.value.data.invoices || [])
        setVendorBalances(invRes.value.data.vendorBalances || [])
      }
      if (cSetRes.status === 'fulfilled' && cSetRes.value.success && cSetRes.value.data) {
        setCommissionSettlements(cSetRes.value.data)
      }
      if (payRes.status === 'fulfilled' && payRes.value.success && payRes.value.data) {
        setPayouts(payRes.value.data)
      }
      if (setRes.status === 'fulfilled' && setRes.value.success && setRes.value.data) {
        const s = setRes.value.data
        setDefaultRatePct(Math.round(Number(s.defaultRate ?? 0.05) * 10000) / 100)
        setOnboardingZeroEnabled(Boolean(s.onboardingZeroEnabled))
        setOnboardingZeroDays(Number(s.onboardingZeroDays ?? 30))
        setSettlementMode(s.settlementMode || 'monthly_vendor_payment')
      }
    } catch {
      toast.error('Failed to load commission management data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [revenuePeriod, txSearch, txStatus, txSettlementStatus, txPage])

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    if (defaultRatePct < 0 || defaultRatePct > 10) {
      toast.error('Commission rate must be between 0% and 10%')
      return
    }
    try {
      setSavingSettings(true)
      const res = await adminFinanceService.updateCommissionSettings({
        defaultRate: Math.round((defaultRatePct / 100) * 10000) / 10000,
        onboardingZeroEnabled,
        onboardingZeroDays,
        settlementMode,
      })
      if (res.success) {
        toast.success('Commission settings updated and recorded in audit log')
        loadAll()
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update commission settings')
    } finally {
      setSavingSettings(false)
    }
  }

  const handleGenerateInvoices = async () => {
    try {
      setGeneratingInvoices(true)
      const res = await adminFinanceService.generateMonthlyInvoices(billingMonth)
      if (res.success) {
        toast.success(res.message || 'Monthly commission invoices generated')
        loadAll()
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to generate invoices')
    } finally {
      setGeneratingInvoices(false)
    }
  }

  const openRecordSettlementForInvoice = (inv?: any) => {
    if (inv) {
      setRecVendorId(inv.vendorId || '')
      setRecInvoiceId(inv.id || '')
      setRecAmount(String(inv.outstandingAmount ?? inv.totalCommission ?? ''))
      setRecMethod('monthly_vendor_payment')
    } else {
      setRecVendorId('')
      setRecInvoiceId('')
      setRecAmount('')
      setRecMethod('monthly_vendor_payment')
    }
    setRecRef('')
    setRecNotes('')
    setRecordModalOpen(true)
  }

  const handleRecordSettlement = async (e: React.FormEvent) => {
    e.preventDefault()
    const amountNum = Number(recAmount)
    if (!amountNum || amountNum <= 0) {
      toast.error('Please enter a valid positive settlement amount')
      return
    }
    try {
      setRecordingSettlement(true)
      const res = await adminFinanceService.recordCommissionSettlement({
        vendorId: recVendorId || null,
        invoiceId: recInvoiceId || null,
        amount: amountNum,
        settlementMethod: recMethod,
        settlementReference: recRef.trim() || undefined,
        notes: recNotes.trim() || undefined,
      })
      if (res.success) {
        toast.success('Platform commission settlement recorded')
        setRecordModalOpen(false)
        loadAll()
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to record settlement')
    } finally {
      setRecordingSettlement(false)
    }
  }

  const handleExportReport = async () => {
    try {
      setExportingReport(true)
      await adminFinanceService.downloadCommissionReport({
        startDate: reportStartDate || undefined,
        endDate: reportEndDate || undefined,
        vendorId: reportVendorId || undefined,
        bookingId: reportBookingId.trim() || undefined,
        settlementStatus: reportSettlementStatus || undefined,
      })
      toast.success('Commission financial report downloaded')
    } catch (err: any) {
      toast.error(err?.message || 'Failed to export report')
    } finally {
      setExportingReport(false)
    }
  }

  const handleReviewPayout = async () => {
    if (!selectedPayout) return
    if (payoutAction === 'reject' && !payoutRejectionReason.trim()) {
      toast.error('Rejection reason is required')
      return
    }
    try {
      setSubmittingPayoutReview(true)
      const res = await adminFinanceService.reviewSettlement(selectedPayout._id, {
        action: payoutAction,
        rejectionReason: payoutRejectionReason,
      })
      if (res.success) {
        toast.success(`Vendor payout ${payoutAction}d`)
        setPayoutModalOpen(false)
        loadAll()
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Review failed')
    } finally {
      setSubmittingPayoutReview(false)
    }
  }

  const handleCompletePayout = async () => {
    if (!selectedPayout || !bankReference.trim()) {
      toast.error('Bank transaction reference is required')
      return
    }
    try {
      setSubmittingComplete(true)
      const res = await adminFinanceService.completeSettlement(selectedPayout._id, bankReference)
      if (res.success) {
        toast.success('Vendor payout completed')
        setCompleteModalOpen(false)
        loadAll()
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Completion failed')
    } finally {
      setSubmittingComplete(false)
    }
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'transactions', label: `Commission Transactions (${txTotal})` },
    { key: 'revenue', label: 'Platform Revenue' },
    { key: 'invoices', label: `Vendor Commission & Invoices (${invoices.length})` },
    { key: 'settlements', label: `Settlement Records (${commissionSettlements.length})` },
    { key: 'payouts', label: `Vendor Payouts (${payouts.length})` },
    { key: 'settings', label: 'Commission Settings' },
    { key: 'reports', label: 'Financial Reports' },
  ]

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Commission Management"
        subtitle="Configure platform rates (0–10%), track earned vs collected revenue, manage vendor invoices, and record settlements"
      >
        <div className="space-y-6">
          {/* Top KPI Summary Cards (Distinguishing Earned vs Collected vs Outstanding) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4 border-l-4 border-amber-warm">
              <span className="text-[11px] font-bold uppercase text-text-muted tracking-wider block">
                Total Commission Earned
              </span>
              <p className="text-xl font-black text-amber-900 mt-1">
                {(revenueSummary?.totalCommissionEarned ?? 0).toLocaleString()} ETB
              </p>
              <span className="text-[10px] text-amber-800">Calculated from eligible bookings</span>
            </Card>

            <Card className="p-4 border-l-4 border-emerald-600">
              <span className="text-[11px] font-bold uppercase text-text-muted tracking-wider block">
                Collected Commission
              </span>
              <p className="text-xl font-black text-emerald-800 mt-1">
                {(revenueSummary?.collectedCommission ?? 0).toLocaleString()} ETB
              </p>
              <span className="text-[10px] text-emerald-700">Money actually received by platform</span>
            </Card>

            <Card className="p-4 border-l-4 border-sky-500">
              <span className="text-[11px] font-bold uppercase text-text-muted tracking-wider block">
                Pending / Outstanding
              </span>
              <p className="text-xl font-black text-lake-deep mt-1">
                {(revenueSummary?.outstandingCommission ?? 0).toLocaleString()} ETB
              </p>
              <span className="text-[10px] text-sky-700">
                {(revenueSummary?.pendingCommission ?? 0).toLocaleString()} ETB uncollected in tx
              </span>
            </Card>

            <Card className="p-4 border-l-4 border-rose-500">
              <span className="text-[11px] font-bold uppercase text-text-muted tracking-wider block">
                Refund Adjustments
              </span>
              <p className="text-xl font-black text-rose-700 mt-1">
                {(revenueSummary?.totalRefundAdjustments ?? 0).toLocaleString()} ETB
              </p>
              <span className="text-[10px] text-rose-700">Reversed / adjusted on refunds</span>
            </Card>
          </div>

          {/* Tabs Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex flex-wrap gap-2">
              {tabs.map((t) => (
                <Button
                  key={t.key}
                  size="sm"
                  variant={activeTab === t.key ? 'primary' : 'outline'}
                  onClick={() => setActiveTab(t.key)}
                >
                  {t.label}
                </Button>
              ))}
            </div>
            <Button size="sm" variant="outline" onClick={loadAll} disabled={loading}>
              Refresh
            </Button>
          </div>

          {/* TAB 1: COMMISSION TRANSACTIONS */}
          {activeTab === 'transactions' && (
            <div className="space-y-4">
              <Card className="p-4 flex flex-col sm:flex-row items-center gap-3">
                <div className="flex-1 w-full">
                  <Input
                    value={txSearch}
                    onChange={(e) => {
                      setTxSearch(e.target.value)
                      setTxPage(1)
                    }}
                    placeholder="Search by Booking Reference, Booking ID, or Vendor..."
                  />
                </div>
                <select
                  value={txStatus}
                  onChange={(e) => {
                    setTxStatus(e.target.value)
                    setTxPage(1)
                  }}
                  className="text-xs rounded-lg border border-border p-2 bg-white text-text-primary"
                >
                  <option value="">All Statuses</option>
                  <option value="earned">Earned</option>
                  <option value="adjusted">Adjusted (Partial Refund)</option>
                  <option value="reversed">Reversed (Full Refund)</option>
                </select>
                <select
                  value={txSettlementStatus}
                  onChange={(e) => {
                    setTxSettlementStatus(e.target.value)
                    setTxPage(1)
                  }}
                  className="text-xs rounded-lg border border-border p-2 bg-white text-text-primary"
                >
                  <option value="">All Settlement States</option>
                  <option value="pending">Pending</option>
                  <option value="collected">Collected</option>
                  <option value="partially_collected">Partially Collected</option>
                  <option value="reversed">Reversed</option>
                </select>
              </Card>

              <Card className="p-0 overflow-hidden">
                {loading ? (
                  <div className="py-16 text-center text-xs text-text-muted">Loading commission transactions...</div>
                ) : commissions.length === 0 ? (
                  <div className="py-16 text-center text-xs text-text-secondary">
                    No commission transactions match the current filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] tracking-wider border-b border-border">
                        <tr>
                          <th className="py-3 px-4">Booking ID</th>
                          <th className="py-3 px-4">Vendor</th>
                          <th className="py-3 px-4">Booking Amount</th>
                          <th className="py-3 px-4">Rate</th>
                          <th className="py-3 px-4">Commission</th>
                          <th className="py-3 px-4">Vendor Earnings</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4">Settlement</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {commissions.map((c) => (
                          <tr key={c._id} className="hover:bg-surface-elevated transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-lake-deep">
                              <Link href={`/admin/bookings/${c.bookingId}`} className="hover:underline">
                                {c.booking?.bookingReference || c.bookingId?.slice(-8)}
                              </Link>
                            </td>
                            <td className="py-3 px-4 text-text-primary">
                              {c.vendor?.businessName || '—'}
                            </td>
                            <td className="py-3 px-4 font-semibold text-text-primary">
                              {(c.grossAmount ?? 0).toLocaleString()} ETB
                            </td>
                            <td className="py-3 px-4 font-mono text-lake-teal">
                              {c.commissionRate ?? 0}%
                            </td>
                            <td className="py-3 px-4 font-bold text-amber-900">
                              {(c.commissionAmount ?? 0).toLocaleString()} ETB
                              {c.adjustedAmount > 0 && (
                                <span className="block text-[10px] text-rose-600">
                                  -{c.adjustedAmount.toLocaleString()} adjusted
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 font-bold text-emerald-800">
                              {(c.vendorEarning ?? 0).toLocaleString()} ETB
                            </td>
                            <td className="py-3 px-4">
                              <Badge
                                variant={
                                  c.status === 'earned'
                                    ? 'success'
                                    : c.status === 'adjusted'
                                    ? 'warning'
                                    : c.status === 'reversed'
                                    ? 'danger'
                                    : 'secondary'
                                }
                              >
                                {c.status}
                              </Badge>
                            </td>
                            <td className="py-3 px-4">
                              <Badge
                                variant={
                                  c.settlementStatus === 'collected'
                                    ? 'success'
                                    : c.settlementStatus === 'partially_collected'
                                    ? 'primary'
                                    : c.settlementStatus === 'reversed'
                                    ? 'danger'
                                    : 'warning'
                                }
                              >
                                {(c.settlementStatus || 'pending').replace(/_/g, ' ')}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {txTotalPages > 1 && (
                  <div className="p-4 border-t border-border flex items-center justify-between">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={txPage <= 1}
                      onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                    >
                      &larr; Previous
                    </Button>
                    <span className="text-xs text-text-secondary">
                      Page {txPage} of {txTotalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={txPage >= txTotalPages}
                      onClick={() => setTxPage((p) => p + 1)}
                    >
                      Next &rarr;
                    </Button>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* TAB 2: PLATFORM REVENUE */}
          {activeTab === 'revenue' && (
            <Card className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-lake-deep">Platform Revenue Summaries</h3>
                  <p className="text-xs text-text-secondary">
                    Compare earned commission vs collected commission across daily, monthly, and yearly periods.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(['daily', 'monthly', 'yearly'] as const).map((p) => (
                    <Button
                      key={p}
                      size="sm"
                      variant={revenuePeriod === p ? 'primary' : 'outline'}
                      onClick={() => setRevenuePeriod(p)}
                    >
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </Button>
                  ))}
                </div>
              </div>

              {!revenueSummary?.breakdown?.length ? (
                <div className="py-12 text-center text-xs text-text-secondary">
                  No revenue periods recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] tracking-wider border-b border-border">
                      <tr>
                        <th className="py-3 px-4">Period</th>
                        <th className="py-3 px-4">Bookings</th>
                        <th className="py-3 px-4">Gross Volume</th>
                        <th className="py-3 px-4">Commission Earned</th>
                        <th className="py-3 px-4">Collected</th>
                        <th className="py-3 px-4">Pending</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {revenueSummary.breakdown.map((row: any) => (
                        <tr key={row.period} className="hover:bg-surface-elevated">
                          <td className="py-3 px-4 font-mono font-bold text-lake-deep">{row.period}</td>
                          <td className="py-3 px-4">{row.bookingsCount}</td>
                          <td className="py-3 px-4 font-semibold">{row.grossVolume.toLocaleString()} ETB</td>
                          <td className="py-3 px-4 font-bold text-amber-900">
                            {row.commissionEarned.toLocaleString()} ETB
                          </td>
                          <td className="py-3 px-4 font-bold text-emerald-700">
                            {row.commissionCollected.toLocaleString()} ETB
                          </td>
                          <td className="py-3 px-4 font-semibold text-sky-700">
                            {row.commissionPending.toLocaleString()} ETB
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* TAB 3: VENDOR COMMISSION & INVOICES */}
          {activeTab === 'invoices' && (
            <div className="space-y-6">
              <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-lake-deep">Monthly Commission Invoices</h3>
                  <p className="text-xs text-text-secondary">
                    Generate monthly invoices for vendor-owed commissions and track payment status.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={billingMonth}
                    onChange={(e) => setBillingMonth(e.target.value)}
                    className="text-xs rounded-lg border border-border p-2 bg-white text-text-primary"
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleGenerateInvoices}
                    disabled={generatingInvoices}
                  >
                    {generatingInvoices ? 'Generating...' : 'Generate Invoices'}
                  </Button>
                </div>
              </Card>

              {/* Vendor Owed Summary */}
              <Card className="p-0 overflow-hidden">
                <div className="p-4 border-b border-border">
                  <h4 className="text-xs font-bold uppercase text-text-secondary tracking-wider">
                    Commission Owed by Vendor ({vendorBalances.length})
                  </h4>
                </div>
                {vendorBalances.length === 0 ? (
                  <div className="p-8 text-center text-xs text-text-secondary">
                    No vendor commission balances recorded.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] border-b border-border">
                        <tr>
                          <th className="py-2.5 px-4">Vendor</th>
                          <th className="py-2.5 px-4">Bookings</th>
                          <th className="py-2.5 px-4">Earned</th>
                          <th className="py-2.5 px-4">Collected</th>
                          <th className="py-2.5 px-4">Owed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {vendorBalances.map((v) => (
                          <tr key={v.vendorId} className="hover:bg-surface-elevated">
                            <td className="py-2.5 px-4 font-bold text-lake-deep">{v.businessName}</td>
                            <td className="py-2.5 px-4">{v.bookingsCount}</td>
                            <td className="py-2.5 px-4">{v.totalCommissionEarned.toLocaleString()} ETB</td>
                            <td className="py-2.5 px-4 text-emerald-700">
                              {v.totalCommissionCollected.toLocaleString()} ETB
                            </td>
                            <td className="py-2.5 px-4 font-bold text-amber-900">
                              {v.commissionOwed.toLocaleString()} ETB
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* Invoices Table */}
              <Card className="p-0 overflow-hidden">
                <div className="p-4 border-b border-border">
                  <h4 className="text-xs font-bold uppercase text-text-secondary tracking-wider">
                    Generated Invoices ({invoices.length})
                  </h4>
                </div>
                {invoices.length === 0 ? (
                  <div className="p-8 text-center text-xs text-text-secondary">
                    No monthly invoices generated yet. Select a month and click &ldquo;Generate Invoices&rdquo;.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] border-b border-border">
                        <tr>
                          <th className="py-2.5 px-4">Invoice #</th>
                          <th className="py-2.5 px-4">Vendor</th>
                          <th className="py-2.5 px-4">Month</th>
                          <th className="py-2.5 px-4">Total Commission</th>
                          <th className="py-2.5 px-4">Paid</th>
                          <th className="py-2.5 px-4">Outstanding</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {invoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-surface-elevated">
                            <td className="py-2.5 px-4 font-mono font-bold text-lake-deep">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-2.5 px-4">{inv.vendor?.businessName || '—'}</td>
                            <td className="py-2.5 px-4 font-mono">{inv.billingMonth}</td>
                            <td className="py-2.5 px-4 font-semibold">
                              {(inv.totalCommission ?? 0).toLocaleString()} ETB
                            </td>
                            <td className="py-2.5 px-4 text-emerald-700">
                              {(inv.paidAmount ?? 0).toLocaleString()} ETB
                            </td>
                            <td className="py-2.5 px-4 font-bold text-amber-900">
                              {(inv.outstandingAmount ?? 0).toLocaleString()} ETB
                            </td>
                            <td className="py-2.5 px-4">
                              <Badge
                                variant={
                                  inv.status === 'paid'
                                    ? 'success'
                                    : inv.status === 'overdue'
                                    ? 'danger'
                                    : 'warning'
                                }
                              >
                                {inv.status}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {inv.status !== 'paid' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openRecordSettlementForInvoice(inv)}
                                >
                                  Record Payment
                                </Button>
                              )}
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

          {/* TAB 4: PLATFORM COMMISSION SETTLEMENT RECORDS */}
          {activeTab === 'settlements' && (
            <div className="space-y-4">
              <Card className="p-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-lake-deep">Platform Commission Settlements</h3>
                  <p className="text-xs text-text-secondary">
                    Track actual commission payments received via aggregator split or monthly vendor payments.
                  </p>
                </div>
                <Button size="sm" variant="primary" onClick={() => openRecordSettlementForInvoice()}>
                  + Record Settlement
                </Button>
              </Card>

              <Card className="p-0 overflow-hidden">
                {commissionSettlements.length === 0 ? (
                  <div className="py-12 text-center text-xs text-text-secondary">
                    No commission settlements recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] border-b border-border">
                        <tr>
                          <th className="py-3 px-4">Reference</th>
                          <th className="py-3 px-4">Method</th>
                          <th className="py-3 px-4">Vendor / Invoice</th>
                          <th className="py-3 px-4">Amount</th>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {commissionSettlements.map((cs) => (
                          <tr key={cs.id} className="hover:bg-surface-elevated">
                            <td className="py-3 px-4 font-mono font-bold text-lake-deep">
                              {cs.settlementReference}
                            </td>
                            <td className="py-3 px-4 capitalize">
                              {(cs.settlementMethod || 'monthly_vendor_payment').replace(/_/g, ' ')}
                            </td>
                            <td className="py-3 px-4">
                              {cs.vendor?.businessName || 'Platform-wide'}
                              {cs.invoice?.invoiceNumber && (
                                <span className="block font-mono text-[10px] text-text-muted">
                                  {cs.invoice.invoiceNumber}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 font-bold text-emerald-700">
                              {(cs.amount ?? 0).toLocaleString()} ETB
                            </td>
                            <td className="py-3 px-4 text-text-secondary">
                              {new Date(cs.settlementDate).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-4">
                              <Badge variant="success">{cs.status}</Badge>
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

          {/* TAB 5: VENDOR PAYOUT REQUESTS (EXISTING FLOW) */}
          {activeTab === 'payouts' && (
            <Card className="p-0 overflow-hidden">
              {payouts.length === 0 ? (
                <div className="py-14 text-center text-xs text-text-secondary">
                  No vendor payout requests in queue.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] border-b border-border">
                      <tr>
                        <th className="py-3 px-4">Vendor</th>
                        <th className="py-3 px-4">Amount</th>
                        <th className="py-3 px-4">Bank</th>
                        <th className="py-3 px-4">Requested</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {payouts.map((s) => (
                        <tr key={s._id} className="hover:bg-surface-elevated">
                          <td className="py-3 px-4 font-bold text-lake-deep">
                            {s.vendor?.businessName || 'Tourism Vendor'}
                          </td>
                          <td className="py-3 px-4 font-black text-lake-deep">
                            {(s.amount ?? 0).toLocaleString()} ETB
                          </td>
                          <td className="py-3 px-4">{s.destinationBank || 'Bank Transfer'}</td>
                          <td className="py-3 px-4 text-text-muted">
                            {new Date(s.requestedAt || Date.now()).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant={s.status === 'completed' ? 'success' : 'warning'}>
                              {s.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5">
                            {s.status === 'requested' && (
                              <>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={() => {
                                    setSelectedPayout(s)
                                    setPayoutAction('approve')
                                    setPayoutModalOpen(true)
                                  }}
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setSelectedPayout(s)
                                    setPayoutAction('reject')
                                    setPayoutModalOpen(true)
                                  }}
                                >
                                  Reject
                                </Button>
                              </>
                            )}
                            {s.status === 'approved' && (
                              <Button
                                size="sm"
                                variant="warning"
                                onClick={() => {
                                  setSelectedPayout(s)
                                  setBankReference('')
                                  setCompleteModalOpen(true)
                                }}
                              >
                                Mark Transferred
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* TAB 6: COMMISSION SETTINGS */}
          {activeTab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-lake-deep">Platform Commission Settings</h3>
                  <p className="text-xs text-text-secondary">
                    Default rate is 5%. Administrators can configure between 0% and 10% and enable 0% vendor onboarding.
                  </p>
                </div>

                <form onSubmit={handleSaveSettings} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-text-primary mb-1">
                      Platform Commission Rate (0% – 10%)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={10}
                      step={0.1}
                      value={defaultRatePct}
                      onChange={(e) => setDefaultRatePct(Number(e.target.value))}
                      required
                    />
                  </div>

                  <div className="p-3 rounded-lg bg-surface-elevated border border-border space-y-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-lake-deep cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onboardingZeroEnabled}
                        onChange={(e) => setOnboardingZeroEnabled(e.target.checked)}
                      />
                      Enable 0% Commission During Vendor Onboarding
                    </label>
                    {onboardingZeroEnabled && (
                      <div>
                        <label className="block text-xs font-semibold text-text-secondary mb-1">
                          Onboarding Grace Period (Days)
                        </label>
                        <Input
                          type="number"
                          min={1}
                          max={365}
                          value={onboardingZeroDays}
                          onChange={(e) => setOnboardingZeroDays(Number(e.target.value))}
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-text-primary mb-1">
                      Default Settlement Mode
                    </label>
                    <select
                      value={settlementMode}
                      onChange={(e) => setSettlementMode(e.target.value as any)}
                      className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                    >
                      <option value="monthly_vendor_payment">Monthly Vendor Payment (Invoice-based)</option>
                      <option value="aggregator_split">Aggregator Split Settlement (Chapa Sandbox)</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-3 pt-2">
                    <Button type="submit" variant="primary" disabled={savingSettings}>
                      {savingSettings ? 'Saving...' : 'Save Commission Settings'}
                    </Button>
                    <Link href="/admin/commissions/configuration">
                      <Button type="button" variant="outline">
                        Vendor / Category Rule Overrides &rarr;
                      </Button>
                    </Link>
                  </div>
                </form>
              </Card>

              <Card className="p-6 space-y-3 h-fit bg-lake-deep/5 border-lake-teal/30">
                <h4 className="text-sm font-bold text-lake-deep">Policy &amp; Audit Notes</h4>
                <ul className="text-xs text-text-secondary space-y-2 list-disc pl-4">
                  <li>All commission rate changes are recorded in immutable Audit Logs.</li>
                  <li>Eligible paid/completed bookings automatically calculate commission using the active rule.</li>
                  <li>Duplicate commission records per booking are blocked at both service and database levels.</li>
                  <li>Sandbox payments only — no live funds are processed.</li>
                </ul>
              </Card>
            </div>
          )}

          {/* TAB 7: FINANCIAL REPORTS */}
          {activeTab === 'reports' && (
            <Card className="p-6 space-y-5">
              <div>
                <h3 className="text-sm font-bold text-lake-deep">Commission Financial Reports</h3>
                <p className="text-xs text-text-secondary">
                  Filter commission transactions by date, vendor, booking ID, or settlement status and export to CSV / Excel.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary mb-1">Start Date</label>
                  <Input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary mb-1">End Date</label>
                  <Input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary mb-1">Vendor</label>
                  <select
                    value={reportVendorId}
                    onChange={(e) => setReportVendorId(e.target.value)}
                    className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                  >
                    <option value="">All Vendors</option>
                    {vendorBalances.map((v) => (
                      <option key={v.vendorId} value={v.vendorId}>
                        {v.businessName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary mb-1">Booking ID</label>
                  <Input
                    value={reportBookingId}
                    onChange={(e) => setReportBookingId(e.target.value)}
                    placeholder="Optional booking ID"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary mb-1">Settlement Status</label>
                  <select
                    value={reportSettlementStatus}
                    onChange={(e) => setReportSettlementStatus(e.target.value)}
                    className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                  >
                    <option value="">All States</option>
                    <option value="pending">Pending</option>
                    <option value="collected">Collected</option>
                    <option value="partially_collected">Partially Collected</option>
                    <option value="reversed">Reversed</option>
                    <option value="adjusted">Adjusted</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <Button variant="primary" onClick={handleExportReport} disabled={exportingReport}>
                  {exportingReport ? 'Generating CSV...' : '📥 Export Commission Report (CSV / Excel)'}
                </Button>
              </div>
            </Card>
          )}
        </div>

        {/* Record Platform Commission Settlement Modal */}
        <Modal
          isOpen={recordModalOpen}
          onClose={() => setRecordModalOpen(false)}
          title="Record Commission Settlement Received"
          description="Log an aggregator split settlement or monthly vendor commission payment."
        >
          <form onSubmit={handleRecordSettlement} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Settlement Method</label>
              <select
                value={recMethod}
                onChange={(e) => setRecMethod(e.target.value as any)}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
              >
                <option value="monthly_vendor_payment">Monthly Vendor Payment</option>
                <option value="aggregator_split">Aggregator Split Settlement</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Vendor (Optional)</label>
              <select
                value={recVendorId}
                onChange={(e) => setRecVendorId(e.target.value)}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
              >
                <option value="">Platform-wide / Aggregator Batch</option>
                {vendorBalances.map((v) => (
                  <option key={v.vendorId} value={v.vendorId}>
                    {v.businessName} (Owed: {v.commissionOwed.toLocaleString()} ETB)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Amount Received (ETB)</label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Settlement Reference (Optional)
              </label>
              <Input
                value={recRef}
                onChange={(e) => setRecRef(e.target.value)}
                placeholder="e.g. CBE-TRX-20261215-001"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Notes</label>
              <textarea
                value={recNotes}
                onChange={(e) => setRecNotes(e.target.value)}
                rows={2}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setRecordModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={recordingSettlement}>
                {recordingSettlement ? 'Recording...' : 'Save Settlement'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Vendor Payout Review Modal */}
        <Modal
          isOpen={payoutModalOpen}
          onClose={() => setPayoutModalOpen(false)}
          title={`${payoutAction === 'approve' ? 'Approve' : 'Reject'} Vendor Payout`}
          description={`Vendor: ${selectedPayout?.vendor?.businessName || ''}`}
        >
          <div className="space-y-4">
            {payoutAction === 'reject' && (
              <textarea
                value={payoutRejectionReason}
                onChange={(e) => setPayoutRejectionReason(e.target.value)}
                rows={3}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                placeholder="Reason for rejection..."
              />
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPayoutModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant={payoutAction === 'approve' ? 'primary' : 'danger'}
                onClick={handleReviewPayout}
                disabled={submittingPayoutReview}
              >
                Confirm
              </Button>
            </div>
          </div>
        </Modal>

        {/* Complete Vendor Payout Modal */}
        <Modal
          isOpen={completeModalOpen}
          onClose={() => setCompleteModalOpen(false)}
          title="Complete Vendor Payout"
          description="Enter bank transfer reference number."
        >
          <div className="space-y-4">
            <Input
              value={bankReference}
              onChange={(e) => setBankReference(e.target.value)}
              placeholder="e.g. CBE-TRX-20261215"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCompleteModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleCompletePayout} disabled={submittingComplete}>
                Complete Transfer
              </Button>
            </div>
          </div>
        </Modal>
      </AdminLayout>
    </ProtectedRoute>
  )
}
