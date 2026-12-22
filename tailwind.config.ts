import type { Config } from 'tailwindcss'

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: '#FAF7F2',
        surface: '#F1ECE4',
        ink: '#111111',
        muted: '#6B635B',
        line: '#E8E2D9',
        gold: '#B08D57',
        sale: '#B3261E',
        ok: '#2F6B4F',
      },
      fontFamily: {
        serif: ['var(--font-serif)', '"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'Jost', 'system-ui', 'sans-serif'],
        urdu: ['"Noto Nastaliq Urdu"', 'serif'],
      },
      letterSpacing: { brand: '0.12em' },
      // Photos are 9:16 or 3:4 full-length shots: 2:3 crops both the least. object-product keeps heads in frame.
      aspectRatio: { product: '2 / 3' },
      objectPosition: { product: 'center 12%' },
      container: {
        center: true,
        padding: { DEFAULT: '1rem', md: '1.5rem', lg: '2.5rem' },
        screens: { '2xl': '1400px' },
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-in-right': { '0%': { transform: 'translateX(100%)' }, '100%': { transform: 'translateX(0)' } },
        'slide-in-left': { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(0)' } },
        'slide-in-up': { '0%': { transform: 'translateY(100%)' }, '100%': { transform: 'translateY(0)' } },
        'fade-in': { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
      },
      animation: {
        'fade-up': 'fade-up 0.5s ease-out both',
        'slide-in-right': 'slide-in-right 0.28s ease-out both',
        'slide-in-left': 'slide-in-left 0.28s ease-out both',
        'slide-in-up': 'slide-in-up 0.28s ease-out both',
        'fade-in': 'fade-in 0.2s ease-out both',
      },
    },
  },
  plugins: [],
} satisfies Config
