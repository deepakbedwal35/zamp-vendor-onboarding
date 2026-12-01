import { Navigate, Route, Routes } from 'react-router';
import { RequireRole, RoleHome } from './auth';
import Admin from './pages/Admin';
import Apply from './pages/Apply';
import { LoginPage, SignupPage } from './pages/AuthPages';
import { ApplicationPage, ApplicationsPage } from './pages/Merchant';
import { MerchantHistoryPage, ReviewQueuePage } from './pages/Review';
import ReviewRun from './pages/ReviewRun';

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
