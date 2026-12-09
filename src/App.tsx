import { useState } from 'react';
import { LangProvider, SessionProvider, StoreProvider, useSession, useLang } from './state/store';
import Header from './components/Header';
import LoginPage from './pages/LoginPage';
import CustomerPage from './pages/CustomerPage';
import StaffPage from './pages/StaffPage';
import DispatcherPage from './pages/DispatcherPage';

function FooterNote() {
  const { t } = useLang();
  return (
    <footer className="footer-note" data-testid="footer-note">
      {t('common.demoNote')}
    </footer>
  );
}

function Shell() {
  const { session } = useSession();
  const [authView, setAuthView] = useState<'customer' | 'login'>('customer');

  let page: React.ReactNode;
  if (session?.role === 'staff') {
    page = <StaffPage />;
  } else if (session?.role === 'dispatcher') {
    page = <DispatcherPage />;
  } else if (authView === 'login') {
    page = <LoginPage onBack={() => setAuthView('customer')} />;
  } else {
    page = <CustomerPage onOpenStaff={() => setAuthView('login')} />;
  }

  return (
    <div className="app-shell">
      <Header onStaffEntry={() => setAuthView('login')} />
      {page}
      <FooterNote />
    </div>
  );
}

export default function App() {
  return (
    <LangProvider>
      <SessionProvider>
        <StoreProvider>
          <Shell />
        </StoreProvider>
      </SessionProvider>
    </LangProvider>
  );
}
