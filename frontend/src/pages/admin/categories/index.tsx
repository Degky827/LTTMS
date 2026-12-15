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

interface CategoryItem {
  id: string
  _id?: string
  name: string
  slug?: string
  description?: string
  icon?: string
  isActive?: boolean
}

export default function AdminCategoriesPage() {
  const { toast } = useToast()
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<CategoryItem | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState('')
  const [saving, setSaving] = useState(false)

  const loadCategories = async () => {
    try {
      setLoading(true)
      const res: any = await apiClient.get(API_ENDPOINTS.CATEGORIES.LIST)
      const list = res?.data || res?.categories || []
      setCategories(Array.isArray(list) ? list : [])
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load categories')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCategories()
  }, [])

  const openCreateModal = () => {
    setEditing(null)
    setName('')
    setDescription('')
    setIcon('')
    setModalOpen(true)
  }

  const openEditModal = (item: CategoryItem) => {
    setEditing(item)
    setName(item.name || '')
    setDescription(item.description || '')
    setIcon(item.icon || '')
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.error('Category name is required')
      return
    }
    try {
      setSaving(true)
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        icon: icon.trim() || undefined,
      }
      if (editing) {
        const id = editing.id || editing._id || ''
        await apiClient.patch(`/categories/${id}`, payload)
        toast.success('Category updated')
      } else {
        await apiClient.post('/categories', payload)
        toast.success('Category created')
      }
      setModalOpen(false)
      loadCategories()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save category')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleStatus = async (item: CategoryItem) => {
    const id = item.id || item._id || ''
    try {
      await apiClient.patch(`/categories/${id}/toggle`, {})
      toast.success('Category status updated')
      loadCategories()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to toggle category status')
    }
  }

  const handleDelete = async (item: CategoryItem) => {
    const id = item.id || item._id || ''
    if (!window.confirm(`Delete category "${item.name}"?`)) return
    try {
      await apiClient.delete(`/categories/${id}`)
      toast.success('Category deleted')
      loadCategories()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete category')
    }
  }

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AdminLayout
        title="Categories Management"
        subtitle="Organize tourism service categories across Lake Tana marketplace"
      >
        <div className="space-y-5">
          <Card className="p-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-lake-deep">Marketplace Service Categories</h3>
              <p className="text-xs text-text-secondary">
                Create, edit, activate, or deactivate tourism categories.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={loadCategories}>
                Refresh
              </Button>
              <Button size="sm" variant="primary" onClick={openCreateModal}>
                + Add Category
              </Button>
            </div>
          </Card>

          <Card className="p-0 overflow-hidden">
            {loading ? (
              <div className="py-14 text-center text-xs text-text-muted">Loading categories...</div>
            ) : categories.length === 0 ? (
              <div className="py-14 text-center text-xs text-text-secondary">
                No categories found. Click &ldquo;Add Category&rdquo; to create one.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAF9] text-text-secondary uppercase text-[10px] tracking-wider border-b border-border">
                    <tr>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Slug</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {categories.map((cat) => {
                      const id = cat.id || cat._id || cat.name
                      return (
                        <tr key={id} className="hover:bg-[#F8FAF9]/60">
                          <td className="py-3 px-4">
                            <p className="font-bold text-lake-deep">{cat.name}</p>
                            {cat.description && (
                              <p className="text-[11px] text-text-secondary line-clamp-1 max-w-md">
                                {cat.description}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-text-secondary">
                            {cat.slug || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant={cat.isActive !== false ? 'success' : 'secondary'}>
                              {cat.isActive !== false ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <Button size="sm" variant="outline" onClick={() => openEditModal(cat)}>
                              Edit
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => handleToggleStatus(cat)}>
                              {cat.isActive !== false ? 'Deactivate' : 'Activate'}
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => handleDelete(cat)}>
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
          title={editing ? 'Edit Category' : 'Add New Category'}
          description="Define a category for Lake Tana tourism services."
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Category Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Boat Tours"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Icon (optional)</label>
              <Input
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="e.g. boat"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="w-full text-xs rounded-lg border border-border p-2.5 bg-white text-text-primary"
                placeholder="Brief category description..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Category'}
              </Button>
            </div>
          </form>
        </Modal>
      </AdminLayout>
    </ProtectedRoute>
  )
}
