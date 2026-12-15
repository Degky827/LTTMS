import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { AdminUser, AdminUserStatusPayload, AdminAssignRolePayload, AdminApiResponse } from '../types'

export interface UserQueryParams {
  role?: string
  status?: string
  search?: string
  page?: number
  limit?: number
  sort?: string
}

function normalizeUser(u: any): AdminUser {
  if (!u || typeof u !== 'object') return u
  return {
    ...u,
    _id: String(u._id || u.id || ''),
  }
}

export const adminUserService = {
  getUsers: async (params?: UserQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminUser[]>>(API_ENDPOINTS.ADMIN.USERS, { params })
    return {
      ...res,
      data: Array.isArray(res?.data) ? res.data.map(normalizeUser) : [],
    } as AdminApiResponse<AdminUser[]>
  },

  getUserDetail: async (id: string) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminUser>>(API_ENDPOINTS.ADMIN.USER_BY_ID(id))
    return {
      ...res,
      data: res?.data ? normalizeUser(res.data) : res?.data,
    } as AdminApiResponse<AdminUser>
  },

  updateUserStatus: async (id: string, data: AdminUserStatusPayload) => {
    return apiClient.put<AdminApiResponse<AdminUser>>(API_ENDPOINTS.ADMIN.UPDATE_USER_STATUS(id), data)
  },

  assignRole: async (id: string, data: AdminAssignRolePayload) => {
    return apiClient.put<AdminApiResponse<AdminUser>>(API_ENDPOINTS.ADMIN.UPDATE_USER_ROLE(id), data)
  },
}
