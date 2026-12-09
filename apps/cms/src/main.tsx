import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles.css';
import { CmsApp } from './CmsApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/cms">
      <CmsApp />
    </BrowserRouter>
  </StrictMode>,
);
