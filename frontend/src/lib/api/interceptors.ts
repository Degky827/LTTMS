import { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios'
import { ApiError } from './api-error'

let isRefreshing = false
let failedQueue: Array<{
  resolve: (value?: any) => void
  reject: (reason?: any) => void
}> = []

const processQueue = (error: any = null, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error)
    } else {
      prom.resolve(token)
    }
  })
  failedQueue = []
}

export function setupInterceptors(instance: AxiosInstance, _baseURL?: string): void {
  // Request Interceptor (httpOnly cookies are sent automatically via withCredentials: true)
  instance.interceptors.request.use(
    (config: InternalAxiosRequestConfig) => {
      if (typeof window !== 'undefined') {
        const lang = localStorage.getItem('lttms_lang') || 'en'
        config.headers['Accept-Language'] = lang

        if (!config.headers['x-correlation-id']) {
          config.headers['x-correlation-id'] = `lttms-fe-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
        }
      }

      return config
    },
    (error) => Promise.reject(error)
  )

  // Response Interceptor
  instance.interceptors.response.use(
    (response) => response,
    async (error: AxiosError<any>) => {
      const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean }

      // Handle Network / Connection Errors
      if (!error.response) {
        return Promise.reject(
          new ApiError({
            message: 'Unable to reach LTTMS servers. Please check your internet connection.',
            status: 0,
            isNetworkError: true,
          })
        )
      }

      const status = error.response.status
      const responseData = error.response.data

      // Handle 401 Unauthorized with token refresh rotation
      const isAuthEndpoint =
        originalRequest.url?.includes('/auth/login') ||
        originalRequest.url?.includes('/auth/refresh') ||
        originalRequest.url?.includes('/auth/register')

      if (status === 401 && !originalRequest._retry && !isAuthEndpoint) {
        if (isRefreshing) {
          return new Promise((resolve, reject) => {
            failedQueue.push({ resolve, reject })
          })
            .then(() => instance(originalRequest))
            .catch((err) => Promise.reject(err))
        }

        originalRequest._retry = true
        isRefreshing = true

        try {
          await instance.post(
            '/auth/refresh',
            {},
            { withCredentials: true, headers: { 'x-cookie-auth': 'true' } }
          )

          processQueue(null, 'cookie')
          isRefreshing = false

          return instance(originalRequest)
        } catch (refreshErr) {
          processQueue(refreshErr, null)
          isRefreshing = false

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('lttms:auth:session_expired'))
          }

          return Promise.reject(
            new ApiError({
              message: 'Session expired. Please sign in again.',
              status: 401,
              code: 'SESSION_EXPIRED',
              data: responseData,
              response: error.response,
            })
          )
        }
      }

      // Format normalized ApiError
      const message =
        responseData?.message ||
        responseData?.error?.message ||
        (typeof responseData?.error === 'string' ? responseData.error : undefined) ||
        error.message ||
        'An API error occurred'

      const validationErrors = responseData?.errors || responseData?.details

      return Promise.reject(
        new ApiError({
          message,
          status,
          code: responseData?.code,
          errors: Array.isArray(validationErrors) ? validationErrors : undefined,
          data: responseData,
          response: error.response,
        })
      )
    }
  )
}
