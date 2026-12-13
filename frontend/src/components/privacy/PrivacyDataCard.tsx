import React, { useEffect, useState } from 'react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { apiClient } from '@/lib/api/client'
import { useLanguage } from '@/contexts/LanguageContext'

interface DeletionRequestItem {
  id: string
  status: 'pending' | 'approved' | 'rejected' | 'completed'
  reason?: string | null
  reviewNotes?: string | null
  createdAt: string
}

export const PrivacyDataCard: React.FC = () => {
  const { language } = useLanguage()
  const isAm = language === 'am'

  const [exporting, setExporting] = useState(false)
  const [submittingDeletion, setSubmittingDeletion] = useState(false)
  const [reason, setReason] = useState('')
  const [confirmDeletion, setConfirmDeletion] = useState(false)
  const [requests, setRequests] = useState<DeletionRequestItem[]>([])
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const loadDeletionRequests = async () => {
    try {
      const res = await apiClient.get<{ success: boolean; data?: DeletionRequestItem[] }>(
        '/auth/me/deletion-request'
      )
      if (res.success && Array.isArray(res.data)) {
        setRequests(res.data)
      }
    } catch {
      // Ignore if endpoint is temporarily unavailable
    }
  }

  useEffect(() => {
    loadDeletionRequests()
  }, [])

  const handleExportData = async () => {
    setExporting(true)
    setFeedback(null)
    try {
      const base = apiClient.getBaseURL().replace(/\/+$/, '')
      const response = await fetch(`${base}/auth/me/export`, {
        method: 'GET',
        credentials: 'include',
      })
      if (!response.ok) {
        throw new Error(`Export failed (${response.status})`)
      }
      const data = await response.json()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `lttms-personal-data-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)

      setFeedback({
        type: 'success',
        text: isAm
          ? 'የግል መረጃዎ በJSON ፋይል ወርዷል።'
          : 'Your personal data export (JSON) has been downloaded.',
      })
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to export personal data.',
      })
    } finally {
      setExporting(false)
    }
  }

  const handleRequestDeletion = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!confirmDeletion) {
      setFeedback({
        type: 'error',
        text: isAm
          ? 'እባክዎ መለያዎን ለመሰረዝ ጥያቄ ማቅረብዎን ያረጋግጡ።'
          : 'Please tick the confirmation box before submitting a deletion request.',
      })
      return
    }

    setSubmittingDeletion(true)
    setFeedback(null)
    try {
      const res = await apiClient.post<{ success: boolean; message?: string }>(
        '/auth/me/deletion-request',
        { reason: reason.trim() || undefined }
      )
      setFeedback({
        type: 'success',
        text:
          res.message ||
          (isAm
            ? 'የመለያ ስረዛ ጥያቄዎ ለዳታ ጥበቃ ኃላፊ ቀርቧል።'
            : 'Deletion request submitted for DPO review.'),
      })
      setReason('')
      setConfirmDeletion(false)
      loadDeletionRequests()
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err?.message || 'Unable to submit deletion request.',
      })
    } finally {
      setSubmittingDeletion(false)
    }
  }

  const hasPending = requests.some((r) => r.status === 'pending')

  return (
    <Card className="p-6 space-y-5 bg-white">
      <div>
        <h3 className="text-base font-bold text-text-primary">
          {isAm ? 'ግላዊነት እና የእርስዎ ውሂብ (አዋጅ 1321/2024)' : 'Privacy & Your Data (Proclamation 1321/2024)'}
        </h3>
        <p className="text-xs text-text-secondary mt-1">
          {isAm
            ? 'የግል መረጃዎን በማንኛውም ጊዜ በJSON ማውረድ ወይም የመለያ ስረዛ ጥያቄ ማቅረብ ይችላሉ።'
            : 'Download a copy of your personal data in JSON format or request account deletion through our Data Protection Officer.'}
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-border bg-surface-elevated">
        <div>
          <p className="text-sm font-semibold text-text-primary">
            {isAm ? 'የግል ውሂብዎን ያውርዱ' : 'Export Personal Data'}
          </p>
          <p className="text-xs text-text-secondary">
            {isAm
              ? 'መገለጫ፣ ፈቃዶች፣ ቦታ ማስያዣዎች እና ግምገማዎች (JSON)'
              : 'Includes your profile, recorded consents, bookings, and reviews (JSON).'}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleExportData}
          isLoading={exporting}
          className="min-h-[44px] shrink-0"
        >
          {isAm ? 'ውሂብ አውርድ (JSON)' : 'Download My Data (JSON)'}
        </Button>
      </div>

      <form onSubmit={handleRequestDeletion} className="p-4 rounded-xl border border-red-200 bg-red-50/40 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-red-900">
            {isAm ? 'የመለያ ስረዛ ጥያቄ' : 'Request Account Deletion'}
          </p>
          {hasPending && (
            <Badge variant="warning">{isAm ? 'በግምገማ ላይ' : 'Pending Review'}</Badge>
          )}
        </div>
        <p className="text-xs text-text-secondary">
          {isAm
            ? 'ከጸደቀ በኋላ የግል መረጃዎ እና የተሰቀሉ የKYC ሰነዶች ይሰረዛሉ ወይም ስም-አልባ ይደረጋሉ።'
            : 'Once approved by an administrator or DPO, your personal profile and uploaded KYC files are removed/anonymized.'}
        </p>

        {!hasPending && (
          <>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder={isAm ? 'ምክንያት (አማራጭ)...' : 'Optional reason for deletion request...'}
              className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
            />
            <label className="inline-flex items-start gap-2 text-xs text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={confirmDeletion}
                onChange={(e) => setConfirmDeletion(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-border"
              />
              <span>
                {isAm
                  ? 'የግል መረጃዬን ለመሰረዝ ጥያቄ ማቅረቤን አረጋግጣለሁ።'
                  : 'I understand this submits a formal account deletion request for DPO review.'}
              </span>
            </label>
            <div>
              <Button
                type="submit"
                variant="danger"
                size="sm"
                isLoading={submittingDeletion}
                className="min-h-[44px]"
              >
                {isAm ? 'የስረዛ ጥያቄ ላክ' : 'Submit Deletion Request'}
              </Button>
            </div>
          </>
        )}

        {requests.length > 0 && (
          <div className="pt-2 border-t border-red-200/70 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              {isAm ? 'የቀድሞ ጥያቄዎች' : 'Recent Requests'}
            </p>
            {requests.slice(0, 3).map((item) => (
              <div key={item.id} className="text-xs flex items-center justify-between gap-2">
                <span className="text-text-secondary">
                  {new Date(item.createdAt).toLocaleDateString()}
                  {item.reviewNotes ? ` — ${item.reviewNotes}` : ''}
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
            ))}
          </div>
        )}
      </form>
    </Card>
  )
}
