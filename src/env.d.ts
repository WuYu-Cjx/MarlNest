/// <reference types="vite/client" />
import type { FloatingBridge, MarlBridge } from '@shared/ipc'

declare global {
  interface Window {
    marl: MarlBridge
    marlFloating?: FloatingBridge
  }
}

export {}
