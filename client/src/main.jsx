import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { Boundary } from './Problem.jsx';
import { report } from './problems.js';
import './styles.css';

// Before the first paint: the saved choice, or else what the computer uses.
const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
const saved = localStorage.getItem('theme');
document.documentElement.dataset.theme = saved === 'dark' || saved === 'light' ? saved : system;

// Whatever nothing else catches is still shown.
window.addEventListener('error', (event) => report(event.error ?? new Error(event.message), 'crash'));
window.addEventListener('unhandledrejection', (event) => report(event.reason, event.reason?.unknown ? 'unknown' : 'crash'));

createRoot(document.getElementById('root')).render(
  <Boundary>
    <App />
  </Boundary>,
);
