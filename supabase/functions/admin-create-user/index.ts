import { handleAdminCreateUser } from './handler.ts';

Deno.serve((req) => handleAdminCreateUser(req));
