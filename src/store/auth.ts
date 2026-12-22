import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistOptions } from './storage'
import { ApiError, fetchMe, type AccountUser } from '@/lib/api'

/**
 * The logged-in customer. Only the signed login token and the profile are kept on the device;
 * the password is never stored. The server checks the token on every call.
 */
interface AuthState {
  token: string | null
  user: AccountUser | null
  /** true once the saved login has been checked with the server (or there was none) */
  checked: boolean
  setSession: (token: string, user: AccountUser) => void
  setUser: (user: AccountUser) => void
  setToken: (token: string) => void
  logout: () => void
  /** Re-checks a saved login. An expired or revoked login is cleared; a network problem keeps it. */
  validate: () => Promise<void>
}

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      checked: false,
      setSession: (token, user) => set({ token, user, checked: true }),
      setUser: (user) => set({ user }),
      setToken: (token) => set({ token }),
      logout: () => set({ token: null, user: null, checked: true }),
      validate: async () => {
        const { token } = get()
        if (!token) {
          set({ checked: true })
          return
        }
        try {
          set({ user: await fetchMe(token), checked: true })
        } catch (e) {
          if (e instanceof ApiError && e.code === 'auth') set({ token: null, user: null, checked: true })
          else set({ checked: true })
        }
      },
    }),
    {
      ...persistOptions('tt.auth.v1'),
      partialize: (s) => ({ token: s.token, user: s.user }),
    },
  ),
)

export const selectIsLoggedIn = (s: AuthState) => !!s.token
