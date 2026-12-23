import { create } from 'zustand'

export type ToastVariant = 'default' | 'success' | 'error' | 'warning'

export interface ToastInput {
  title: string
  description?: string
  variant?: ToastVariant
  duration?: number
}

export interface ToastItem {
  id: string
  title: string
  description?: string
  variant: ToastVariant
  duration: number
}

interface ToastState {
  toasts: ToastItem[]
  push: (input: ToastInput) => string
  dismiss: (id: string) => void
}

const MAX_VISIBLE_TOASTS = 4
let sequence = 0

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (input) => {
    sequence += 1
    const id = `toast-${sequence}`
    const item: ToastItem = {
      id,
      title: input.title,
      description: input.description,
      variant: input.variant ?? 'default',
      duration: input.duration ?? 3200,
    }
    set((state) => ({ toasts: [...state.toasts, item].slice(-MAX_VISIBLE_TOASTS) }))
    return id
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}))

export function toast(input: ToastInput): string {
  return useToastStore.getState().push(input)
}
