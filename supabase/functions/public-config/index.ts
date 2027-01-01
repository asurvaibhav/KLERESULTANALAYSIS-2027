import { handlePublicConfig } from './handler.ts';

Deno.serve((req) => handlePublicConfig(req));
