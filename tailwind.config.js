/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                primary: {
                    pink: '#FFB7C5',
                    blue: '#87CEEB',
                    purple: '#DDA0DD',
                    lavender: '#E6E6FA',
                },
                glass: {
                    white: 'rgba(255, 255, 255, 0.3)',
                    dark: 'rgba(0, 0, 0, 0.2)',
                },
            },
            fontFamily: {
                cute: ['Nunito', 'M PLUS Rounded 1c', 'sans-serif'],
            },
            backdropBlur: {
                xs: '2px',
            },
            animation: {
                'float': 'float 3s ease-in-out infinite',
                'glow': 'glow 2s ease-in-out infinite alternate',
                'slide-in': 'slideIn 0.3s ease-out',
            },
            keyframes: {
                float: {
                    '0%, 100%': { transform: 'translateY(0)' },
                    '50%': { transform: 'translateY(-10px)' },
                },
                glow: {
                    '0%': { boxShadow: '0 0 5px rgba(255, 183, 197, 0.5)' },
                    '100%': { boxShadow: '0 0 20px rgba(255, 183, 197, 0.8)' },
                },
                slideIn: {
                    '0%': { transform: 'translateX(-100%)', opacity: '0' },
                    '100%': { transform: 'translateX(0)', opacity: '1' },
                },
            },
        },
    },
    plugins: [],
}
