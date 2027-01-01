import type { FreshPrincipal } from '../../middleware/courseScope.js';
import { resultsRepository } from './repository.js';
import type { ResultsQuery } from './schema.js';

export const resultsService = {
  async getAnalytics(query: ResultsQuery, principal: FreshPrincipal) {
    return resultsRepository.getSummaryViews(query, principal);
  },
};
