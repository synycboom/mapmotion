import { SAMPLE_MODEL, sampleStep, sampleStream, type ChatRequest } from '../../../../../../lib/directorSample';

/**
 * The AI Director's sample router: a scripted stand-in for an AI model, in the
 * OpenAI chat-completions shape, so the Director's sample run needs no key.
 * See lib/directorSample.ts. It calls no provider and costs nothing.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 300_000;
let seq = 0;

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return new Response('The request is too large.', { status: 413 });
  let body: ChatRequest;
  try {
    body = JSON.parse(raw) as ChatRequest;
  } catch {
    return new Response('The request is not JSON.', { status: 400 });
  }
  if (!body || typeof body !== 'object' || !Array.isArray(body.messages)) {
    return new Response('The request has no messages.', { status: 400 });
  }
  const step = sampleStep(body);
  return new Response(sampleStream(step, ++seq), {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Nsdeploy-LLM-Route': 'mock',
      'X-Model': SAMPLE_MODEL,
    },
  });
}
