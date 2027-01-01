import { handleActivateComplete } from './handler.ts';

Deno.serve((req) => handleActivateComplete(req));
