// ============================================================
// Enjin auto-post Siakap Keli
// RSS sumber → baca artikel → Gemini tulis semula → imgbb → terbit
// Dijalankan oleh GitHub Actions setiap 2 jam (lihat .github/workflows)
// ============================================================
import Parser from 'rss-parser';
import { JSDOM, VirtualConsole } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { createClient } from '@supabase/supabase-js';

const env = (k, d) => process.env[k] ?? d;
const SUPABASE_URL = env('NEXT_PUBLIC_SUPABASE_URL');
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const GEMINI_KEY = env('GEMINI_API_KEY');
const GEMINI_MODEL = env('GEMINI_MODEL') || 'gemini-3.8-flash';
const IMGBB_KEY = env('IMGBB_API_KEY');
const SITE_URL = env('NEXT_PUBLIC_SITE_URL', '').replace(/\/$/, '');
const REVALIDATE_SECRET = env('REVALIDATE_SECRET');
const DELAY_MS = Number(env('AUTOPOST_DELAY_MS') || '15000'); // jarak antara panggilan AI
const INLINE_IMAGES = Math.max(0, Number(env('AUTOPOST_INLINE_IMAGES') || '3')); // maks gambar di tengah artikel

for (const [k, v] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, GEMINI_API_KEY: GEMINI_KEY, IMGBB_API_KEY: IMGBB_KEY })) {
  if (!v) { console.error(`Tiada env ${k}`); process.exit(1); }
}

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const parser = new Parser({ timeout: 20000, headers: { 'User-Agent': UA } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function log(status, message, source_name = null, post_id = null) {
  console.log(`[${status}] ${source_name ?? ''} ${message}`);
  await db.from('autopost_logs').insert({ status, message: String(message).slice(0, 1000), source_name, post_id });
}

async function getSetting(key, fallback) {
  const { data } = await db.from('settings').select('value').eq('key', key).maybeSingle();
  return data ? data.value : fallback;
}

export function slugify(s) {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-').slice(0, 80).replace(/-$/, '');
}

async function uniqueSlug(base) {
  let slug = base || `artikel-${Date.now()}`;
  for (let i = 2; i < 50; i++) {
    const { data } = await db.from('posts').select('id').eq('slug', slug).maybeSingle();
    if (!data) return slug;
    slug = `${base}-${i}`;
  }
  return `${base}-${Date.now()}`;
}

async function fetchArticle(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ms-MY,ms;q=0.9,en;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const vc = new VirtualConsole(); // senyapkan ralat CSS jsdom
  const dom = new JSDOM(html, { url, virtualConsole: vc });
  const doc = dom.window.document;
  const meta = (sel) => doc.querySelector(sel)?.getAttribute('content') || null;
  const image = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]') || meta('meta[property="og:image:url"]');
  const ogTitle = meta('meta[property="og:title"]');

  // 1) Data berstruktur JSON-LD (articleBody) — banyak portal berita letak teks penuh di sini
  let ldBody = '';
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) return o.forEach(walk);
        if (typeof o.articleBody === 'string' && o.articleBody.length > ldBody.length) ldBody = o.articleBody;
        if (o['@graph']) walk(o['@graph']);
      };
      walk(JSON.parse(s.textContent));
    } catch {}
  }

  // 2) Readability (teks utama halaman)
  const article = new Readability(doc).parse();
  const rdText = article?.textContent || '';

  const text = clean(ldBody.length > rdText.length ? ldBody : rdText);
  const inlineImages = article?.content ? findInlineImages(article.content, url, image) : [];
  return { title: article?.title || ogTitle || '', text, image, inlineImages };
}

// ---------- Gambar di dalam isi artikel (bukan gambar utama) ----------
const JUNK_IMG = /(logo|icon|avatar|emoji|sprite|banner|button|badge|pixel|tracking|placeholder|blank|loader|spinner|(?:^|[\/_.-])ads?[\/_.-]|advert|sponsor|author|profile|whatsapp|telegram|share|social)/i;
const imgKey = (u) => { try { return new URL(u).pathname.split('/').pop().replace(/[-_]?\d{2,4}x\d{2,4}/, '').replace(/\.(jpe?g|png|webp|avif)$/i, '').toLowerCase(); } catch { return u; } };

function findInlineImages(contentHtml, pageUrl, mainImage) {
  const d = new JSDOM(`<body>${contentHtml}</body>`, { url: pageUrl, virtualConsole: new VirtualConsole() }).window.document;
  const out = [];
  const seen = new Set(mainImage ? [imgKey(new URL(mainImage, pageUrl).href)] : []);
  for (const img of d.querySelectorAll('img')) {
    // Gambar "lazy-load" simpan URL sebenar dalam data-src / srcset
    const srcset = img.getAttribute('data-srcset') || img.getAttribute('srcset') || '';
    const fromSet = srcset.split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean).pop();
    const raw = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || fromSet || img.getAttribute('src') || '';
    if (!raw || raw.startsWith('data:')) continue;
    let src;
    try { src = new URL(raw, pageUrl).href; } catch { continue; }
    if (!/^https?:/.test(src) || /\.(svg|gif)(\?|$)/i.test(src) || JUNK_IMG.test(src)) continue;
    const w = Number(img.getAttribute('width')) || 0, h = Number(img.getAttribute('height')) || 0;
    if ((w && w < 300) || (h && h < 200)) continue; // terlalu kecil — ikon/gambar kecil
    const key = imgKey(src);
    if (seen.has(key)) continue;
    seen.add(key);
    const cap = img.closest('figure')?.querySelector('figcaption')?.textContent?.trim() || img.getAttribute('alt') || '';
    out.push({ src, alt: cap.slice(0, 150) });
    if (out.length >= INLINE_IMAGES * 2) break; // simpan calon lebih, kalau ada yang gagal dimuat naik
  }
  return out;
}

// Selit gambar antara perenggan, disusun sekata (tak di awal, tak di hujung)
function insertInlineImages(html, figures) {
  if (!figures.length) return html;
  const parts = html.split('</p>');
  const paraCount = parts.length - 1;
  if (paraCount < 3) return html;
  const step = paraCount / (figures.length + 1);
  const at = new Map(figures.map((f, i) => [Math.max(1, Math.round(step * (i + 1))), f]));
  return parts.map((x, i) => (i < parts.length - 1 ? x + '</p>' + (at.get(i + 1) || '') : x)).join('');
}

const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim();

async function rewriteWithGemini({ title, text, sourceName, categories, extra }) {
  const prompt = `Anda penulis blog berita viral Malaysia yang berpengalaman. Tulis SATU artikel BARU dalam Bahasa Melayu berdasarkan FAKTA daripada bahan sumber di bawah.

PERATURAN PENULISAN:
- Tulis dengan ayat dan susunan anda sendiri. JANGAN salin atau terjemah ayat demi ayat daripada sumber.
- Gaya santai tapi kemas, macam manusia bercerita kepada kawan. Variasikan panjang ayat. Boleh guna sedikit bahasa pasar yang sopan.
- Elakkan klise AI seperti "Kesimpulannya", "Dalam era digital ini", "Tidak dapat dinafikan", "Secara keseluruhannya".
- Jangan reka fakta, nama, angka atau petikan yang tiada dalam sumber. Kalau ada petikan, ringkaskan dengan kata-kata sendiri.
- Tambah nilai: jelaskan latar belakang ringkas, kenapa ia jadi perhatian, atau apa yang pembaca patut tahu.
- 400 hingga 700 patah perkataan. Perenggan pendek (2–4 ayat).
- Format kandungan dalam HTML ringkas: hanya <p>, <h2>, <h3>, <ul>, <li>, <strong>, <em>. Tiada <h1>, tiada gambar, tiada pautan.
- Tajuk menarik dan jujur (bukan clickbait menipu), maksimum 90 aksara.
- Jangan sebut "sumber", "menurut laporan" berulang kali; kredit sumber akan ditambah oleh sistem.
${extra ? `- Arahan tambahan pemilik blog: ${extra}\n` : ''}
Pilih SATU kategori paling sesuai daripada senarai ini: ${categories.join(', ')}.

Balas dalam JSON sahaja dengan kunci:
{"title": string, "excerpt": string (1-2 ayat, maks 200 aksara), "meta_description": string (maks 155 aksara, ada kata kunci utama), "content_html": string, "category": string, "tags": string[] (3-6 tag pendek huruf kecil), "fb_hook": string, "fb_ok": boolean}

PERATURAN "fb_hook" (teks pada gambar kad Facebook, maks 120 aksara):
- Tujuan: buat orang yang scroll Facebook BERHENTI dan RASA GERAM nak tahu jawapan. Jangan beri jawapan dalam hook.
- Struktur terbaik: [situasi/emosi yang membina tekanan] + [pendedahan yang disembunyikan]. Contoh gaya yang dikehendaki:
  * Tak tahan dituduh tiada kelayakan agama, PU Riz akhirnya bongkar sesuatu tentang dirinya
  * Patutlah jarang kongsi foto dengan suami, 10 tahun kahwin akhirnya Linda Onn dedah rahsia ini
  * Beberapa kali tersasul panggil 'sayang', akhirnya Puteri Sarah umum berita ini
  * Bekas isteri kahwin baru, ramai terkejut ini kata-kata Jovian pada bekas isterinya
  * Baru saja dikejarkan ke hospital, suami sahkan ini telah berlaku dengan Nora Ariffin
- Ayat pembuka guna perkataan beremosi yang SESUAI dengan cerita: tak tahan, lama berdiam, selepas didesak, patutlah, baru saja, ramai terkejut, netizen persoal.
- Penutup sembunyikan jawapan: akhirnya bongkar sesuatu, akhirnya buka mulut, akhirnya dedah rahsia ini, rupanya ini puncanya, ini yang berlaku, ramai tak sangka.
- Petikan "..." di depan adalah PILIHAN. Guna hanya jika petikan itu MENGUJA tanpa memberi jawapan (cth: "Itu dibuat atas permintaan suami.."). Kalau petikan terbaik terus beri jawapan (cth: "Saya ada tauliah sejak 2020"), JANGAN guna petikan. Petikan MESTI kata-kata sebenar daripada sumber (boleh dipendekkan dengan ..).
- Jangan reka fakta, jangan besar-besarkan, dan jangan bayangkan perkara yang tiada dalam berita (cth: jangan bayangkan kematian, jenayah, cerai atau skandal kalau sumber tak sebut). Emosi pembuka mesti munasabah dengan apa yang berlaku dalam berita.
- Ejaan betul, bahasa santai. Tiada hashtag, tiada emoji, tiada link.

PERATURAN "fb_ok" (adakah berita ini sesuai dikongsi ke Facebook dengan hook gaya clickbait):
- true HANYA jika cerita ada unsur yang buat orang ingin tahu: kisah artis/selebriti/tokoh, drama keluarga atau rumah tangga, pendedahan, penjelasan selepas dikecam, kisah viral netizen, kejutan, kisah manusia yang menyentuh emosi.
- false untuk berita yang tiada unsur ingin tahu atau jawapannya sudah jelas dalam tajuk: pengumuman kerajaan/dasar, statistik, ekonomi dan harga, keputusan sukan, cuaca dan banjir, promosi/diskaun, berita luar negara biasa.
- false juga jika hook clickbait akan jadi tidak sensitif: kematian atau kecederaan orang biasa, mangsa kanak-kanak, jenayah seksual, bunuh diri, nahas dengan korban.

BAHAN SUMBER (${sourceName}):
Tajuk asal: ${title}
${text.slice(0, 12000)}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`;
  let last = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.9, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (res.status === 429 || res.status >= 500) {
      const body = await res.text();
      last = `${res.status}: ${body.slice(0, 400)}`;
      // Kuota harian habis — tiada guna tunggu, berhenti untuk pusingan ini
      if (res.status === 429 && /per ?day|PerDay|daily/i.test(body)) {
        const err = new Error(`Kuota harian Gemini habis. ${last}`); err.fatal = true; throw err;
      }
      // Ikut masa tunggu yang Google cadangkan (retryDelay), atau 30s/60s/90s
      const m = body.match(/"retryDelay":\s*"(\d+)s"/);
      await sleep(m ? (Number(m[1]) + 2) * 1000 : 30000 * attempt);
      continue;
    }
    if (!res.ok) {
      const err = new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
      err.fatal = true; // kunci/model salah — tiada guna cuba artikel lain
      throw err;
    }
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
    const json = JSON.parse(raw.replace(/^```json\s*|```$/g, '').trim());
    if (!json.title || !json.content_html) throw new Error('Jawapan Gemini tidak lengkap');
    return json;
  }
  const err = new Error(`Gemini gagal selepas 4 cubaan — ${last}`);
  if (last.startsWith('429')) err.fatal = true; // had kuota: hentikan pusingan, cuba lagi 2 jam lagi
  throw err;
}

// ---------- Muat naik gambar ----------
// Utama: imgbb. Kalau imgbb kena had (rate limit), pusingan ini tukar ke Supabase Storage
// (gambar dikecilkan dulu supaya jimat ruang & bandwidth).
let imgbbBlocked = false;
let bucketReady = false;
const RATE_LIMIT = /rate limit|too many|quota/i;

async function downloadImage(imageUrl) {
  const r = await fetch(imageUrl, { headers: { 'User-Agent': UA, Referer: new URL(imageUrl).origin }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Gambar HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 2000) throw new Error('Gambar terlalu kecil/rosak');
  return buf;
}

async function imgbbUpload(image, name) {
  const form = new FormData();
  form.append('key', IMGBB_KEY);
  form.append('image', image);
  form.append('name', name.slice(0, 60));
  const res = await fetch('https://api.imgbb.com/1/upload', { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  const j = await res.json().catch(() => ({}));
  if (!j.success) {
    const msg = j?.error?.message || `imgbb HTTP ${res.status}`;
    const err = new Error(msg);
    if (res.status === 429 || RATE_LIMIT.test(msg)) err.rateLimited = true;
    throw err;
  }
  const https = (u) => (u || '').replace(/^http:\/\//, 'https://');
  return { url: https(j.data.image?.url || j.data.url), thumb: https(j.data.medium?.url || j.data.thumb?.url || j.data.url), width: Number(j.data.width) || 0, height: Number(j.data.height) || 0 };
}

async function supabaseUpload(buf, name) {
  if (!bucketReady) {
    // Cipta bucket awam "images" kali pertama (abaikan jika sudah wujud)
    await db.storage.createBucket('images', { public: true }).catch(() => {});
    bucketReady = true;
  }
  let out;
  try {
    const sharp = (await import('sharp')).default;
    out = await sharp(buf).rotate().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 72 }).toBuffer({ resolveWithObject: true });
  } catch {
    out = { data: buf, info: { width: 0, height: 0 } }; // sharp tiada — simpan fail asal
  }
  const isWebp = out.info.width > 0;
  const path = `${new Date().toISOString().slice(0, 7)}/${name.slice(0, 60)}-${Date.now().toString(36)}${isWebp ? '.webp' : ''}`;
  const { error } = await db.storage.from('images').upload(path, out.data, { contentType: isWebp ? 'image/webp' : 'image/jpeg', cacheControl: '31536000', upsert: true });
  if (error) throw new Error(`Supabase Storage: ${error.message}`);
  const { data } = db.storage.from('images').getPublicUrl(path);
  return { url: data.publicUrl, thumb: data.publicUrl, width: out.info.width, height: out.info.height };
}

async function uploadImage(imageUrl, name) {
  let buf = null;
  if (!imgbbBlocked) {
    try {
      return await imgbbUpload(imageUrl, name); // imgbb boleh terima URL terus
    } catch (e) {
      if (e.rateLimited) { imgbbBlocked = true; console.log('imgbb kena had — guna Supabase Storage untuk pusingan ini'); }
      else {
        // sesetengah laman sekat imgbb; muat turun dulu dan hantar base64
        buf = await downloadImage(imageUrl);
        try { return await imgbbUpload(buf.toString('base64'), name); }
        catch (e2) { if (e2.rateLimited) imgbbBlocked = true; else throw e2; }
      }
    }
  }
  return supabaseUpload(buf || await downloadImage(imageUrl), name);
}

// Cuba semula gambar untuk artikel baru-baru ini yang terbit tanpa gambar
async function repairMissingImages(limit = 8) {
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const { data: posts } = await db.from('posts').select('id, slug, source_url, source_name')
    .is('image_url', null).not('source_url', 'is', null).gte('created_at', since)
    .order('created_at', { ascending: false }).limit(limit);
  let fixed = 0;
  for (const p of posts || []) {
    try {
      const art = await fetchArticle(p.source_url);
      if (!art.image) continue;
      const img = await uploadImage(new URL(art.image, p.source_url).href, p.slug);
      await db.from('posts').update({ image_url: img.url, image_thumb: img.thumb, image_credit: p.source_name }).eq('id', p.id);
      fixed++;
    } catch { /* cuba lagi pusingan seterusnya */ }
  }
  if (fixed) await log('ok', `Gambar dipulihkan untuk ${fixed} artikel lama yang terbit tanpa gambar.`, 'Sistem');
  return fixed;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Pengesan cerita serupa (tajuk hampir sama) ----------
const STOP = new Set(('di ke dan yang untuk dari daripada pada ini itu dengan selepas kerana akan telah sudah tidak tak ada dalam oleh bagi atau juga lebih ia mereka kita kami anda saya dia beliau jadi buat kata bila apa siapa mana macam tu ni lagi masih baru hari semalam esok kini cuba boleh perlu mahu nak the a an of to in on for and is are was').split(' '));
const SIM_THRESHOLD = Number(env('DUP_THRESHOLD') || '0.5');
const SIM_DAYS = Number(env('DUP_DAYS') || '3');

function words(title) {
  return new Set(String(title || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((w) => w && !STOP.has(w) && (w.length > 2 || /\d/.test(w)))
    .map((w) => w.replace(/(nya|lah|kah)$/, ''))); // buang akhiran biasa: "polisnya" = "polis"
}

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  const jaccard = common / (a.size + b.size - common);
  const overlap = common / Math.min(a.size, b.size);
  // Tajuk pendek yang hampir semua perkataannya ada dalam tajuk lain juga dikira serupa
  return Math.max(jaccard, Math.min(a.size, b.size) >= 4 ? overlap * 0.8 : 0);
}

let recentTitles = []; // [{ words, label }]

async function loadRecentTitles() {
  const since = new Date(Date.now() - SIM_DAYS * 86400000).toISOString();
  let { data, error } = await db.from('posts').select('title, source_title').gte('created_at', since).limit(1000);
  if (error) ({ data } = await db.from('posts').select('title').gte('created_at', since).limit(1000)); // lajur source_title belum wujud
  recentTitles = [];
  for (const p of data || []) {
    if (p.source_title) recentTitles.push({ words: words(p.source_title), label: p.source_title });
    recentTitles.push({ words: words(p.title), label: p.title });
  }
}

function findSimilar(title) {
  const w = words(title);
  let best = null;
  for (const r of recentTitles) {
    const s = similarity(w, r.words);
    if (s >= SIM_THRESHOLD && (!best || s > best.s)) best = { s, label: r.label };
  }
  return best;
}

async function processItem(item, source, categories, extra) {
  const link = item.link?.trim();
  if (!link) return 'skip';
  const { data: exists } = await db.from('posts').select('id').eq('source_url', link).maybeSingle();
  if (exists) return 'seen';

  // Langkau kalau cerita yang sama (dari sumber lain) sudah diterbitkan dalam beberapa hari lepas
  const dup = findSimilar(item.title);
  if (dup) {
    await log('skip', `Cerita serupa sudah ada (${Math.round(dup.s * 100)}%): "${item.title}" ≈ "${dup.label}"`, source.name);
    return 'dup';
  }

  const art = await fetchArticle(link);
  // Pilih teks terpanjang: halaman artikel atau kandungan yang disediakan dalam RSS
  const feedText = clean(item['content:encoded'] || item.content || item.contentSnippet || '');
  const text = art.text.length >= feedText.length ? art.text : feedText;
  if (text.length < 400) return 'short';

  const ai = await rewriteWithGemini({
    title: art.title || item.title || '', text, sourceName: source.name,
    categories: categories.map((c) => c.name), extra,
  });

  let image = null;
  const imgSrc = art.image || item.enclosure?.url;
  if (imgSrc) {
    try { image = await uploadImage(new URL(imgSrc, link).href, slugify(ai.title)); }
    catch (e) { await log('error', `Gambar gagal (${e.message}) — terbit tanpa gambar`, source.name); }
  }

  // Gambar di tengah artikel (maks INLINE_IMAGES). Dilangkau bila imgbb kena had,
  // supaya ruang Supabase Storage hanya digunakan untuk gambar utama.
  const figures = [];
  let tries = 0;
  for (const im of art.inlineImages || []) {
    if (figures.length >= INLINE_IMAGES || imgbbBlocked || tries >= INLINE_IMAGES + 1) break;
    tries++;
    try {
      const up = await imgbbUpload(im.src, `${slugify(ai.title)}-${figures.length + 2}`);
      if (up.width && up.width < 300) continue; // rupanya gambar kecil
      const alt = esc(im.alt || ai.title);
      figures.push(`<figure><img src="${esc(up.url)}" alt="${alt}"${up.width ? ` width="${up.width}" height="${up.height}"` : ''} loading="lazy" /></figure>`);
    } catch (e) { if (e.rateLimited) imgbbBlocked = true; /* abaikan gambar yang gagal */ }
  }
  const bodyHtml = insertInlineImages(String(ai.content_html || ''), figures);

  const cat = categories.find((c) => c.name.toLowerCase() === String(ai.category || '').toLowerCase());
  const slug = await uniqueSlug(slugify(ai.title));
  const credit = `<p class="sumber">Sumber: <a href="${esc(link)}" target="_blank" rel="nofollow noopener">${esc(source.name)}</a></p>`;

  const row = {
    title: ai.title.slice(0, 200),
    source_title: (item.title || art.title || '').slice(0, 300) || null,
    slug,
    excerpt: ai.excerpt?.slice(0, 300) || null,
    meta_description: ai.meta_description?.slice(0, 160) || null,
    content: `${bodyHtml}\n${credit}`,
    fb_hook: String(ai.fb_hook || '').replace(/\s+/g, ' ').trim().slice(0, 140) || null,
    fb_ok: ai.fb_ok === true || ai.fb_ok === 'true',
    image_url: image?.url || null,
    image_thumb: image?.thumb || null,
    image_credit: image ? source.name : null,
    source_url: link,
    source_name: source.name,
    category_id: cat?.id || source.category_id || null,
    tags: Array.isArray(ai.tags) ? ai.tags.slice(0, 6).map((t) => String(t).toLowerCase()) : [],
    status: 'published',
    auto: true,
    published_at: new Date().toISOString(),
  };
  let { data: post, error } = await db.from('posts').insert(row).select('id, slug').single();
  // Database lama tanpa lajur baru (source_title / fb_hook / fb_ok): buang lajur itu dan cuba lagi
  for (const col of ['source_title', 'fb_hook', 'fb_ok']) {
    if (error && error.message.includes(col)) {
      delete row[col];
      ({ data: post, error } = await db.from('posts').insert(row).select('id, slug').single());
    }
  }
  if (error) throw new Error(error.message);
  // Ingat tajuk ini supaya artikel seterusnya dalam pusingan yang sama juga disemak
  if (item.title) recentTitles.push({ words: words(item.title), label: item.title });
  recentTitles.push({ words: words(row.title), label: row.title });
  await log('ok', `Terbit: /${post.slug}`, source.name, post.id);
  return 'ok';
}

async function main() {
  const enabled = await getSetting('autopost_enabled', true);
  if (enabled === false) { console.log('Auto-post dimatikan di admin.'); return; }
  const extra = await getSetting('ai_extra_instructions', '');

  const { data: categories } = await db.from('categories').select('id, name, slug');
  const { data: sources } = await db.from('sources').select('*').eq('active', true);
  if (!sources?.length) { console.log('Tiada sumber aktif.'); return; }
  await loadRecentTitles();
  let repaired = 0;
  try { repaired = await repairMissingImages(); } catch (e) { console.warn('Pulih gambar gagal:', e.message); }

  let published = 0;
  for (const source of sources) {
    let feed;
    try { feed = await parser.parseURL(source.feed_url); }
    catch (e) { await log('error', `RSS gagal: ${e.message}`, source.name); continue; }

    let done = 0, short = 0;
    for (const item of feed.items.slice(0, 15)) {
      if (done >= source.max_per_run) break;
      try {
        const r = await processItem(item, source, categories || [], extra);
        if (r === 'ok') { done++; published++; await sleep(DELAY_MS); }
        if (r === 'short') short++;
      } catch (e) {
        if (e.fatal) { await log('error', `Berhenti: ${e.message}`, source.name); throw e; }
        // Laman menolak akses automatik (403/401/429): hormati & berhenti untuk sumber ini
        if (/HTTP (401|403|429)/.test(e.message)) {
          await log('error', `${source.name} menyekat akses automatik (${e.message}). Sumber ini dilangkau — pertimbangkan untuk nyahaktifkan di menu Sumber.`, source.name);
          break;
        }
        await log('error', `${e.message} — ${item.link}`, source.name);
      }
    }
    if (short && !done) await log('skip', `${short} artikel dilangkau kerana teks terlalu pendek untuk ditulis semula.`, source.name);
    await db.from('sources').update({ last_run_at: new Date().toISOString() }).eq('id', source.id);
  }

  console.log(`Selesai. ${published} artikel diterbitkan.`);
  if ((published || repaired) && SITE_URL && REVALIDATE_SECRET) {
    try {
      await fetch(`${SITE_URL}/api/revalidate?secret=${encodeURIComponent(REVALIDATE_SECRET)}`, { method: 'POST' });
    } catch (e) { console.warn('Revalidate gagal:', e.message); }
  }
}

main().catch(async (e) => { console.error(e); await log('error', `Run gagal: ${e.message}`); process.exit(1); });
