import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/shantell-sans/wght.css';
import './styles.css';
import { setDetail } from './engine/import';
import { App } from './ui/App';

if (Math.min(screen.width, screen.height) < 700) setDetail(110_000); // phones show big sculpts a little lighter, printing keeps every triangle

createRoot(document.getElementById('app')!).render(<App />);
if (!__SINGLE__ && import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => undefined);
