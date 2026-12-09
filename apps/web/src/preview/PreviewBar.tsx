import { useEffect } from 'react';
import { LayoutDashboard, LayoutGrid, RotateCcw, ShoppingBag } from 'lucide-react';
import { DemoTag, LogoMark, cx } from '@eyatra/ui';
import { ADMIN_PREVIEW_BASE, CUSTOMER_PREVIEW_BASE } from '../lib/mode';

const HEIGHT = 44;

/** Persistent design-review switcher shown above both previewed products. */
export function PreviewBar({ current }: { current: 'customer' | 'admin' }) {
  useEffect(() => {
    document.documentElement.style.setProperty('--pv-offset', `${HEIGHT}px`);
    document.body.style.paddingTop = `${HEIGHT}px`;
    return () => {
      document.documentElement.style.removeProperty('--pv-offset');
      document.body.style.paddingTop = '';
    };
  }, []);

  const reset = () => {
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith('eyatra.demo') || k === 'eyatra.checkout')
      .forEach((k) => sessionStorage.removeItem(k));
    window.location.href = current === 'admin' ? ADMIN_PREVIEW_BASE : CUSTOMER_PREVIEW_BASE;
  };

  const tab = (key: 'customer' | 'admin', href: string, label: string, Icon: typeof LayoutGrid) => (
    <a href={href} aria-current={current === key ? 'page' : undefined} className={cx('flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-3', current === key ? 'bg-white text-ink' : 'text-white/75 hover:bg-white/10 hover:text-white')}>
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">{label}</span>
      <span className="sm:hidden">{key === 'customer' ? 'Customer' : 'Admin'}</span>
    </a>
  );

  return (
    <div className="no-print fixed inset-x-0 top-0 z-[70] flex items-center justify-between gap-2 bg-ink px-2 text-white shadow-lg sm:px-4" style={{ height: HEIGHT }} role="navigation" aria-label="Design preview">
      <a href="/design-preview" className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-white/10">
        <LogoMark className="h-6 w-6" />
        <span className="hidden text-xs font-bold md:inline">Design review</span>
      </a>
      <div className="flex items-center gap-1 rounded-xl bg-white/10 p-0.5">
        {tab('customer', CUSTOMER_PREVIEW_BASE, 'Customer application', ShoppingBag)}
        {tab('admin', ADMIN_PREVIEW_BASE, 'Admin dashboard', LayoutDashboard)}
      </div>
      <div className="flex items-center gap-2">
        <span className="hidden lg:block"><DemoTag className="bg-fuchsia-500/15 text-fuchsia-200 ring-fuchsia-400/30">Demo data</DemoTag></span>
        <button onClick={reset} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-white/75 hover:bg-white/10 hover:text-white" title="Reset demo data">
          <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Reset</span>
        </button>
      </div>
    </div>
  );
}
