import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AppProvider } from './lib/app-context';
import { BookingPage } from './pages/Booking';
import { CheckoutPage } from './pages/Checkout';
import { HomePage } from './pages/Home';
import { ManagePage } from './pages/Manage';
import { AccountPage, AuthPage, FlightStatusPage, ForgotPasswordPage, HelpPage } from './pages/Misc';
import { ArticlePage, CmsPageRoute, CmsPreviewEntry, InspirationPage } from './pages/Content';
import { SiteProvider } from './lib/cms';
import { ResultsPage } from './pages/Results';
import { DemoGatewayPage, TicketPrintPage } from './preview/DemoPages';
import { isDemo } from './lib/mode';

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** The customer booking site. Rendered live at "/" and against demo data at /preview/customer. */
export function CustomerApp() {
  return (
    <AppProvider>
      <SiteProvider>
      <ScrollTop />
      <Layout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/flights" element={<ResultsPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/booking/:ref" element={<BookingPage />} />
          <Route path="/ticket/:ref" element={<TicketPrintPage />} />
          <Route path="/manage" element={<ManagePage />} />
          <Route path="/status" element={<FlightStatusPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/account" element={<AccountPage />} />
          {isDemo() && <Route path="/pay/:ref" element={<DemoGatewayPage />} />}
          {/* Website content managed in the CMS. */}
          <Route path="/inspiration" element={<InspirationPage />} />
          <Route path="/inspiration/:slug" element={<ArticlePage />} />
          <Route path="/cms-preview" element={<CmsPreviewEntry />} />
          <Route path="*" element={<CmsPageRoute />} />
        </Routes>
      </Layout>
      </SiteProvider>
    </AppProvider>
  );
}
