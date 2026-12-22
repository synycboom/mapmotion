import { NextResponse, type NextRequest } from 'next/server';

/**
 * The editor used to live at `/`, and the whole project is carried in the
 * query string (`/?s=Paris,2.3522,48.8566~…`). Every link anyone has ever
 * shared therefore points at `/` with a query.
 *
 * `/` is now the landing page, so any request for `/` that carries a query
 * is sent on to `/editor` with the query untouched. A bare `/` is the landing
 * page. The redirect is temporary (307) so browsers don't cache it, which
 * keeps `/` free to change again later.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === '/' && search.length > 1) {
    // Next hands middleware an already-normalised query, so the redirect may
    // percent-encode characters like `,` and `~`. The decoded values are
    // identical, and the editor rewrites the URL into its own form on load.
    const url = req.nextUrl.clone();
    url.pathname = '/editor';
    return NextResponse.redirect(url, 307);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/'] };
