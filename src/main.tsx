import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/shantell-sans/wght.css';
import './styles.css';
import { App } from './ui/App';

createRoot(document.getElementById('app')!).render(<App />);
if (!__SINGLE__ && import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => undefined);
