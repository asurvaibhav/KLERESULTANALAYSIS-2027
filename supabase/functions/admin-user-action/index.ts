import { handleAdminUserAction } from './handler.ts';

Deno.serve((req) => handleAdminUserAction(req));
