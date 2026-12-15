import React, { useState, useEffect } from 'react'
import { AdminLayout } from '@/components/layouts/AdminLayout'
import { ProtectedRoute } from '@/lib/auth/ProtectedRoute'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { useToast } from '@/contexts/ToastContext'

interface DestinationItem {
  id: string
  _id?: string
  name: string
  slug?: string
  description: string
  destinationType?: string
  region?: string
  status?: 'draft' | 'published' | 'archived'
  isFeatured?: boolean
  createdAt?: string
}

const DESTINATION_TYPES = [
  'lake',
  'monastery',
  'waterfall',
  'peninsula',
  'cultural_site',
  'island',
  'city',
  'other',
]

export default function AdminDestinationsPage() {
  const { toast } = useToast()
  const [destinations, setDestinations] = useState<DestinationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<DestinationItem | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [destinationType, setDestinationType] = useState('monastery')
  const [region, setRegion] = useState('Amhara')
  const [saving, setSaving] = useState(false)

  const loadDestinations = async () => {
    try {
      setLoading(true)
      const params: Record<string, any> = { limit: 50 }
      if (search.trim()) params.search = search.trim()
      if (statusFilter) params.status = statusFilter
      const res: any = await apiClient.get(API_ENDPOINTS.DESTINATIONS.LIST, { params })
      const list = res?.data || res?.destinations || []
      setDestinations(Array.isArray(list) ? list : [])
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load destinations')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadDestinations()
  }, [statusFilter])

  const openCreateModal = () => {
    setEditing(null)
    setName('')
    setDescription('')
    setDestinationType('monastery')
    setRegion('Amhara')
    setModalOpen(true)
  }

  const openEditModal = (item: DestinationItem) => {
    setEditing(item)
    setName(item.name || '')
    setDescription(item.description || '')
    setDestinationType(item.destinationType || 'monastery')
    setRegion(item.region || 'Amhara')
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !description.trim()) {
      toast.error('Name and description are required')
      return
    }
    try {
      setSaving(true)
      const payload = {
        name: name.trim(),
        description: description.trim(),
        destinationType,
        region: region.trim() || 'Amhara',
      }
      if (editing) {
        const id = editing.id || editing._id || ''
        await apiClient.patch(API_ENDPOINTS.DESTINATIONS.UPDATE(id), payload)
        toast.success('Destination updated')
      } else {
        await apiClient.post(API_ENDPOINTS.DESTINATIONS.CREATE, payload)
        toast.success('Destination created')
      }
      setModalOpen(false)
      loadDestinations()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save destination')
    } finally {
      setSaving(false)
    }
  }

  const handleTogglePublish = async (item: DestinationItem) => {
    const id = item.id || item._id || ''
    try {
      await apiClient.patch(`/destinations/${id}/publish`, {})
      toast.success('Destination publish status updated')
      loadDestinations()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update publish status')
    }
  }

  const handleToggleFeature = async (item: DestinationItem) => {
    const id = item.id || item._id || ''
    try {
      await apiClient.patch(`/destinations/${id}/feature`, {})
      toast.success('Destination featured status updated')
      loadDestinations()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update featured status')
    }
  }

  const handleDelete = async (item: DestinationItem) => {
    const id = item.id || item._id || ''
    if (!window.confirm(`Delete destination "${item.name}"?`)) return
    try {
      await apiClient.delete(API_ENDPOINTS.DESTINATIONS.DELETE(id))
      toast.success('Destination deleted')
      loadDestinations()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete destination')
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Destinations Management"
        subtitle="Manage Lake Tana islands, monasteries, waterfalls, and cultural landmarks"
      >
        <div className="space-y-5">
          <Card className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-1 w-full sm:w-auto gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search destinations..."
              />
              <Button size="sm" variant="outline" onClick={loadDestinations}>
                Search
              </Button>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs rounded-lg border border-border p-2 bg-white text-text-primary"
              >
                <option value="">All Statuses</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
              <Button size="sm" variant="primary" onClick={openCreateModal}>
                + Add Destination
              </Button>
            </div>
          </Card>

          <Card className="p-0 overflow-hidden">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold text-lake-deep">
                Destinations ({destinations.length})
              </h3>
            </div>
            {loading ? (
              <div className="py-14 text-center text-xs text-text-muted">Loading destinations...</div>
            ) : destinations.length === 0 ? (
              <div className="py-14 text-center text-xs text-text-secondary">
                No destinations found. Click &ldquo;Add Destination&rdquo; to create one.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] tracking-wider border-b border-border">
                    <tr>
                      <th className="py-3 px-4">Destination</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Region</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Featured</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {destinations.map((item) => {
                      const id = item.id || item._id || item.name
                      return (
                        <tr key={id} className="hover:bg-[#F8FAF9]/60">
                          <td className="py-3 px-4">
                            <p className="font-bold text-lake-deep">{item.name}</p>
                            <p className="text-[11px] text-text-secondary line-clamp-1 max-w-md">
                              {item.description}
                            </p>
                          </td>
                          <td className="py-3 px-4 capitalize">
                            {(item.destinationType || 'other').replace(/_/g, ' ')}
                          </td>
                          <td className="py-3 px-4">{item.region || 'Amhara'}</td>
                          <td className="py-3 px-4">
                            <Badge variant={item.status === 'published' ? 'success' : 'secondary'}>
                              {item.status || 'draft'}
                            </Badge>
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant={item.isFeatured ? 'warning' : 'secondary'}>
                              {item.isFeatured ? 'Featured' : 'Standard'}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <Button size="sm" variant="outline" onClick={() => openEditModal(item)}>
                              Edit
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => handleTogglePublish(item)}>
                              {item.status === 'published' ? 'Unpublish' : 'Publish'}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => handleToggleFeature(item)}>
                              {item.isFeatured ? 'Unfeature' : 'Feature'}
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => handleDelete(item)}>
                              Delete
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <Modal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editing ? 'Edit Destination' : 'Add New Destination'}
          description="Configure destination metadata displayed across the Lake Tana marketplace."
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Destination Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Zege Peninsula Monasteries"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Type</label>
                <select
                  value={destinationType}
                  onChange={(e) => setDestinationType(e.target.value)}
                  className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                >
                  {DESTINATION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Region</label>
                <Input
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="Amhara"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                placeholder="Describe the historical, cultural, or ecological significance..."
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Destination'}
              </Button>
            </div>
          </form>
        </Modal>
      </AdminLayout>
    </ProtectedRoute>
  )
}
