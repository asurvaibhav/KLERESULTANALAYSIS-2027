import { handleBootstrapSuperAdmin } from './handler.ts';

Deno.serve((req) => handleBootstrapSuperAdmin(req));
