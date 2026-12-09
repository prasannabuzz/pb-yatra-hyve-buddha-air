import { createContext, useContext } from 'react';

export interface Admin {
  id: string;
  email: string;
  fullName: string;
  role: 'SUPER_ADMIN' | 'OPERATIONS' | 'FINANCE' | 'SUPPORT';
}

export interface AdminContextValue {
  admin: Admin;
  can: (...roles: Admin['role'][]) => boolean;
  /** True in the design preview (/preview/admin): data comes from src/demo, nothing reaches the API. */
  demo: boolean;
}

export const AdminCtx = createContext<AdminContextValue | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;
