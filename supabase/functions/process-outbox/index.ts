import { handleProcessOutbox } from './handler.ts';

Deno.serve((req) => handleProcessOutbox(req));
