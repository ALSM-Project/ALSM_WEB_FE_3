/**
 * ALSM Web1 Public Theme Tokens
 * Unified Pure White Color Palette matching the Public Main Page
 */
export const web1PublicTheme = {
  name: 'ALSM Web1 Public Theme (Pure White)',
  colors: {
    primary: {
      default: 'var(--color-primary)',
      hover: 'var(--color-primary-hover)',
      light: 'var(--color-selected)',
      dark: 'var(--color-primary-active)',
      ring: 'var(--color-focus)',
    },
    secondary: {
      default: 'var(--brand-primary)',
      hover: 'var(--brand-deep)',
      light: '#F4F5F7',
    },
    accent: { brand: 'var(--brand-accent)' },
    background: {
      main: '#FFFFFF', // Pure White matching main landing page background
      subtle: '#FFFFFF',
      dark: 'var(--brand-deep)',
      sidebar: '#FFFFFF', // Light Clean Sidebar matching main page topbar
    },
    surface: {
      card: '#FFFFFF',
      cardHover: '#FAFCFF',
      darkCard: 'var(--color-primary)',
      modal: '#FFFFFF',
    },
    text: {
      primary: 'var(--color-primary)',
      secondary: 'var(--color-text-secondary)',
      muted: 'var(--brand-accent)',
      inverse: '#FFFFFF',
      brand: 'var(--color-primary)',
    },
    border: {
      default: 'var(--brand-border)',
      light: 'var(--brand-surface)',
      strong: 'var(--brand-border)',
      brand: 'var(--color-primary)',
    },
    status: {
      success: {
        bg: '#ECFDF5',
        text: '#065F46',
        border: '#A7F3D0',
        dot: '#10B981',
      },
      warning: {
        bg: '#FFFBEB',
        text: '#92400E',
        border: '#FDE68A',
        dot: '#F59E0B',
      },
      error: {
        bg: '#FEF2F2',
        text: '#991B1B',
        border: '#FECACA',
        dot: '#EF4444',
      },
      info: {
        bg: 'var(--color-info-subtle)',
        text: 'var(--color-info)',
        border: 'var(--color-info-border)',
        dot: 'var(--color-info)',
      },
    },
  },
  shadows: {
    card: '0 4px 20px rgb(var(--color-primary-rgb)/0.04)',
    cardHover: '0 10px 30px rgb(var(--color-primary-rgb)/0.08)',
    modal: '0 20px 60px rgb(var(--color-primary-rgb)/0.12)',
  },
};

export type Web1Theme = typeof web1PublicTheme;
export default web1PublicTheme;
