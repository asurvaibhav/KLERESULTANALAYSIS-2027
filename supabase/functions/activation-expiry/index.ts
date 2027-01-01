import { handleActivationExpiry } from './handler.ts';

Deno.serve((req) => handleActivationExpiry(req));
