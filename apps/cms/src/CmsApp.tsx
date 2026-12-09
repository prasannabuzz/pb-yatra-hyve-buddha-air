import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { Logo } from '@eyatra/ui';
import { ApiError, get, post, type CmsUser } from './api';
import { CmsProvider, useCms } from './context';
import { Shell } from './components/Shell';
import { Btn, ErrorNote } from './components/ui';
import { DashboardPage } from './pages/Dashboard';
import { EntryEditorPage } from './pages/EntryEditor';
import { EntryListPage, PageBySlug } from './pages/EntryList';
import { FooterPage, HomepagePage, NavigationPage } from './pages/Singletons';
import { MediaPage } from './pages/Media';
import { SeoPage } from './pages/Seo';
import { AccountPage, ActivityPage, SettingsPage, UsersPage } from './pages/Admin';
import { PreviewPage, SearchPage } from './pages/Preview';

function Login({ onDone }: { onDone: (u: CmsUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      onDone((await post<{ user: CmsUser }>('/auth/login', { email, password })).user);
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };
  const input = 'mt-1.5 h-11 w-full rounded-xl border border-line-strong px-3 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100';
  return (
    <div className="grid min-h-screen bg-brand-950 lg:grid-cols-[1fr_480px]">
      <div className="relative hidden overflow-hidden lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_25%,rgba(244,180,60,0.28),transparent_45%),radial-gradient(circle_at_20%_85%,rgba(19,138,133,0.4),transparent_50%)]" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <Logo light suffix={<span className="ml-1 text-xs font-bold uppercase tracking-[0.2em] text-marigold-300">Content studio</span>} />
          <div className="max-w-md">
            <p className="text-3xl font-extrabold leading-tight">Tell Nepal where to fly next.</p>
            <p className="mt-3 text-brand-200">Manage the eYatra homepage, destinations, travel stories, campaigns and pages — draft, review and publish without a developer.</p>
          </div>
          <p className="text-xs text-brand-300">For eYatra marketing and content staff. Booking operations live in the Operations console.</p>
        </div>
      </div>
      <div className="flex items-center justify-center bg-white px-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-ink">Sign in to the CMS</h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft">
              <ShieldCheck className="h-4 w-4 text-emerald-600" /> Every change is recorded.
            </p>
          </div>
          <label className="block text-sm font-semibold text-ink-soft">
            Work email
            <input className={input} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="block text-sm font-semibold text-ink-soft">
            Password
            <input className={input} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <ErrorNote msg={err} />
          <Btn type="submit" loading={busy} className="h-11 w-full">
            <Lock className="h-4 w-4" /> Sign in
          </Btn>
        </form>
      </div>
    </div>
  );
}

function Guard({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return ok ? <>{children}</> : <ErrorNote msg="You don’t have access to this section. Ask a Super Admin if you need it." />;
}

function AppRoutes() {
  const { area, cap } = useCms();
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/homepage" element={<Guard ok={area('homepage')}><HomepagePage /></Guard>} />
        <Route path="/content/:type" element={<EntryListPage />} />
        <Route path="/content/:type/:id" element={<EntryEditorPage />} />
        <Route path="/pages/:slug" element={<PageBySlug />} />
        <Route path="/media" element={<MediaPage />} />
        <Route path="/navigation" element={<Guard ok={area('navigation')}><NavigationPage /></Guard>} />
        <Route path="/footer" element={<Guard ok={area('footer')}><FooterPage /></Guard>} />
        <Route path="/seo" element={<Guard ok={area('seo')}><SeoPage /></Guard>} />
        <Route path="/users" element={<Guard ok={cap('users')}><UsersPage /></Guard>} />
        <Route path="/activity" element={<Guard ok={cap('activity')}><ActivityPage /></Guard>} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/preview" element={<PreviewPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

export function CmsApp() {
  const [user, setUser] = useState<CmsUser | null | undefined>(undefined);
  useEffect(() => {
    get<{ user: CmsUser }>('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null));
    const on = () => setUser(null);
    window.addEventListener('cms:unauthorized', on);
    return () => window.removeEventListener('cms:unauthorized', on);
  }, []);
  const logout = useCallback(async () => {
    await post('/auth/logout').catch(() => undefined);
    setUser(null);
  }, []);
  if (user === undefined) return null;
  if (!user) return <Login onDone={setUser} />;
  return (
    <CmsProvider user={user} logout={logout}>
      <AppRoutes />
    </CmsProvider>
  );
}
