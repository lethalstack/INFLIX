import './touch-fields.css';
import './SiteFooter.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { restoreMobileRoom } from './roomResume';
import { LegalPage, legalPath } from './LegalPage';

import './styles.css';
import './landing.css';

import { initInstallController } from './install';
import { Analytics } from "@vercel/analytics/react";

if (!legalPath) restoreMobileRoom();
initInstallController();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {legalPath ? <LegalPage page={legalPath} /> : <App />}
    <Analytics />
  </React.StrictMode>,
);