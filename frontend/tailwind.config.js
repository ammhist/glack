/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        sidebar: {
          DEFAULT: 'var(--color-sidebar-bg)',
          hover: 'var(--color-sidebar-hover)',
          active: 'var(--color-accent-primary)',
          text: 'var(--color-text-primary)',
          muted: 'var(--color-text-muted)',
        },
        channel: {
          DEFAULT: 'var(--color-chat-bg)',
          hover: 'var(--color-sidebar-hover)',
          border: 'var(--color-border)',
        },
        chat: {
          bg: 'var(--color-chat-bg)',
          hover: 'var(--color-message-hover)',
          input: 'var(--color-input-bg)',
        },
        message: {
          bg: 'var(--color-message-bg)',
          hover: 'var(--color-message-hover)',
        },
        menu: {
          bg: 'var(--color-menu-bg)',
        },
        accent: {
          primary: 'var(--color-accent-primary)',
          success: 'var(--color-accent-success)',
          danger: 'var(--color-accent-danger)',
          warning: 'var(--color-accent-warning)',
        },
        text: {
          primary: 'var(--color-text-primary)',
          secondary: 'var(--color-text-secondary)',
          muted: 'var(--color-text-muted)',
          disabled: 'var(--color-text-disabled)',
        },
      },
    },
  },
  plugins: [],
};
