import React, { useState } from 'react'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Avatar } from '@/components/ui/Avatar'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'

export default function AdminProfilePage() {
  const { user, updateUser } = useAuth()
  const { toast } = useToast()

  const [name, setName] = useState(user?.name || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [bio, setBio] = useState(user?.bio || '')
  const [savingProfile, setSavingProfile] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.error('Name is required')
      return
    }
    try {
      setSavingProfile(true)
      const res: any = await apiClient.put(API_ENDPOINTS.AUTH.UPDATE_PROFILE, {
        name: name.trim(),
        phone: phone.trim() || null,
        bio: bio.trim() || null,
      })
      if (res?.data) {
        updateUser(res.data)
      } else {
        updateUser({ name: name.trim(), phone: phone.trim(), bio: bio.trim() })
      }
      toast.success('Administrator profile updated')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update profile')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match')
      return
    }
    try {
      setChangingPassword(true)
      await apiClient.put(API_ENDPOINTS.AUTH.CHANGE_PASSWORD, {
        currentPassword,
        newPassword,
      })
      toast.success('Password updated successfully')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to change password')
    } finally {
      setChangingPassword(false)
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="My Profile"
        subtitle="Manage your administrator account details and security credentials"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-5">
            <div className="flex items-center gap-4 pb-4 border-b border-border">
              <Avatar name={user?.name || 'Admin'} src={user?.avatar} size="lg" />
              <div>
                <h3 className="text-base font-bold text-lake-deep">{user?.name || 'Administrator'}</h3>
                <p className="text-xs text-text-secondary">{user?.email}</p>
                <div className="mt-1">
                  <Badge variant="primary">Administrator</Badge>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Full Name</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Phone Number</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+2519..."
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Bio / Notes</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  rows={3}
                  className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                />
              </div>
              <Button type="submit" variant="primary" disabled={savingProfile}>
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </Button>
            </form>
          </Card>

          <Card className="p-6 space-y-4 h-fit">
            <div>
              <h3 className="text-sm font-bold text-lake-deep">Change Password</h3>
              <p className="text-xs text-text-secondary">
                Update your administrator password regularly to keep the platform secure.
              </p>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Current Password</label>
                <Input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">New Password</label>
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Confirm New Password</label>
                <Input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                />
              </div>
              <Button type="submit" variant="outline" disabled={changingPassword}>
                {changingPassword ? 'Updating...' : 'Update Password'}
              </Button>
            </form>
          </Card>
        </div>
      </AdminLayout>
    </ProtectedRoute>
  )
}
