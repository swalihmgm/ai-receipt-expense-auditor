import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import AuditInsights from './pages/AuditInsights';
import CashflowManager from './pages/CashflowManager';
import Dashboard from './pages/Dashboard';
import GoogleCallback from './pages/GoogleCallback';
import Login from './pages/Login';
import Register from './pages/Register';
import UploadReceipt from './pages/UploadReceipt';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/auth/google/callback" element={<GoogleCallback />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/scan" element={<UploadReceipt />} />
              <Route path="/cashflow" element={<CashflowManager />} />
              <Route path="/audit" element={<AuditInsights />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
