import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminEcoBadgeApplication, AdminApiResponse } from '../types'

function withId<T extends Record<string, any>>(item: T): T {
  if (!item || typeof item !== 'object') return item
  return {
    ...item,
    _id: String(item._id || item.id || ''),
    vendor: item.vendor ? { ...item.vendor, _id: String(item.vendor._id || item.vendor.id || '') } : item.vendor,
    badge: item.badge ? { ...item.badge, _id: String(item.badge._id || item.badge.id || '') } : item.badge,
  }
}

export const adminEcoBadgeService = {
  getBadges: async () => {
    const res: any = await apiClient.get<AdminApiResponse<any[]>>(API_ENDPOINTS.ECO_BADGES.LIST)
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(withId) : [],
    }
  },

  createBadge: async (data: any) => {
    return apiClient.post<AdminApiResponse<any>>(API_ENDPOINTS.ECO_BADGES.LIST, data)
  },

  getApplications: async () => {
    const res: any = await apiClient.get<AdminApiResponse<AdminEcoBadgeApplication[]>>(
      API_ENDPOINTS.ADMIN.ECO_BADGE_APPLICATIONS
    )
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(withId) : [],
    } as AdminApiResponse<AdminEcoBadgeApplication[]>
  },

  approveApplication: async (id: string) => {
    return apiClient.patch<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.ECO_BADGE_APPROVE(id))
  },

  rejectApplication: async (id: string, rejectionReason: string) => {
    return apiClient.patch<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.ECO_BADGE_REJECT(id), {
      rejectionReason,
    })
  },

  getComplianceSummary: async () => {
    const res: any = await apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.ECO_COMPLIANCE)
    const raw = res?.data
    if (Array.isArray(raw)) {
      const certifiedVendors = raw.filter((v: any) => Boolean(v.ecoCertification)).length
      return {
        ...res,
        data: {
          certifiedVendors,
          totalVendors: raw.length,
          vendors: raw,
        },
      }
    }
    return res
  },
}
