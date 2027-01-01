import { handleActivateVerifyOtp } from './handler.ts';

Deno.serve((req) => handleActivateVerifyOtp(req));
