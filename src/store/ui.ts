import { create } from 'zustand'

/** Open/closed state of the global overlays (not persisted). */
interface UiState {
  cartOpen: boolean
  searchOpen: boolean
  menuOpen: boolean
  sizeGuideOpen: boolean
  /** true while the product page's sticky add-to-cart bar is visible (moves the chat button up) */
  stickyBarVisible: boolean
  chatOpen: boolean
  openCart: () => void
  closeCart: () => void
  openSearch: () => void
  closeSearch: () => void
  openMenu: () => void
  closeMenu: () => void
  openSizeGuide: () => void
  closeSizeGuide: () => void
  setStickyBarVisible: (v: boolean) => void
  openChat: () => void
  closeChat: () => void
}

export const useUi = create<UiState>()((set) => ({
  cartOpen: false,
  searchOpen: false,
  menuOpen: false,
  sizeGuideOpen: false,
  stickyBarVisible: false,
  chatOpen: false,
  openCart: () => set({ cartOpen: true, searchOpen: false, menuOpen: false }),
  closeCart: () => set({ cartOpen: false }),
  openSearch: () => set({ searchOpen: true, cartOpen: false, menuOpen: false }),
  closeSearch: () => set({ searchOpen: false }),
  openMenu: () => set({ menuOpen: true }),
  closeMenu: () => set({ menuOpen: false }),
  openSizeGuide: () => set({ sizeGuideOpen: true }),
  closeSizeGuide: () => set({ sizeGuideOpen: false }),
  setStickyBarVisible: (v) => set({ stickyBarVisible: v }),
  openChat: () => set({ chatOpen: true, cartOpen: false, searchOpen: false, menuOpen: false }),
  closeChat: () => set({ chatOpen: false }),
}))
