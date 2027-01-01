import { handleSendTestMessage } from './handler.ts';

Deno.serve((req) => handleSendTestMessage(req));
