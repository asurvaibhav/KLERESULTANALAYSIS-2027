import { handleForgotPasswordRequest } from './handler.ts';

Deno.serve((req) => handleForgotPasswordRequest(req));
