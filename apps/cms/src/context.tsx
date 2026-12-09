import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CMS_TYPE_AREA, type CmsArea, type CmsCapability, type CmsType } from '@eyatra/shared';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { CmsUser } from './api';

interface Ctx {
  user: CmsUser;
  area: (a: CmsArea) => boolean;
  cap: (c: CmsCapability) => boolean;
  canType: (t: CmsType) => boolean;
  toast: (msg: string, tone?: 'ok' | 'error') => void;
  logout: () => void;
}

const C = createContext<Ctx | null>(null);
export const useCms = () => useContext(C)!;

export function CmsProvider({ user, logout, children }: { user: CmsUser; logout: () => void; children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; tone: 'ok' | 'error' }[]>([]);
  const toast = useCallback((msg: string, tone: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const su = user.role === 'SUPER_ADMIN';
  const area = (a: CmsArea) => su || user.policy.areas.includes(a);
  const cap = (c: CmsCapability) => su || user.policy.capabilities.includes(c);
  return (
    <C.Provider value={{ user, area, cap, canType: (t) => area(CMS_TYPE_AREA[t]), toast, logout }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[90] flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-sm animate-slide-up items-start gap-2 rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-2xl">
            {t.tone === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rhodo-100" />}
            {t.msg}
          </div>
        ))}
      </div>
    </C.Provider>
  );
}
