import React from 'react'
import { cn } from '@/lib/utils/cn'
import { Spinner } from './Spinner'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'accent' | 'outline' | 'ghost' | 'danger' | 'warning'
  size?: 'sm' | 'md' | 'lg'
  isLoading?: boolean
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
  fullWidth?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const baseClasses =
      'inline-flex items-center justify-center font-medium rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100 disabled:pointer-events-none select-none'

    const sizeClasses = {
      sm: 'text-xs px-3.5 py-2 gap-1.5 min-h-[44px]',
      md: 'text-sm px-4 py-2.5 gap-2 min-h-[44px]',
      lg: 'text-base px-6 py-3 gap-2.5 min-h-[48px]',
    }

    const variantClasses = {
      primary:
        'bg-lake text-white hover:bg-lake-dark focus-visible:ring-lake shadow-card hover:shadow-card-hover',
      secondary:
        'bg-eco text-white hover:bg-eco/90 focus-visible:ring-eco shadow-card hover:shadow-card-hover',
      accent:
        'bg-amber text-text-primary hover:bg-amber/90 focus-visible:ring-amber shadow-card hover:shadow-card-hover font-semibold',
      outline:
        'border border-lake text-lake bg-transparent hover:bg-lake-light focus-visible:ring-lake',
      ghost:
        'text-text-primary bg-transparent hover:bg-lake-light/70 hover:text-lake-dark focus-visible:ring-lake',
      danger:
        'bg-danger text-white hover:bg-danger/90 focus-visible:ring-danger shadow-sm',
      warning:
        'bg-warning text-white hover:bg-warning/90 focus-visible:ring-warning shadow-sm',
    }

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={cn(
          baseClasses,
          sizeClasses[size],
          variantClasses[variant],
          fullWidth && 'w-full',
          className
        )}
        {...props}
      >
        {isLoading ? (
          <Spinner
            size={size === 'lg' ? 'md' : 'sm'}
            variant={variant === 'outline' || variant === 'ghost' ? 'primary' : 'white'}
          />
        ) : (
          leftIcon && <span className="shrink-0">{leftIcon}</span>
        )}
        <span>{children}</span>
        {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
      </button>
    )
  }
)

Button.displayName = 'Button'
