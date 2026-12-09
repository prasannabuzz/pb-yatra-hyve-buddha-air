import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Airport } from '@eyatra/shared';
import { api, type Meta } from './api';

interface AppState {
  meta: Meta | null;
  airports: Airport[];
  airportsError: string | null;
  user: { id: string; email: string; fullName: string; phone?: string | null } | null;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [airports, setAirports] = useState<Airport[]>([]);
  const [airportsError, setAirportsError] = useState<string | null>(null);
  const [user, setUser] = useState<AppState['user']>(null);

  const refreshUser = useCallback(async () => {
    try {
      setUser((await api.me()).user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    api.meta().then(setMeta).catch(() => undefined);
    api
      .airports()
      .then((r) => {
        setAirports(r.airports);
        if (!r.airports.length) setAirportsError('Airports are not available yet.');
      })
      .catch((e) => setAirportsError(e.message));
    void refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setUser(null);
  }, []);

  return <Ctx.Provider value={{ meta, airports, airportsError, user, refreshUser, logout }}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppProvider missing');
  return c;
}
