import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster, TooltipProvider } from '@openartifactsai/ui';
import { App } from './App.tsx';
import { InlineView } from './components/InlineView.tsx';
import { isDesignInlineView } from './lib/inline-view.ts';
import './styles.css';

const view = isDesignInlineView() ? <InlineView /> : <App />;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      {view}
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
);
