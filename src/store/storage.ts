import { createJSONStorage, type StateStorage } from 'zustand/middleware'

/**
 * The server-rendered HTML always shows empty carts, wishlists and logins. So the browser must start with the same
 * empty state and only then load what is saved on the device (see Hydrator). Until that has happened, nothing may be
 * written back, or the first render would overwrite the saved cart with an empty one.
 */
let ready = false
export const markStorageReady = () => {
  ready = true
}

const guarded: StateStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => {
    if (ready) localStorage.setItem(key, value)
  },
  removeItem: (key) => {
    if (ready) localStorage.removeItem(key)
  },
}

/** Options shared by every persisted store. */
export const persistOptions = (name: string) => ({
  name,
  version: 1,
  skipHydration: true,
  storage: createJSONStorage(() => guarded),
})
