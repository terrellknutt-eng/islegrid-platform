import type { Metadata, Viewport } from 'next';
import 'maplibre-gl/dist/maplibre-gl.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'ISLE GRID — Caribbean Spatial Intelligence',
  description:
    'The Caribbean, quantified. Explore the region through maps, data and spatial intelligence.',
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="scroll-smooth bg-black text-white">
      <body className="bg-black text-white antialiased selection:bg-white selection:text-black">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:bg-white focus:px-4 focus:py-2 focus:text-xs focus:font-medium focus:uppercase focus:tracking-[0.14em] focus:text-black"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
