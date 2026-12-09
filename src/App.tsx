import { useState } from 'react';
import { LangProvider, SessionProvider, StoreProvider, useSession, useLang } from './state/store';
import { TransferProvider } from './state/transfer-store';
import Header from './components/Header';
import LoginPage from './pages/LoginPage';
import CustomerPage from './pages/CustomerPage';
import TransferPage from './pages/TransferPage';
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

function initialCustomerView(): 'check' | 'transfer' {
  try {
    return new URLSearchParams(window.location.search).get('view') === 'transfer' ? 'transfer' : 'check';
  } catch {
    return 'check';
  }
}

function Shell() {
  const { session } = useSession();
  const [authView, setAuthView] = useState<'customer' | 'login'>('customer');
  const [customerView, setCustomerView] = useState<'check' | 'transfer'>(initialCustomerView);

  let page: React.ReactNode;
  if (session?.role === 'staff') {
    page = <StaffPage />;
  } else if (session?.role === 'dispatcher') {
    page = <DispatcherPage />;
  } else if (authView === 'login') {
    page = <LoginPage onBack={() => setAuthView('customer')} />;
  } else if (customerView === 'transfer') {
    page = <TransferPage />;
  } else {
    page = <CustomerPage onOpenStaff={() => setAuthView('login')} />;
  }

  return (
    <div className="app-shell">
      <Header
        onStaffEntry={() => setAuthView('login')}
        customerView={customerView}
        onSwitchCustomer={(view) => {
          setAuthView('customer');
          setCustomerView(view);
        }}
      />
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
          <TransferProvider>
            <Shell />
          </TransferProvider>
        </StoreProvider>
      </SessionProvider>
    </LangProvider>
  );
}
