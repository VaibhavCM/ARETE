/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Primary: indigo. DEFAULT keeps existing classes (bg-primary,
        // text-primary) working; numbered shades fix previously
        // non-existent utilities like bg-primary-50 / text-primary-600.
        primary: {
          DEFAULT: '#6366f1',
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
          950: '#1e1b4b',
        },
        primaryDark: '#4f46e5',
        // Secondary: blue (was pink).
        secondary: {
          DEFAULT: '#3b82f6',
          50: '#eff6ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          300: '#93c5fd',
          400: '#60a5fa',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          800: '#1e40af',
          900: '#1e3a8a',
        },
        accent: '#06b6d4',
        // Premium deep-navy brand surfaces (sidebar, hero overlays, footer).
        navy: {
          DEFAULT: '#0b1226',
          800: '#101a36',
          900: '#0b1226',
          950: '#070d1d',
        },
        midnight: '#0b1226',
        dark: '#0f172a',
        light: '#f8fafc',
        gray: '#64748b',
      },
      fontFamily: {
        sans: [
          'Inter', 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Kannada',
          'Noto Sans Telugu', 'Noto Sans Tamil', 'Noto Sans Malayalam',
          'Noto Sans Bengali', 'Noto Sans Gujarati', 'Noto Sans Gurmukhi',
          'Noto Sans Oriya', 'Noto Sans Arabic', 'Noto Sans Hebrew',
          'system-ui', 'sans-serif',
        ],
        display: [
          'Sora', 'Inter', 'Noto Sans', 'Noto Sans Devanagari',
          'Noto Sans Kannada', 'Noto Sans Telugu', 'Noto Sans Tamil',
          'Noto Sans Malayalam', 'Noto Sans Bengali', 'Noto Sans Gujarati',
          'Noto Sans Gurmukhi', 'Noto Sans Oriya', 'Noto Sans Arabic',
          'Noto Sans Hebrew', 'system-ui', 'sans-serif',
        ],
        serif: ['Newsreader', 'Georgia', 'serif'],
      },
      boxShadow: {
        premium: '0 1px 2px rgba(15, 23, 42, 0.05), 0 12px 32px -12px rgba(15, 23, 42, 0.14)',
        lift: '0 2px 4px rgba(15, 23, 42, 0.06), 0 20px 44px -16px rgba(49, 46, 129, 0.28)',
        glow: '0 10px 36px -8px rgba(99, 102, 241, 0.55)',
        insetsoft: 'inset 0 1px 0 rgba(255, 255, 255, 0.6)',
      },
      animation: {
        'spin-slow': 'spin 3s linear infinite',
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
}
