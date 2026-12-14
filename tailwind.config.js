/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#f7fee7', 100: '#ecfccb', 200: '#d9f99d', 400: '#a3e635', 500: '#84cc16', 600: '#65a30d', 700: '#4d7c0f', 900: '#1a2e05' },
        ink: { 950: '#0a0a0a', 900: '#141414', 800: '#1f1f1f', 700: '#2a2a2a' },
        paper: '#f6f7f2',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        panel: '0 1px 2px rgba(10,10,10,0.04), 0 8px 24px rgba(10,10,10,0.04)',
      },
      borderRadius: {
        xl: '1rem',
      }
    },
  },
  plugins: [],
};
