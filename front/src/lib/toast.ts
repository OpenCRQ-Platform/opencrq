import type { ReactNode } from 'react';
import { useSyncExternalStore } from 'react';

export interface ToastOptions {
  title?: ReactNode,
  description?: ReactNode,
  variant?: 'default' | 'destructive' | 'error' | 'info',
  /** In milliseconds; `Infinity` keeps the toast until it is dismissed. */
  duration?: number,
  action?: ReactNode,
  /** What the action does, for a screen-reader user: required with `action`. */
  actionAltText?: string,
  /**
   * Called when the reader closes the toast or its duration runs out, never when code dismisses it
   * or another toast replaces it.
   */
  onClose?: () => void,
}

export interface ToastEntry extends ToastOptions {
  id: string,
  open: boolean,
}

interface ToastState {
  toasts: Array<ToastEntry>,
}

type ToastAction =
  | { type: 'ADD_TOAST', toast: ToastEntry }
  | { type: 'UPDATE_TOAST', id: string, options: ToastOptions }
  | { type: 'DISMISS_TOAST', toastId?: string }
  | { type: 'REMOVE_TOAST', toastId?: string };

const TOAST_LIMIT = 1;
// A dismissed toast stays in the store while its exit animation plays, and long after.
const TOAST_REMOVE_DELAY = 1000000;

let count = 0;
const nextId = () => {
  count = (count + 1) % Number.MAX_SAFE_INTEGER;
  return count.toString();
};

const removeTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

const queueRemoval = (toastId: string) => {
  if (removeTimeouts.has(toastId)) {
    return;
  }
  removeTimeouts.set(toastId, setTimeout(() => {
    removeTimeouts.delete(toastId);
    dispatch({ type: 'REMOVE_TOAST', toastId });
  }, TOAST_REMOVE_DELAY));
};

const reducer = (state: ToastState, action: ToastAction): ToastState => {
  switch (action.type) {
    case 'ADD_TOAST':
      return { toasts: [action.toast, ...state.toasts].slice(0, TOAST_LIMIT) };
    case 'UPDATE_TOAST':
      return { toasts: state.toasts.map((entry) => (entry.id === action.id ? { ...entry, ...action.options } : entry)) };
    case 'DISMISS_TOAST': {
      const { toastId } = action;
      if (toastId === undefined) {
        state.toasts.forEach((entry) => queueRemoval(entry.id));
      } else {
        queueRemoval(toastId);
      }
      return { toasts: state.toasts.map((entry) => (entry.id === toastId || toastId === undefined ? { ...entry, open: false } : entry)) };
    }
    case 'REMOVE_TOAST':
      return { toasts: action.toastId === undefined ? [] : state.toasts.filter((entry) => entry.id !== action.toastId) };
  }
};

const listeners = new Set<() => void>();
let memoryState: ToastState = { toasts: [] };

const dispatch = (action: ToastAction) => {
  memoryState = reducer(memoryState, action);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => memoryState;

const dismissToast = (toastId?: string) => dispatch({ type: 'DISMISS_TOAST', toastId });

export const toast = (options: ToastOptions) => {
  const id = nextId();
  dispatch({ type: 'ADD_TOAST', toast: { ...options, id, open: true } });
  return {
    id,
    dismiss: () => dismissToast(id),
    update: (next: ToastOptions) => dispatch({ type: 'UPDATE_TOAST', id, options: next }),
  };
};

export const useToast = () => {
  const { toasts } = useSyncExternalStore(subscribe, getSnapshot);
  return { toasts, toast, dismiss: dismissToast };
};
