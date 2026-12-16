import { designColors } from './design-colors.js';

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ...designColors,
        // Design System Tokens (Mapped from CSS Variables with --alsm- prefix)
        bg: 'var(--alsm-bg)',
        surface: 'var(--alsm-surface)',
        border: 'var(--alsm-border)',
        'input-border': 'var(--alsm-input-border)',
        text: 'var(--alsm-text)',
        'text-muted': 'var(--alsm-text-muted)',
        panel: {
          bgTop: 'var(--alsm-panel-bg-top)',
          bgBottom: 'var(--alsm-panel-bg-bottom)',
          border: 'var(--alsm-panel-border)',
          boxBg: 'var(--alsm-panel-box-bg)',
          text: 'var(--alsm-panel-text)',
          muted: 'var(--alsm-panel-muted)',
        },
        brand: {
          ...designColors.brand,
          50: '#F0F4F8',
          100: '#DCE3EC',
          200: '#B8C7D9',
          300: '#8491A3',
          400: '#4D6B8C',
          500: '#244A70',
          600: '#1B3856',
          700: '#14263F',
          800: '#0F1C2E',
          900: '#0A131F',
        },
        corporate: {
          sidebar: 'var(--alsm-sidebar-bg, #14263F)',
          sidebarHover: 'var(--alsm-sidebar-hover, #203954)',
          sidebarActive: 'var(--alsm-sidebar-active, #29466A)',
          workspace: 'var(--alsm-workspace-bg, #EEF1F6)',
          header: 'var(--alsm-header-bg, #FFFFFF)',
          card: 'var(--alsm-card-bg, #FFFFFF)',
          primary: 'var(--color-primary)',
          primaryHover: 'var(--color-primary-hover)',
          primaryActive: 'var(--color-primary-active)',
          textPrimary: 'var(--alsm-text-primary, #17263A)',
          textSecondary: 'var(--alsm-text-secondary, #8491A3)',
          border: 'var(--alsm-corporate-border, #DCE3EC)',
          borderSubtle: 'var(--alsm-border-subtle, #E8EDF4)',
        },
        accent: 'var(--alsm-accent)',
        danger: 'var(--alsm-danger)',
        success: 'var(--alsm-success)',
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        heading: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        body: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'Fira Code', 'Consolas', 'Courier New', 'monospace'],
      },
      boxShadow: {
        'card': '0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 4px 6px -2px rgba(0, 0, 0, 0.02)',
        'panel': '0 10px 25px -5px rgba(0, 0, 0, 0.10), 0 4px 6px -2px rgba(0, 0, 0, 0.04)',
      },
    },
  },
  plugins: [],
}
