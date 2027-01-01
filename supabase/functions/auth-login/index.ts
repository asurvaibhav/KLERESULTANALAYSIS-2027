import { handleAuthLogin } from './handler.ts';

Deno.serve((req) => handleAuthLogin(req));
