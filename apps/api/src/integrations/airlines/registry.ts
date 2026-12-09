import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import { BuddhaAirProvider } from './buddha-air/buddha-air.provider';
import type { IAirlineProvider } from './types';

/**
 * Holds every airline provider. To add an airline: implement IAirlineProvider in its own folder
 * and register it here. Core modules only ever see the interface.
 */
export class AirlineRegistry {
  private readonly providers = new Map<string, IAirlineProvider>();

  register(p: IAirlineProvider) {
    this.providers.set(p.code, p);
    return this;
  }

  get(code: string): IAirlineProvider {
    const p = this.providers.get(code);
    if (!p) throw new AppError('PROVIDER_NOT_CONFIGURED', `Airline provider ${code} is not registered`);
    return p;
  }

  all(): IAirlineProvider[] {
    return [...this.providers.values()];
  }

  configured(): IAirlineProvider[] {
    return this.all().filter((p) => p.isConfigured());
  }
}

export function buildAirlineRegistry(cfg: Env): AirlineRegistry {
  const r = new AirlineRegistry();
  if (cfg.BUDDHA_AIR_ENABLED) r.register(new BuddhaAirProvider(cfg));
  return r;
}
