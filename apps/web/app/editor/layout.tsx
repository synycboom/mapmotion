import type { ReactNode } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import './director.css';

export const metadata = {
  title: 'Editor — Mapmotion',
  description: 'Build an animated map video in the browser and export it as MP4 or GIF.',
};

export default function EditorLayout({ children }: { children: ReactNode }) {
  return children;
}
