import { handleMarksImportCommit } from './handler.ts';

Deno.serve((req) => handleMarksImportCommit(req));
