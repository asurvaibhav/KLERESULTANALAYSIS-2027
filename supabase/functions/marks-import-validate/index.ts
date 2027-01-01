import { handleMarksImportValidate } from './handler.ts';

Deno.serve((req) => handleMarksImportValidate(req));
