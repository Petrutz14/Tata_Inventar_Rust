import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// Before the first paint: the saved choice, or else what the computer uses.
const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
const saved = localStorage.getItem('theme');
document.documentElement.dataset.theme = saved === 'dark' || saved === 'light' ? saved : system;

createRoot(document.getElementById('root')).render(<App />);
