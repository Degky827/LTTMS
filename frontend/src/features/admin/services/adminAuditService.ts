import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AuditLogEntry, AdminApiResponse } from '../types'

function normalizeAudit(item: any): AuditLogEntry {
  if (!item || typeof item !== 'object') return item
  return {
    ...item,
    _id: String(item._id || item.id || ''),
    targetEntity: item.targetEntity || item.targetType || undefined,
    actor: item.actor
      ? { ...item.actor, _id: String(item.actor._id || item.actor.id || '') }
      : item.actor,
    timestamp: String(item.timestamp || item.createdAt || new Date().toISOString()),
  }
}

export const adminAuditService = {
  getAuditLogs: async (params?: { page?: number; limit?: number }) => {
    const res: any = await apiClient.get<AdminApiResponse<AuditLogEntry[]>>(API_ENDPOINTS.ADMIN.AUDIT_LOGS, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeAudit) : [],
    } as AdminApiResponse<AuditLogEntry[]>
  },

  sendAnnouncement: async (data: { title: string; message: string; target?: string }) => {
    return apiClient.post<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.ANNOUNCEMENTS, data)
  },
}
