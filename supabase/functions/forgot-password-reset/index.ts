import { handleForgotPasswordReset } from './handler.ts';

Deno.serve((req) => handleForgotPasswordReset(req));
