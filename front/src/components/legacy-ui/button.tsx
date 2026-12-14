/*
 * Vendored from @filigran/ui 1.6.13 (Apache-2.0, Copyright Filigran SAS):
 * https://github.com/FiligranHQ/filigran-ui, packages/filigran-ui/src/components/servers/button.tsx at bef2890.
 * A stopgap kept until a Filigran Design System component replaces it.
 */

import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority';
import * as React from 'react'

import { cn } from './utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center rounded text-content-button font-semibold ring-offset-focus transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 hover:cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-filigran-brand-primary text-negative-primary focus-visible:ring-focus disabled:bg-elevation-disabled disabled:text-default-primary disabled:opacity-100',
        destructive:
          'bg-feedback-error-primary text-negative-primary hover:bg-feedback-error-tertiary focus-visible:ring-feedback-error-primary/50 disabled:bg-elevation-disabled disabled:text-default-primary disabled:opacity-100',
        secondary:
          'border-filigran-brand-primary text-filigran-brand-primary border bg-transparent hover:bg-elevation-hover focus-visible:ring-focus disabled:border-elevation-disabled disabled:text-default-disabled disabled:opacity-100',
        'secondary-destructive':
          'border border-feedback-error-primary/75 bg-transparent hover:bg-feedback-error-secondary-transparency-20 text-feedback-error-primary focus-visible:ring-feedback-error-primary/50 disabled:border-elevation-disabled disabled:text-default-disabled disabled:opacity-100',
        outline:
          'border-filigran-brand-primary focus-visible:ring-focus text-filigran-brand-primary border bg-transparent hover:bg-elevation-hover',
        'outline-primary': 'border',
        'outline-destructive':
          'border border-feedback-error-primary/75 bg-transparent hover:bg-elevation-hover text-feedback-error-primary focus-visible:ring-feedback-error-primary/50',
        tertiary:
          'hover:bg-elevation-hover text-filigran-brand-primary focus-visible:ring-focus disabled:text-default-disabled disabled:opacity-100',
        'tertiary-destructive':
          'hover:bg-feedback-error-secondary-transparency-20 text-feedback-error-primary focus-visible:ring-feedback-error-primary/50 disabled:text-default-disabled disabled:opacity-100',
        'tertiary-secondary':
          'hover:bg-elevation-hover text-filigran-tonic-primary focus-visible:ring-filigran-tonic-primary/50',
        ghost:
          'text-negative-primary focus-visible:ring-focus text-filigran-brand-primary hover:bg-elevation-hover',
        'ghost-primary': 'hover:bg-elevation-hover',
        'ghost-destructive':
          'hover:bg-elevation-hover text-feedback-error-primary focus-visible:ring-feedback-error-primary/50',
        'ghost-secondary':
          'hover:bg-elevation-hover text-filigran-tonic-primary focus-visible:ring-filigran-tonic-primary/50',
        link: 'text-filigran-brand-primary underline-offset-4 hover:underline normal-case',
        'link-primary':
          'text-filigran-brand-primary underline-offset-4 hover:underline normal-case focus-visible:ring-focus',
        'link-destructive':
          'text-feedback-error-primary underline-offset-4 hover:underline normal-case focus-visible:ring-feedback-error-primary/50',
        'link-secondary':
          'text-filigran-tonic-primary underline-offset-4 hover:underline normal-case focus-visible:ring-filigran-tonic-primary/50',
      },
      size: {
        default: 'h-9 p-4',
        sm: 'h-8 rounded px-3',
        lg: 'h-10 rounded px-8',
        icon: 'h-9 w-9',
        'icon-rounded': 'h-9 w-9 rounded-[100%]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
  VariantProps<typeof buttonVariants> {
  asChild?: boolean,
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        // A `button` with no type submits the form around it, so a table's pager would save a drawer it sits in.
        type={asChild ? type : (type ?? 'button')}
        {...props}
      />
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
