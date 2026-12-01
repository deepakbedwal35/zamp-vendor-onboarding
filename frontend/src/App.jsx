// Top-level client router mapping URL paths to role guards and pages (used by main.jsx).
import { Navigate, Route, Routes } from 'react-router';
import { RequireRole, RoleHome } from './context/auth.jsx';
import Admin from './pages/Admin.jsx';
import Apply from './pages/Apply.jsx';
import { LoginPage, SignupPage } from './pages/AuthPages.jsx';
import { ApplicationPage, ApplicationsPage } from './pages/Merchant.jsx';
import { MerchantHistoryPage, ReviewQueuePage } from './pages/Review.jsx';
import ReviewRun from './pages/ReviewRun.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/" element={<RoleHome />} />
      <Route element={<RequireRole roles={['merchant']} />}>
        <Route path="/apply" element={<Apply />} />
        <Route path="/applications" element={<ApplicationsPage />} />
        <Route path="/applications/:runId" element={<ApplicationPage />} />
      </Route>
      <Route element={<RequireRole roles={['reviewer', 'admin']} />}>
        <Route path="/review" element={<ReviewQueuePage />} />
        <Route path="/review/runs/:id" element={<ReviewRun />} />
        <Route path="/review/merchants/:id" element={<MerchantHistoryPage />} />
      </Route>
      <Route element={<RequireRole roles={['admin']} />}>
        <Route path="/admin" element={<Admin />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
