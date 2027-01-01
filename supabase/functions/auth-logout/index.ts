import { handleAuthLogout } from './handler.ts';

Deno.serve((req) => handleAuthLogout(req));
