import { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { Building2, ShieldAlert } from 'lucide-react';
import { api, isBrandRole, isModeratorRole, type Flash, type Me } from './api';
import { ALL_PAGES, BRAND_PAGES, type PageId } from './lib/nav';
import { AppShell } from './components/layout/AppShell';
import { CatalogView } from './features/CatalogView';
import { DiscountView } from './features/DiscountView';
import { BasketView } from './features/BasketView';
import { WatchlistView } from './features/WatchlistView';
import { ConcernsView } from './features/ConcernsView';
import { SubmitPricePage } from './pages/SubmitPricePage';
import { VerifyPage } from './pages/VerifyPage';
import { ModerationPage } from './pages/ModerationPage';
import { AuthPage } from './pages/AuthPage';
import { DataServicesPage } from './pages/DataServicesPage';
import { SignInPrompt } from './pages/SignInPrompt';
import { Button } from './components/ui/button';
import { BrandAccountPage } from './pages/brand/BrandAccountPage';
import { BrandApprovalsPage } from './pages/brand/BrandApprovalsPage';
import { WorkspacePage } from './pages/brand/WorkspacePage';
import { CatalogFeedPage } from './pages/brand/CatalogFeedPage';
import { CompetitorsPage } from './pages/brand/CompetitorsPage';
import { CompliancePage } from './pages/brand/CompliancePage';
import { TrendsPage } from './pages/brand/TrendsPage';
import { GatewayPage } from './pages/brand/GatewayPage';
import { PromotionsPage } from './pages/brand/PromotionsPage';
import { SentimentPage } from './pages/brand/SentimentPage';
import { SimulatorPage } from './pages/brand/SimulatorPage';
import { BillingPage } from './pages/brand/BillingPage';
import { AdminDashboardPage } from './pages/platform/AdminDashboardPage';
import { AuditLogPage } from './pages/platform/AuditLogPage';
import { CalculatorPage } from './pages/platform/CalculatorPage';
import { MasterDataPage } from './pages/platform/MasterDataPage';
import { MatchingPage } from './pages/platform/MatchingPage';
import { MyDecisionsPage } from './pages/platform/MyDecisionsPage';
import { PrivacyPage } from './pages/platform/PrivacyPage';
import { ReputationPage } from './pages/platform/ReputationPage';

const pageFromHash = (): PageId => {
  // "#/brand-account?invite=…" carries a query after the page id.
  const id = window.location.hash.replace(/^#\/?/, '').split('?')[0] as PageId;
  return ALL_PAGES.includes(id) ? id : 'catalog';
};

/** Every view reports results through this; shown as a toast. */
const flash: Flash = (type, text) => {
  if (type === 'success') toast.success(text);
  else if (type === 'danger') toast.error(text);
  else toast.info(text);
};

export default function App() {
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [returnTo, setReturnTo] = useState<PageId>('catalog');
  const [me, setMe] = useState<Me | null>(null);
  const [nestOnline, setNestOnline] = useState(false);
  const [pythonOnline, setPythonOnline] = useState(false);
  const [unread, setUnread] = useState(0);
  const [moderationCount, setModerationCount] = useState(0);

  const navigate = (next: PageId) => {
    if (next === 'account' && page !== 'account') setReturnTo(page);
    setPage(next);
    if (window.location.hash.split('?')[0] !== `#/${next}`) window.history.pushState(null, '', `#/${next}`);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onPop = () => setPage(pageFromHash());
    window.addEventListener('popstate', onPop);
    checkHealth();
    fetchMe();
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    fetchUnread();
    if (isModeratorRole(me)) fetchModerationCount();
    else setModerationCount(0);
  }, [me?.id]);

  const fetchMe = async () => {
    const { ok, data } = await api<Me>('/api/auth/me');
    setMe(ok ? data : null);
  };

  const fetchUnread = async () => {
    const { ok, data } = await api<{ unread: number }>('/api/notifications');
    setUnread(ok ? data.unread : 0);
  };

  const fetchModerationCount = async () => {
    const { ok, data } = await api<{ open: number }>('/api/moderation/summary');
    if (ok) setModerationCount(data.open);
  };

  const checkHealth = async () => {
    try {
      const res = await fetch('/api/health');
      setNestOnline(res.ok);
    } catch {
      setNestOnline(false);
    }
    try {
      const res = await fetch('/api/python/status');
      const data = await res.json();
      setPythonOnline(data.status === 'healthy');
    } catch {
      setPythonOnline(false);
    }
  };

  const handleLogout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    setMe(null);
    flash('info', 'Logged out.');
  };

  const onSignedIn = async () => {
    await fetchMe();
    // Signing in from a page that showed the sign-in form inline keeps you on that page.
    navigate(page !== 'account' ? page : returnTo === 'account' ? 'catalog' : returnTo);
  };

  const goSignIn = () => navigate('account');

  /** After accepting an invite the account becomes a Brand Analyst: refresh the role and open the workspace. */
  const onMembershipChanged = async () => {
    await fetchMe();
    navigate('brand-workspace');
  };

  /** Moderator / admin screens: the sign-in form for guests, a short note for other roles. */
  const staffOnly = (need: 'moderator' | 'admin', content: React.ReactNode) => {
    if (!me) return <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />;
    const allowed = need === 'admin' ? me.role === 'admin' : isModeratorRole(me);
    if (!allowed) {
      return <SignInPrompt icon={ShieldAlert} text={need === 'admin' ? 'Admins only' : 'Moderators only'} description={need === 'admin' ? 'This area is for BrandTruth admins.' : 'This area is for moderator and admin accounts.'} />;
    }
    return content;
  };

  /** The Brand tools need a brand team account; everyone else gets a short explanation. */
  const brandPage = () => {
    if (!me) return <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />;
    if (!isBrandRole(me)) {
      return (
        <SignInPrompt
          icon={Building2}
          text="For verified brand teams"
          description="These tools are for brands that BrandTruth has verified. Apply from “For brands”, or accept an invite from your Brand Admin."
        />
      );
    }
    const props = { me, flash };
    switch (page) {
      case 'brand-workspace': return <WorkspacePage {...props} />;
      case 'brand-catalog': return <CatalogFeedPage {...props} />;
      case 'brand-competitors': return <CompetitorsPage {...props} />;
      case 'brand-compliance': return <CompliancePage {...props} />;
      case 'brand-trends': return <TrendsPage {...props} />;
      case 'brand-gateway': return <GatewayPage {...props} />;
      case 'brand-promotions': return <PromotionsPage {...props} />;
      case 'brand-sentiment': return <SentimentPage {...props} />;
      case 'brand-simulator': return <SimulatorPage {...props} />;
      case 'brand-billing': return <BillingPage {...props} />;
      default: return null;
    }
  };

  return (
    <>
      <AppShell
        page={page}
        onNavigate={navigate}
        me={me}
        onLogout={handleLogout}
        unread={unread}
        moderationCount={moderationCount}
        nestOnline={nestOnline}
        pythonOnline={pythonOnline}
      >
        {page === 'catalog' && <CatalogView me={me} flash={flash} onChanged={fetchUnread} onSignIn={goSignIn} />}
        {page === 'discount' && <DiscountView />}
        {page === 'basket' && <BasketView me={me} flash={flash} />}
        {page === 'watchlist' && <WatchlistView me={me} flash={flash} onChanged={fetchUnread} onSignIn={goSignIn} onBrowse={() => navigate('catalog')} />}
        {page === 'submit' && <SubmitPricePage me={me} flash={flash} onSignIn={goSignIn} />}
        {page === 'verify' && <VerifyPage me={me} flash={flash} onVoted={fetchMe} onSignIn={goSignIn} />}
        {page === 'concerns' && <ConcernsView me={me} flash={flash} onSignIn={goSignIn} />}
        {page === 'moderation' &&
          staffOnly('moderator', <ModerationPage me={me!} flash={flash} onChanged={fetchModerationCount} onOpenConcerns={() => navigate('concerns')} />)}
        {page === 'matching' && staffOnly('moderator', <MatchingPage flash={flash} onOpenModeration={() => navigate('moderation')} />)}
        {page === 'admin' && staffOnly('admin', <AdminDashboardPage me={me!} flash={flash} onOpen={navigate} />)}
        {page === 'master-data' && staffOnly('admin', <MasterDataPage flash={flash} />)}
        {page === 'audit' && staffOnly('admin', <AuditLogPage />)}
        {page === 'calculator' && <CalculatorPage />}
        {page === 'reputation' && <ReputationPage me={me} onSignIn={goSignIn} />}
        {page === 'my-decisions' && (me ? <MyDecisionsPage flash={flash} /> : <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />)}
        {page === 'privacy' &&
          (me ? (
            <PrivacyPage me={me} flash={flash} onDeleted={async () => { setMe(null); navigate('catalog'); }} />
          ) : (
            <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />
          ))}
        {BRAND_PAGES.includes(page) && brandPage()}
        {page === 'brand-account' &&
          (!me ? (
            <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />
          ) : isBrandRole(me) ? (
            <div className="space-y-4">
              <SignInPrompt icon={Building2} text="You are already on a brand team" description="Open your workspace to see your brand, plan and team." />
              <div className="text-center"><Button onClick={() => navigate('brand-workspace')}>Open workspace</Button></div>
            </div>
          ) : me.role === 'customer' ? (
            <BrandAccountPage me={me} flash={flash} onMembershipChanged={onMembershipChanged} />
          ) : (
            <SignInPrompt icon={Building2} text="Staff accounts cannot join a brand" description="Sign in with a customer account to apply or accept an invite." />
          ))}
        {page === 'brand-approvals' &&
          (me?.role === 'admin' ? (
            <BrandApprovalsPage flash={flash} />
          ) : me ? (
            <SignInPrompt icon={ShieldAlert} text="Admins only" description="Brand applications are reviewed by BrandTruth admins." />
          ) : (
            <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />
          ))}
        {page === 'python' && <DataServicesPage pythonOnline={pythonOnline} onRefresh={checkHealth} />}
        {page === 'account' && <AuthPage me={me} flash={flash} onSignedIn={onSignedIn} />}
      </AppShell>
      <Toaster position="bottom-right" closeButton toastOptions={{ className: 'font-sans' }} />
    </>
  );
}
