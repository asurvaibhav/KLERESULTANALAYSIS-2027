import { handleActivateRequestOtp } from './handler.ts';

Deno.serve((req) => handleActivateRequestOtp(req));
