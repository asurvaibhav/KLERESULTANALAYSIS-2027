import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#FFF7EA',
          100: '#FEEBD0',
          500: '#F59A33',
          600: '#E8851C',
          700: '#C96E10',
        },
        cream: {
          100: '#FFF3D6',
          200: '#FBE3A6',
          300: '#F8D678',
        },
        ink: {
          300: '#B5B5B5',
          500: '#6B6B6B',
          700: '#3D3D3D',
          900: '#1A1A1A',
        },
        surface: '#FFFFFF',
        canvas: '#F4F4F5',
        border: '#ECECEC',
        success: '#2E9E5B',
        warning: '#F2A100',
        danger: '#D64545',
        info: '#3B82C4',
      },
      fontFamily: {
        sans: ['"Helvetica Neue"', 'Helvetica', 'Arial', '"Liberation Sans"', 'sans-serif'],
        display: ['"Helvetica Neue"', 'Helvetica', 'Arial', '"Liberation Sans"', 'sans-serif'],
      },
      fontWeight: {
        normal: '400',
        bold: '700',
        extrabold: '800',
      },
      borderRadius: {
        card: '18px',
        btn: '12px',
        input: '12px',
        modal: '20px',
      },
      boxShadow: {
        card: '0 4px 20px rgba(30, 20, 0, 0.06)',
        'card-hover': '0 8px 28px rgba(30, 20, 0, 0.10)',
      },
    },
  },
  plugins: [],
};

export default config;
