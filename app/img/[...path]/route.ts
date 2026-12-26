// Proksi gambar Supabase Storage → cache CDN Vercel.
// /img/images/2026-10/nama.webp  →  <SUPABASE>/storage/v1/object/public/images/2026-10/nama.webp
// Respons disimpan setahun di CDN, jadi Supabase hanya dihubungi sekali bagi setiap gambar.
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const p = (path || []).join('/');
  if (!/^images\/[A-Za-z0-9._\/-]+$/.test(p) || p.includes('..')) {
    return new Response('Tidak sah', { status: 400 });
  }
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const res = await fetch(`${base}/storage/v1/object/public/${p}`, { cache: 'no-store' });
  if (!res.ok || !res.body) {
    return new Response('Tidak dijumpai', { status: 404, headers: { 'Cache-Control': 'public, s-maxage=300' } });
  }
  return new Response(res.body, {
    headers: {
      'Content-Type': res.headers.get('content-type') || 'image/webp',
      'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
    },
  });
}
