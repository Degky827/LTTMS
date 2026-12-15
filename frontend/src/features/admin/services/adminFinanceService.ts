import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import {
  AdminPayment,
  AdminCommissionRule,
  AdminCommissionTransaction,
  AdminSettlement,
  AdminApiResponse,
} from '../types'

export interface PaymentQueryParams {
  status?: string
  search?: string
  page?: number
  limit?: number
}

export interface SettlementQueryParams {
  status?: string
  page?: number
  limit?: number
}

function withMongoId<T extends Record<string, any>>(item: T): T {
  if (!item || typeof item !== 'object') return item
  const out: any = { ...item, _id: String(item._id || item.id || '') }
  if (out.booking && typeof out.booking === 'object') {
    out.booking = { ...out.booking, _id: String(out.booking._id || out.booking.id || '') }
  }
  if (out.user && typeof out.user === 'object') {
    out.user = { ...out.user, _id: String(out.user._id || out.user.id || '') }
  }
  if (out.vendor && typeof out.vendor === 'object') {
    out.vendor = { ...out.vendor, _id: String(out.vendor._id || out.vendor.id || '') }
  }
  return out
}

export const adminFinanceService = {
  getOverview: async () => {
    const res: any = await apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.FINANCE_OVERVIEW)
    const d = res?.data || {}
    const totalGross = Number(d.totalGross ?? d.grossVolume ?? 0)
    const totalCommission = Number(d.totalCommission ?? d.platformCommission ?? 0)
    const vendorEarnings = Number(d.vendorEarnings ?? 0)
    const totalSettled = Number(d.totalSettled ?? 0)
    const vendorBalances = Number(d.vendorBalances ?? Math.max(0, vendorEarnings - totalSettled))
    const pendingSettlementsAmount = Number(d.pendingSettlementsAmount ?? d.pendingSettlements ?? 0)
    return {
      ...res,
      data: {
        ...d,
        totalGross,
        totalCommission,
        vendorBalances,
        pendingSettlementsAmount,
      },
    }
  },

  getPayments: async (params?: PaymentQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminPayment[]>>(API_ENDPOINTS.ADMIN.PAYMENTS, { params })
    const list = Array.isArray(res?.data) ? res.data.map(withMongoId) : []
    return {
      ...res,
      data: list,
      total: res?.total ?? res?.meta?.total ?? list.length,
      pages: res?.pages ?? res?.meta?.totalPages ?? 1,
    } as AdminApiResponse<AdminPayment[]>
  },

  getCommissions: async (params?: {
    search?: string
    status?: string
    settlementStatus?: string
    vendorId?: string
    startDate?: string
    endDate?: string
    page?: number
    limit?: number
  }) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminCommissionTransaction[]>>(
      API_ENDPOINTS.ADMIN.COMMISSIONS,
      { params }
    )
    const list = Array.isArray(res?.data)
      ? res.data.map((raw: any) => {
          const item = withMongoId(raw)
          const rate = Number(item.commissionRate ?? 0)
          return {
            ...item,
            grossAmount: Number(item.grossAmount ?? item.totalBookingAmount ?? 0),
            commissionRate: rate > 0 && rate < 1 ? Math.round(rate * 10000) / 100 : rate,
            commissionAmount: Number(item.commissionAmount ?? 0),
            vendorEarning: Number(item.vendorEarning ?? 0),
            collectedAmount: Number(item.collectedAmount ?? 0),
            adjustedAmount: Number(item.adjustedAmount ?? 0),
          }
        })
      : []
    return {
      ...res,
      data: list,
      total: res?.total ?? res?.meta?.total ?? list.length,
      pages: res?.pages ?? res?.meta?.totalPages ?? 1,
    } as AdminApiResponse<AdminCommissionTransaction[]>
  },

  getCommissionSettings: async () => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.COMMISSION_SETTINGS)
  },

  updateCommissionSettings: async (data: {
    defaultRate: number
    onboardingZeroEnabled?: boolean
    onboardingZeroDays?: number
    settlementMode?: 'aggregator_split' | 'monthly_vendor_payment'
  }) => {
    return apiClient.put<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.COMMISSION_SETTINGS, data)
  },

  getRevenueSummary: async (period: 'daily' | 'monthly' | 'yearly' = 'monthly') => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.REVENUE_SUMMARY, {
      params: { period },
    })
  },

  getCommissionInvoices: async (params?: { status?: string; vendorId?: string; billingMonth?: string }) => {
    return apiClient.get<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.COMMISSION_INVOICES, { params })
  },

  generateMonthlyInvoices: async (billingMonth?: string) => {
    return apiClient.post<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.COMMISSION_INVOICES_GENERATE, {
      billingMonth,
    })
  },

  getCommissionSettlements: async (params?: { settlementMethod?: string; vendorId?: string; status?: string }) => {
    return apiClient.get<AdminApiResponse<any[]>>(API_ENDPOINTS.ADMIN.COMMISSION_SETTLEMENTS, { params })
  },

  recordCommissionSettlement: async (data: {
    vendorId?: string | null
    invoiceId?: string | null
    amount: number
    settlementMethod: 'aggregator_split' | 'monthly_vendor_payment'
    settlementReference?: string
    settlementDate?: string
    notes?: string
  }) => {
    return apiClient.post<AdminApiResponse<any>>(API_ENDPOINTS.ADMIN.COMMISSION_SETTLEMENTS, data)
  },

  downloadCommissionReport: async (params?: {
    startDate?: string
    endDate?: string
    vendorId?: string
    bookingId?: string
    settlementStatus?: string
  }) => {
    const base = apiClient.getBaseURL().replace(/\/+$/, '')
    const qs = new URLSearchParams()
    if (params?.startDate) qs.append('startDate', params.startDate)
    if (params?.endDate) qs.append('endDate', params.endDate)
    if (params?.vendorId) qs.append('vendorId', params.vendorId)
    if (params?.bookingId) qs.append('bookingId', params.bookingId)
    if (params?.settlementStatus) qs.append('settlementStatus', params.settlementStatus)
    const url = `${base}${API_ENDPOINTS.ADMIN.COMMISSION_REPORT_EXPORT}${qs.toString() ? `?${qs.toString()}` : ''}`
    const response = await fetch(url, { method: 'GET', credentials: 'include' })
    if (!response.ok) {
      throw new Error(`Export failed (${response.status})`)
    }
    const blob = await response.blob()
    const blobUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = `lttms-commission-report-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000)
    return { success: true }
  },

  getCommissionRules: async () => {
    const res: any = await apiClient.get<AdminApiResponse<AdminCommissionRule[]>>(
      API_ENDPOINTS.ADMIN.COMMISSION_RULES
    )
    const list = Array.isArray(res?.data) ? res.data.map(withMongoId) : []
    return { ...res, data: list } as AdminApiResponse<AdminCommissionRule[]>
  },

  createCommissionRule: async (data: Partial<AdminCommissionRule>) => {
    return apiClient.post<AdminApiResponse<AdminCommissionRule>>(API_ENDPOINTS.ADMIN.COMMISSION_RULES, data)
  },

  updateCommissionRule: async (ruleId: string, data: Partial<AdminCommissionRule>) => {
    return apiClient.put<AdminApiResponse<AdminCommissionRule>>(
      API_ENDPOINTS.ADMIN.COMMISSION_RULE_BY_ID(ruleId),
      data
    )
  },

  getSettlements: async (params?: SettlementQueryParams) => {
    const res: any = await apiClient.get<AdminApiResponse<AdminSettlement[]>>(API_ENDPOINTS.ADMIN.SETTLEMENTS, {
      params,
    })
    const list = Array.isArray(res?.data) ? res.data.map(withMongoId) : []
    return { ...res, data: list } as AdminApiResponse<AdminSettlement[]>
  },

  reviewSettlement: async (
    settlementId: string,
    data: { action: 'approve' | 'reject'; rejectionReason?: string }
  ) => {
    return apiClient.patch<AdminApiResponse<AdminSettlement>>(
      API_ENDPOINTS.ADMIN.SETTLEMENT_REVIEW(settlementId),
      data
    )
  },

  completeSettlement: async (settlementId: string, bankReference: string) => {
    return apiClient.patch<AdminApiResponse<AdminSettlement>>(
      API_ENDPOINTS.ADMIN.SETTLEMENT_COMPLETE(settlementId),
      { bankReference }
    )
  },
}
