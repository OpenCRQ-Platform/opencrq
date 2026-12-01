/*
 * Vendored from @filigran/ui 1.6.13 (Apache-2.0, Copyright Filigran SAS):
 * https://github.com/FiligranHQ/filigran-ui, packages/filigran-ui/src/components/clients/avatar.tsx at bef2890.
 * A stopgap kept until a Filigran Design System component replaces it.
 */

import * as AvatarPrimitive from '@radix-ui/react-avatar'
import * as React from 'react'
import { IndividualIcon } from './icons'
import { cn } from './utils'

const AvatarContainer = React.forwardRef<
  React.ComponentRef<typeof AvatarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Root
    ref={ref}
    className={cn(
      'relative flex shrink-0 overflow-hidden rounded-full',
      className,
    )}
    {...props}
  />
))
AvatarContainer.displayName = AvatarPrimitive.Root.displayName

const AvatarImage = React.forwardRef<
  React.ComponentRef<typeof AvatarPrimitive.Image>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Image
    ref={ref}
    className={cn('aspect-square h-full w-full m-0', className)}
    {...props}
  />
))
AvatarImage.displayName = AvatarPrimitive.Image.displayName

const AvatarFallback = React.forwardRef<
  React.ComponentRef<typeof AvatarPrimitive.Fallback>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Fallback
    ref={ref}
    className={cn(
      'flex h-full w-full items-center justify-center rounded-full bg-muted',
      className,
    )}
    {...props}
  />
))
AvatarFallback.displayName = AvatarPrimitive.Fallback.displayName

const Avatar = ({ src }: { src?: string }) => (
  <AvatarContainer className="">
    <AvatarImage src={src} />
    <AvatarFallback>
      <IndividualIcon
        aria-hidden={true}
        focusable={false}
        className=""
      />
    </AvatarFallback>
  </AvatarContainer>
)

export { Avatar, AvatarContainer, AvatarFallback, AvatarImage }
