import React, { useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { TouristLayout } from '@/components/layouts/TouristLayout'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card, CardContent } from '@/components/ui/Card'
import { notificationService } from '@/features/notifications/services/notificationService'
import { Notification } from '@/features/notifications/types'
import { useToast } from '@/components/feedback/ToastProvider'
import { apiClient } from '@/lib/api/client'

export default function TouristNotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [markingAll, setMarkingAll] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackSubject, setFeedbackSubject] = useState('')
  const [feedbackMessage, setFeedbackMessage] = useState('')
  const [sendingFeedback, setSendingFeedback] = useState(false)
  const { addToast } = useToast()

  const loadNotifications = async () => {
    try {
      setLoading(true)
      const res = await notificationService.getAll({ limit: 30 })
      if (res.data) {
        setNotifications(res.data)
      }
    } catch (err) {
      console.error('Failed to load notifications:', err)
      setNotifications([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadNotifications()
  }, [])

  const handleMarkAsRead = async (id: string) => {
    try {
      await notificationService.markRead(id)
      setNotifications((prev) =>
        prev.map((n) => ((n._id || (n as any).id) === id ? { ...n, isRead: true } : n))
      )
    } catch (err) {
      console.error('Failed to mark notification read:', err)
    }
  }

  const handleMarkAllRead = async () => {
    try {
      setMarkingAll(true)
      await notificationService.markAllRead()
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
      addToast({
        type: 'success',
        title: 'Inbox Updated',
        message: 'All notifications marked as read.',
      })
    } catch (err) {
      console.error('Failed to mark all as read:', err)
    } finally {
      setMarkingAll(false)
    }
  }

  const handleSendFeedback = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!feedbackMessage.trim()) return
    try {
      setSendingFeedback(true)
      await apiClient.post('/support/feedback', {
        subject: feedbackSubject.trim() || 'Tourist Feedback',
        message: feedbackMessage.trim(),
        category: 'feedback',
      })
      addToast({
        type: 'success',
        title: 'Feedback Sent',
        message: 'Your feedback has been delivered to the Lake Tana Administration team.',
      })
      setFeedbackSubject('')
      setFeedbackMessage('')
      setFeedbackOpen(false)
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Failed to Send Feedback',
        message: err?.response?.data?.message || err?.message || 'Please try again.',
      })
    } finally {
      setSendingFeedback(false)
    }
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length

  return (
    <ProtectedRoute allowedRoles={['tourist', 'admin']}>
      <Head>
        <title>Notifications Inbox | LTTMS</title>
      </Head>
      <TouristLayout title="Notifications">
        <PageHeader
          title="Notification Center"
          subtitle="Real-time alerts regarding your boat reservations, weather notices, and payment receipts."
          breadcrumbs={[
            { label: 'Tourist Dashboard', href: '/tourist' },
            { label: 'Notifications' },
          ]}
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setFeedbackOpen((v) => !v)}
              >
                {feedbackOpen ? 'Close Feedback' : 'Send Feedback to Admin'}
              </Button>
              {unreadCount > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={markingAll}
                  onClick={handleMarkAllRead}
                >
                  {markingAll ? 'Updating...' : `Mark All as Read (${unreadCount})`}
                </Button>
              )}
            </div>
          }
        />

        {feedbackOpen && (
          <Card bordered className="bg-white mb-6">
            <CardContent className="p-5">
              <h3 className="text-sm font-bold text-text-primary mb-1">
                Send Feedback or Suggestion to Admin
              </h3>
              <p className="text-xs text-text-secondary mb-3">
                Share ideas, report issues, or send suggestions directly to the platform administration team.
              </p>
              <form onSubmit={handleSendFeedback} className="space-y-3">
                <input
                  type="text"
                  value={feedbackSubject}
                  onChange={(e) => setFeedbackSubject(e.target.value)}
                  placeholder="Subject (e.g. Boat tour experience suggestion)"
                  className="w-full px-3 py-2 rounded-xl border border-surface-border text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
                <textarea
                  rows={3}
                  required
                  value={feedbackMessage}
                  onChange={(e) => setFeedbackMessage(e.target.value)}
                  placeholder="Write your feedback or idea for the admin..."
                  className="w-full px-3 py-2 rounded-xl border border-surface-border text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setFeedbackOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={sendingFeedback}>
                    {sendingFeedback ? 'Sending...' : 'Submit Feedback'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {loading ? (
          <div className="space-y-4 animate-pulse">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-20 bg-white rounded-2xl border border-surface-border"></div>
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center border border-surface-border space-y-4">
            <div className="w-16 h-16 bg-surface-muted rounded-full flex items-center justify-center text-3xl mx-auto">
              🔔
            </div>
            <h3 className="text-lg font-bold text-text-primary font-heading">
              Your Inbox is Empty
            </h3>
            <p className="text-text-secondary max-w-md mx-auto text-sm">
              You are all caught up! Booking updates and payment receipts will appear here automatically.
            </p>
            <Link href="/services">
              <Button variant="primary">Explore Tours & Activities</Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {notifications.map((n) => {
              const notifId = n._id || (n as any).id
              return (
              <Card
                key={notifId}
                bordered
                className={`transition-colors ${
                  !n.isRead ? 'bg-primary-50/40 border-primary-200' : 'bg-white'
                }`}
              >
                <CardContent className="p-4 sm:p-5 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {!n.isRead && (
                        <span className="w-2 h-2 rounded-full bg-primary-600 shrink-0"></span>
                      )}
                      <h4 className="text-sm font-bold text-text-primary">{n.title}</h4>
                      <Badge variant={!n.isRead ? 'primary' : 'default'} size="sm" className="capitalize text-[10px]">
                        {n.type || 'Notice'}
                      </Badge>
                    </div>

                    <p className="text-xs text-text-secondary leading-relaxed pl-4">
                      {n.message}
                    </p>

                    <span className="text-[11px] text-text-muted pl-4 block">
                      {new Date(n.createdAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {!n.isRead && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleMarkAsRead(notifId)}
                      className="text-xs shrink-0 text-primary-700 hover:bg-primary-100"
                    >
                      Mark Read
                    </Button>
                  )}
                </CardContent>
              </Card>
              )
            })}
          </div>
        )}
      </TouristLayout>
    </ProtectedRoute>
  )
}
