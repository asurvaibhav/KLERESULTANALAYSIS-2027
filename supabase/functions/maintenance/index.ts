import { handleMaintenance } from './handler.ts';

Deno.serve((req) => handleMaintenance(req));
