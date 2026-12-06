import React, { useId, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  helperText?: string
  startIcon?: React.ReactNode
  endIcon?: React.ReactNode
  containerClassName?: string
  showPasswordToggle?: boolean
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helperText,
      startIcon,
      endIcon,
      id,
      name,
      type = 'text',
      className,
      containerClassName,
      disabled,
      required,
      showPasswordToggle,
      ...props
    },
    ref
  ) => {
    const generatedId = useId()
    const { t } = useLanguage()
    const [showPassword, setShowPassword] = useState(false)

    const inputId = id || name || generatedId
    const isPasswordToggleEnabled =
      showPasswordToggle ?? (type === 'password' && !endIcon)
    const resolvedType =
      type === 'password' && isPasswordToggleEnabled && showPassword ? 'text' : type

    const describedBy = error
      ? `${inputId}-error`
      : helperText
        ? `${inputId}-desc`
        : undefined

    return (
      <div className={cn('w-full flex flex-col gap-1.5', containerClassName)}>
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-semibold uppercase tracking-wider text-text-primary"
          >
            {label} {required && <span className="text-danger">*</span>}
          </label>
        )}
        <div className="relative flex items-center">
          {startIcon && (
            <div className="absolute left-3.5 flex items-center pointer-events-none text-text-secondary">
              {startIcon}
            </div>
          )}
          <input
            ref={ref}
            id={inputId}
            name={name}
            type={resolvedType}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={cn(
              'w-full min-h-[44px] h-11 px-3.5 text-sm rounded-lg border bg-surface text-text-primary placeholder:text-text-muted transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed',
              startIcon && 'pl-10',
              (endIcon || isPasswordToggleEnabled) && 'pr-11',
              error
                ? 'border-danger focus-visible:border-danger focus-visible:ring-danger/40'
                : 'border-surface-border focus-visible:border-lake focus-visible:ring-lake/30 hover:border-lake/50',
              className
            )}
            {...props}
          />
          {isPasswordToggleEnabled ? (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={disabled}
              aria-label={
                showPassword
                  ? t('common.hidePassword', 'Hide password')
                  : t('common.showPassword', 'Show password')
              }
              aria-pressed={showPassword}
              className="absolute right-0.5 flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake disabled:opacity-50"
            >
              {showPassword ? (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                </svg>
              )}
            </button>
          ) : (
            endIcon && (
              <div className="absolute right-3.5 flex items-center text-text-secondary">
                {endIcon}
              </div>
            )
          )}
        </div>
        {error ? (
          <p id={`${inputId}-error`} className="text-xs text-danger font-medium mt-0.5">
            {error}
          </p>
        ) : helperText ? (
          <p id={`${inputId}-desc`} className="text-xs text-text-secondary mt-0.5">
            {helperText}
          </p>
        ) : null}
      </div>
    )
  }
)

Input.displayName = 'Input'
