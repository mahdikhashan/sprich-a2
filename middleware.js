// Vercel runs this before serving /data/*. The course dialogues are only sent
// to requests that carry the password from the APP_PASSWORD environment variable.
export const config = { matcher: '/data/:path*' };

export default function middleware(request) {
  const expected = process.env.APP_PASSWORD;
  const given = request.headers.get('x-app-password');
  // No password configured means nobody gets in.
  if (!expected || given !== encodeURIComponent(expected)) {
    return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
}
