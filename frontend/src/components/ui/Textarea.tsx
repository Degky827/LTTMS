import React, { useId } from 'react'
import { cn } from '@/lib/utils/cn'

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  error?: string
  helperText?: string
  containerClassName?: string
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      label,
      error,
      helperText,
      id,
      name,
      className,
      containerClassName,
      rows = 4,
      disabled,
      required,
      ...props
    },
    ref
  ) => {
    const generatedId = useId()
    const inputId = id || name || generatedId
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
        <textarea
          ref={ref}
          id={inputId}
          name={name}
          rows={rows}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'w-full min-h-[44px] p-3.5 text-sm rounded-lg border bg-surface text-text-primary placeholder:text-text-muted transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 resize-y disabled:opacity-60 disabled:cursor-not-allowed',
            error
              ? 'border-danger focus-visible:border-danger focus-visible:ring-danger/40'
              : 'border-surface-border focus-visible:border-lake focus-visible:ring-lake/30 hover:border-lake/50',
            className
          )}
          {...props}
        />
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

Textarea.displayName = 'Textarea'
