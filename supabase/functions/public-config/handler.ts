import { assertMethod, jsonOk } from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

export const handlePublicConfig = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['GET']);
    const demoOtp =
      deps.config.appEnv === 'development' &&
      deps.config.demoShowOtp &&
      deps.config.smsDriver === 'demo';

    let setupAvailable = false;
    try {
      const admin = deps.clients.admin();
      const { data, error } = await admin
        .from('user_roles')
        .select('user_id')
        .eq('role_code', 'SUPER_ADMIN')
        .limit(1);
      setupAvailable = !error && Array.isArray(data) && data.length === 0;
    } catch {
      setupAvailable = false;
    }

    return jsonOk(req, deps.config, {
      otpLength: deps.config.otpLength,
      demoOtp,
      setupAvailable,
    });
  }
);
