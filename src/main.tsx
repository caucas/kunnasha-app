import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('لم يُعثر على عنصر الجذر للتطبيق');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
