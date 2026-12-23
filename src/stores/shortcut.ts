import { create } from 'zustand'

interface ShortcutState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

export const useShortcutStore = create<ShortcutState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}))
