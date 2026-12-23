/**
 * The AI Director's public agent files live in public/editor/ (see
 * public/editor/agent-manifest.json). Under the open agentic web spec, other
 * sites' browsers must be able to read them, so they get a CORS header.
 * Nothing else does: the API routes and pages stay same-origin.
 */
const AGENT_FILES = [
  '/editor/agent-manifest.json',
  '/editor/mapmotion_director.network.json',
  '/editor/mapmotion_director.hocon',
  '/editor/links.json',
  '/editor/agent-mcp.json',
  '/editor/.well-known/nsdeploy.json',
  '/editor/.well-known/nsdeploy-agent.json',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@mapmotion/engine'],
  reactStrictMode: false, // the map/animation loop manages its own lifecycle
  async headers() {
    return [
      ...AGENT_FILES.map((source) => ({
        source,
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      })),
      {
        // The runtime runs optional coded tools in this worker; the spec asks
        // for it to be isolated with a restrictive policy.
        source: '/editor/runtime/sandbox-worker.js',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
