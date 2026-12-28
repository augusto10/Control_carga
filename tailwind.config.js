/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "#2179D8",
          foreground: "#FFFFFF",
        },
        background: "#F3F5FC",
        'app-bg': '#F3F5FC',
        textMain: "#101F38",
        textMuted: "#5B6B82",
        danger: "#EF4444",
        success: "#22C55E",
        warning: "#F59E0B",
        'card-blue': '#3B82F6',
        'card-green': '#10B981',
        'card-orange': '#F97316',
        'card-purple': '#8B5CF6',
      },
      borderRadius: {
        lg: "0.5rem",
        xl: "0.75rem",
        '2xl': "1rem",
      },
      boxShadow: {
        soft: "0 2px 12px rgba(16,31,56,0.04)",
      },
    },
  },
  plugins: [],
}
