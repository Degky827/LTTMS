import React, { useState, useEffect } from 'react'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { useToast } from '@/contexts/ToastContext'

interface NotificationItem {
  id: string
  _id?: string
  title: string
  message: string
  type?: string
  isRead: boolean
  createdAt: string
}

export default function AdminNotificationsPage() {
  const { toast } = useToast()
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(true)

  // Broadcast announcement state
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [targetRole, setTargetRole] = useState<'all' | 'tourist' | 'vendor'>('all')
  const [sending, setSending] = useState(false)

  const loadNotifications = async () => {
    try {
      setLoading(true)
      const res: any = await apiClient.get(API_ENDPOINTS.NOTIFICATIONS.LIST, {
        params: { limit: 50 },
      })
      const list = res?.data || []
      setNotifications(Array.isArray(list) ? list : [])
    } catch (err: any) {
      toast.error('Failed to load notifications')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadNotifications()
  }, [])

  const handleMarkRead = async (id: string) => {
    try {
      await apiClient.patch(API_ENDPOINTS.NOTIFICATIONS.MARK_READ(id), {})
      setNotifications((prev) =>
        prev.map((n) => ((n.id || n._id) === id ? { ...n, isRead: true } : n))
      )
    } catch {
      toast.error('Failed to mark notification as read')
    }
  }

  const handleMarkAllRead = async () => {
    try {
      await apiClient.patch(API_ENDPOINTS.NOTIFICATIONS.MARK_ALL_READ, {})
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
      toast.success('All notifications marked as read')
    } catch {
      toast.error('Failed to mark all as read')
    }
  }

  const handleDeleteNotification = async (id: string) => {
    try {
      await apiClient.delete(`/notifications/${id}`)
      setNotifications((prev) => prev.filter((n) => (n.id || n._id) !== id))
      toast.success('Notification deleted')
    } catch {
      toast.error('Failed to delete notification')
    }
  }

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !message.trim()) {
      toast.error('Title and message are required')
      return
    }
    try {
      setSending(true)
      await apiClient.post(API_ENDPOINTS.ADMIN.ANNOUNCEMENTS, {
        title: title.trim(),
        message: message.trim(),
        targetRole,
      })
      toast.success('Platform announcement dispatched')
      setTitle('')
      setMessage('')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to send announcement')
    } finally {
      setSending(false)
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Notifications & Announcements"
        subtitle="Review system alerts and broadcast announcements to Lake Tana users"
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Inbox */}
          <Card className="p-0 overflow-hidden lg:col-span-2">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold text-lake-deep">
                Admin Notification Inbox ({notifications.length})
              </h3>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={handleMarkAllRead}>
                  Mark All Read
                </Button>
                <Button size="sm" variant="outline" onClick={loadNotifications}>
                  Refresh
                </Button>
              </div>
            </div>
            {loading ? (
              <div className="py-12 text-center text-xs text-text-muted">Loading notifications...</div>
            ) : notifications.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-secondary">
                Your notification inbox is empty.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {notifications.map((n) => {
                  const id = n.id || n._id || ''
                  return (
                    <div
                      key={id}
                      className={`p-4 flex items-start justify-between gap-4 ${
                        n.isRead ? 'bg-white' : 'bg-lake-teal/5'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs font-bold text-lake-deep">{n.title}</p>
                          {n.type === 'public_inquiry' && <Badge variant="warning">Public Inquiry</Badge>}
                          {n.type === 'portal_message' && <Badge variant="secondary">Portal Message</Badge>}
                          {!n.isRead && <Badge variant="primary">New</Badge>}
                        </div>
                        <p className="text-xs text-text-secondary">{n.message}</p>
                        <p className="text-[11px] text-text-muted">
                          {n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!n.isRead && (
                          <Button size="sm" variant="outline" onClick={() => handleMarkRead(id)}>
                            Mark Read
                          </Button>
                        )}
                        <Button size="sm" variant="danger" onClick={() => handleDeleteNotification(id)}>
                          Delete
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          {/* Broadcast Announcement */}
          <Card className="p-5 h-fit">
            <h3 className="text-sm font-bold text-lake-deep mb-1">Broadcast Announcement</h3>
            <p className="text-xs text-text-secondary mb-4">
              Send an official notification to tourists, vendors, or everyone.
            </p>
            <form onSubmit={handleSendAnnouncement} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Audience</label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value as any)}
                  className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                >
                  <option value="all">All Users</option>
                  <option value="tourist">Tourists Only</option>
                  <option value="vendor">Vendors Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Title</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Announcement title"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Message</label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={4}
                  className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                  placeholder="Write your announcement..."
                  required
                />
              </div>
              <Button type="submit" variant="primary" className="w-full" disabled={sending}>
                {sending ? 'Sending...' : 'Send Announcement'}
              </Button>
            </form>
          </Card>
        </div>
      </AdminLayout>
    </ProtectedRoute>
  )
}
