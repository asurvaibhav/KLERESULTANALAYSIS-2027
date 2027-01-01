import { supabaseDataApi } from './supabase/supabaseDataApi';
import type { AuthUser, MarksSubmission } from '@/src/types';

export const reviewService = {
  async approve(
    submissionId: number,
    actor: AuthUser,
    comment = 'Approved after verification.'
  ): Promise<MarksSubmission> {
    return supabaseDataApi.reviewSubmission({
      submissionId,
      action: 'approve',
      commentOrReason: comment,
      actor,
    });
  },

  async returnSubmission(
    submissionId: number,
    comment: string,
    actor: AuthUser
  ): Promise<MarksSubmission> {
    return supabaseDataApi.reviewSubmission({
      submissionId,
      action: 'return',
      commentOrReason: comment,
      actor,
    });
  },

  async reopen(
    submissionId: number,
    reason: string,
    actor: AuthUser
  ): Promise<MarksSubmission> {
    return supabaseDataApi.reviewSubmission({
      submissionId,
      action: 'reopen',
      commentOrReason: reason,
      actor,
    });
  },
};
