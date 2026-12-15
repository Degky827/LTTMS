import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminService, AdminApiResponse } from '../types'

export interface ServiceQueryParams {
  status?: string
  category?: string
  destination?: string
  search?: string
  page?: number
  limit?: number
}

function normalizeService(s: any): AdminService {
  if (!s || typeof s !== 'object') return s
  const status = s.status || 'draft'
  return {
    ...s,
    _id: String(s._id || s.id || ''),
    status,
    isActive: status === 'published' || status === 'approved' || Boolean(s.isActive),
    featured: Boolean(s.isFeatured ?? s.featured),
    price: Number(s.price ?? s.basePrice ?? 0),
    category:
      typeof s.category === 'string'
        ? { _id: s.categoryRefId || '', name: s.category }
        : s.categoryRef || s.category,
  }
}

export const adminServiceModeration = {
  getServices: async (params?: ServiceQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminService[]>>(API_ENDPOINTS.SERVICES.LIST, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeService) : [],
    } as AdminApiResponse<AdminService[]>
  },

  approveService: async (id: string) => {
    return apiClient.patch<AdminApiResponse<AdminService>>(API_ENDPOINTS.SERVICES.APPROVE(id))
  },

  rejectService: async (id: string, reason: string) => {
    return apiClient.patch<AdminApiResponse<AdminService>>(API_ENDPOINTS.SERVICES.REJECT(id), { reason })
  },

  featureService: async (id: string) => {
    return apiClient.patch<AdminApiResponse<AdminService>>(API_ENDPOINTS.SERVICES.FEATURE(id))
  },

  publishService: async (id: string) => {
    return apiClient.patch<AdminApiResponse<AdminService>>(API_ENDPOINTS.SERVICES.PUBLISH(id))
  },

  archiveService: async (id: string) => {
    return apiClient.patch<AdminApiResponse<AdminService>>(API_ENDPOINTS.SERVICES.ARCHIVE(id))
  },

  deleteService: async (id: string) => {
    return apiClient.delete<AdminApiResponse<any>>(API_ENDPOINTS.SERVICES.GET_BY_ID(id))
  },
}
