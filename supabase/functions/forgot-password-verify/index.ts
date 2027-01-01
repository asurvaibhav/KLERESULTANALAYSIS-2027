import { handleForgotPasswordVerify } from './handler.ts';

Deno.serve((req) => handleForgotPasswordVerify(req));
