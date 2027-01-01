import { handleRetryDelivery } from './handler.ts';

Deno.serve((req) => handleRetryDelivery(req));
