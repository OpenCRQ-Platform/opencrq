/*
 * Vendored from @filigran/ui 1.6.13 (Apache-2.0, Copyright Filigran SAS):
 * https://github.com/FiligranHQ/filigran-ui, packages/filigran-ui/src/components/servers/skeleton.tsx at bef2890.
 * A stopgap kept until a Filigran Design System component replaces it.
 */

import { cn } from './utils'

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('animate-pulse rounded bg-elevation-highlight', className)}
      {...props}
    />
  )
}

export { Skeleton }
