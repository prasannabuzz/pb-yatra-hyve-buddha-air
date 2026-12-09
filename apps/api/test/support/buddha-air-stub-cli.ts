/* Local UI development only: `npm run stub:buddha` then run the API with BUDDHA_AIR_ENV=stub (see README). */
import { startBuddhaAirStub } from './buddha-air-stub';

const port = Number(process.env.STUB_PORT ?? 4010);
const stub = await startBuddhaAirStub(undefined, port);
console.log(`Buddha Air STUB (test data, not real flights) listening on ${stub.url}`);
console.log('Use: BUDDHA_AIR_ENV=stub BUDDHA_AIR_BASE_URL=' + stub.url + ' BUDDHA_AIR_USERNAME=stub-user BUDDHA_AIR_PASSWORD=stub-pass BUDDHA_AIR_AGENCY_ID=stub');
