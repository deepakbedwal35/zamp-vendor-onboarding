// The client router: which URL shows which screen, and who is allowed there.
import { Navigate, Route, Routes } from 'react-router';
import { RequireRole } from './context/auth.jsx';
import Admin from './pages/Admin.jsx';
import { LoginPage, SignupPage } from './pages/AuthPages.jsx';
import Landing, { AboutPage } from './pages/Landing.jsx';
import Queue from './pages/Queue.jsx';
import Registers from './pages/Registers.jsx';
import RunDetail from './pages/RunDetail.jsx';
import Send from './pages/Send.jsx';
import { MyInvoicePage, MyInvoicesPage } from './pages/VendorInvoices.jsx';

export default function App() {
  return (
    <Routes>
      {/* Public: the explainer and the way in. */}
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />

      <Route element={<RequireRole roles={['vendor', 'reviewer', 'admin']} />}>
        <Route path="/about" element={<AboutPage />} />
        <Route path="/send" element={<Send />} />
      </Route>

      <Route element={<RequireRole roles={['vendor']} />}>
        <Route path="/my-invoices" element={<MyInvoicesPage />} />
        <Route path="/my-invoices/:id" element={<MyInvoicePage />} />
      </Route>

      <Route element={<RequireRole roles={['reviewer', 'admin']} />}>
        <Route path="/queue" element={<Queue />} />
        <Route path="/runs/:id" element={<RunDetail />} />
        <Route path="/registers" element={<Registers />} />
      </Route>

      <Route element={<RequireRole roles={['admin']} />}>
        <Route path="/admin" element={<Admin />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
