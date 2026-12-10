import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import './index.css';
import App from './App';
import NotFound from './screens/NotFound';

// Keep this account's data in step across phone and desktop.
if (location.pathname === '/' || location.pathname === '/index.html') import('./lib/sync').then((m) => m.initSync());
// Lets the sync tests drive the store directly; stripped from production builds.
if (import.meta.env.DEV) import('./store').then((m) => Object.assign(window, { __store: m.useStore }));

// The app lives at "/" only; every other path gets a proper 404 screen.
const known = ['/', '/index.html'].includes(location.pathname.replace(/\/+$/, '') || '/');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      {known ? <App /> : <NotFound />}
    </MotionConfig>
  </StrictMode>,
);
