// main.tsx - the starting point. index.html loads this file, and it starts React.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TipsProvider } from './components/Tips';

// Find <div id="root"> in index.html and draw the program inside it. This also clears out the
// plain introduction that index.html keeps there for readers that don't run scripts.
// The "!" promises TypeScript that the element exists.
createRoot(document.getElementById('root')!).render(
  // StrictMode runs extra checks during development. It does nothing on the live site.
  <StrictMode>
    <ErrorBoundary name="Antenna Bench">
      <TipsProvider>
        <App />
      </TipsProvider>
    </ErrorBoundary>
  </StrictMode>,
);
