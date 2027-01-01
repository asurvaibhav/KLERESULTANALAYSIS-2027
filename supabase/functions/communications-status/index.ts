import { handleCommunicationsStatus } from './handler.ts';

Deno.serve((req) => handleCommunicationsStatus(req));
