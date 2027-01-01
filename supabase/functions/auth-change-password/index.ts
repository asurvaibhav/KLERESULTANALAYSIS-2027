import { handleAuthChangePassword } from './handler.ts';

Deno.serve((req) => handleAuthChangePassword(req));
