import manifest from '../../../agent/agent-manifest.json';
import { DIRECTOR_ROUTER_PATH, inferenceConfig, publicOrigin } from '../../../lib/directorInference';

/**
 * The AI Director's agent manifest (open agentic web spec §3.3), at
 * /editor/agent-manifest.json. It is the file in agent/agent-manifest.json,
 * served with CORS so other sites' browsers can read it.
 *
 * When the deployment has its own AI key (lib/directorInference.ts), the
 * default router becomes this site's proxy, marked publisher_funded, so
 * visitors can use the Director without a key. Otherwise the file is served
 * unchanged and visitors bring their own key.
 */
export const dynamic = 'force-dynamic';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

export function GET(req: Request) {
  const body = structuredClone(manifest) as typeof manifest & {
    llm_router: Record<string, unknown>;
  };
  const cfg = inferenceConfig();
  if (cfg) {
    const origin = publicOrigin(req);
    body.llm_router = {
      base_url: `${origin}${DIRECTOR_ROUTER_PATH}`,
      publisher_funded: true,
      mock: false,
      byok_router: manifest.llm_router.byok_router,
    };
  }
  return Response.json(body, {
    headers: { ...CORS, 'Cache-Control': 'public, max-age=60' },
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
