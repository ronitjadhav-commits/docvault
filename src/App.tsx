import { Route, Routes } from 'react-router'
import { AuthProvider } from '@/auth/AuthProvider'
import RequireAuth from '@/auth/RequireAuth'
import AppLayout from '@/components/layout/AppLayout'
import { ReferenceProvider } from '@/data/ReferenceProvider'
import { isSupabaseConfigured } from '@/lib/supabase'
import AdminPage from '@/pages/AdminPage'
import CategoryPage from '@/pages/CategoryPage'
import DocumentFormPage from '@/pages/DocumentFormPage'
import DocumentPage from '@/pages/DocumentPage'
import DocumentsPage from '@/pages/DocumentsPage'
import ExpiringPage from '@/pages/ExpiringPage'
import ForgotPassword from '@/pages/ForgotPassword'
import ImportPage from '@/import/ImportPage'
import Home from '@/pages/Home'
import { Privacy, Terms } from '@/pages/Legal'
import Login from '@/pages/Login'
import NotFound from '@/pages/NotFound'
import PersonPage from '@/pages/PersonPage'
import ResetPassword from '@/pages/ResetPassword'
import SettingsPage from '@/pages/SettingsPage'
import SetupRequired from '@/pages/SetupRequired'
import SignUp from '@/pages/SignUp'
import VerifyCode from '@/pages/VerifyCode'
import VaultGate from '@/store/VaultGate'
import { VaultProvider } from '@/store/VaultProvider'

export default function App() {
  if (!isSupabaseConfigured) return <SetupRequired />

  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/verify" element={<VerifyCode />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route
          element={
            <RequireAuth>
              <VaultProvider>
                <VaultGate>
                  <ReferenceProvider>
                    <AppLayout />
                  </ReferenceProvider>
                </VaultGate>
              </VaultProvider>
            </RequireAuth>
          }
        >
          <Route index element={<Home />} />
          <Route path="people/:memberId" element={<PersonPage />} />
          <Route path="people/:memberId/:categoryId" element={<CategoryPage />} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="documents/new" element={<DocumentFormPage key="new" mode="new" />} />
          <Route path="documents/:documentId" element={<DocumentPage />} />
          <Route path="documents/:documentId/edit" element={<DocumentFormPage key="edit" mode="edit" />} />
          <Route path="documents/:documentId/renew" element={<DocumentFormPage key="renew" mode="renew" />} />
          <Route path="expiring" element={<ExpiringPage />} />
          <Route path="import" element={<ImportPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AuthProvider>
  )
}
