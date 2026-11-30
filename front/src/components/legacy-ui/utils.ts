/*
 * Vendored from @filigran/ui 1.6.13 (Apache-2.0, Copyright Filigran SAS):
 * https://github.com/FiligranHQ/filigran-ui, packages/filigran-ui/src/lib/utils.ts at bef2890.
 * A stopgap kept until a Filigran Design System component replaces it.
 */

import {  clsx } from 'clsx'
import type { ClassValue } from 'clsx';
import type { ReactNode, Ref, RefAttributes } from 'react'
import { forwardRef } from 'react'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: Array<ClassValue>) {
  return twMerge(clsx(inputs))
}

export function fixedForwardRef<T, P = {}>(
  render: (props: P, ref: Ref<T>) => ReactNode,
): (props: P & RefAttributes<T>) => ReactNode {
  // @ts-ignore
  return forwardRef(render) as any
}
