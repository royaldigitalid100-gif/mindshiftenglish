// Menyimpan aplikasi di perangkat supaya tetap terbuka saat sinyal buruk atau tanpa internet.
// Versi terbaru dari internet selalu didahulukan. Salinan di perangkat dipakai kalau internet lambat atau mati,
// jadi setelah mengunggah index.html baru, berkas ini tidak perlu diubah.
const APLIKASI = 'mindshift-app-1', AUDIO = 'mindshift-audio';
const TUNGGU = 4000; // milidetik sebelum memakai salinan di perangkat
let lambatSampai = 0; // sesudah satu berkas lambat, berkas lain langsung memakai salinan selama 30 detik
const DASAR = new URL('./', self.location).href;
const BERKAS = ['index.html', 'readingChallenges.data.js', 'manifest.webmanifest', 'Logo%20MindShift.png', 'privacy.html',
  'ikon/ikon-192.png', 'ikon/ikon-512.png', 'ikon/apple-touch-icon.png', 'ikon/ttd-gelap.png', 'ikon/ttd-terang.png'];
const LUAR = [
  'https://www.gstatic.com/firebasejs/13.5.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/13.5.0/firebase-auth-compat.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const simpan = await caches.open(APLIKASI);
    // Berkas yang belum diunggah tidak boleh menggagalkan semuanya. Hanya index.html yang wajib ada.
    await Promise.allSettled([...BERKAS.slice(1).map((b) => DASAR + b), ...LUAR].map((a) => simpan.add(new Request(a, { cache: 'no-cache' }))));
    await simpan.add(new Request(DASAR + 'index.html', { cache: 'no-cache' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const nama of await caches.keys()) if (/^mindshift-app-/.test(nama) && nama !== APLIKASI) await caches.delete(nama);
    await self.clients.claim();
  })());
});

// Internet dulu. Kalau lebih dari 4 detik atau gagal, pakai salinan, sambil tetap memperbarui salinannya.
async function internetDulu(event, alamat) {
  const simpan = await caches.open(APLIKASI);
  const ambil = fetch(alamat, { cache: 'no-cache' }).then(async (jawaban) => {
    if (jawaban.ok) await simpan.put(alamat, jawaban.clone());
    return jawaban;
  });
  event.waitUntil(ambil.catch(() => {}));
  const salinan = await simpan.match(alamat);
  if (!salinan) return ambil;
  const lambat = new Promise((lanjut) => setTimeout(lanjut, Date.now() < lambatSampai ? 0 : TUNGGU, 'lambat'));
  const jawaban = await Promise.race([ambil.catch(() => null), lambat]);
  if (jawaban === 'lambat' && Date.now() >= lambatSampai) lambatSampai = Date.now() + 30000;
  return jawaban && jawaban.ok ? jawaban : salinan;
}

async function salinanDulu(event, permintaan, perbarui) {
  const simpan = await caches.open(APLIKASI), alamat = permintaan.url, salinan = await simpan.match(alamat);
  const ambil = () => fetch(alamat, { mode: 'cors', credentials: 'omit' }).then(async (jawaban) => {
    if (jawaban.ok) await simpan.put(alamat, jawaban.clone());
    return jawaban;
  });
  if (!salinan) return ambil().catch(() => fetch(permintaan));
  if (perbarui) event.waitUntil(ambil().catch(() => {}));
  return salinan;
}

// Pemutar audio meminta potongan berkas, jadi salinannya dipotong sesuai permintaan.
async function audio(permintaan) {
  const salinan = await (await caches.open(AUDIO)).match(permintaan.url);
  if (!salinan) return fetch(permintaan);
  const potong = /^bytes=(\d+)-(\d*)$/.exec(permintaan.headers.get('range') || '');
  if (!potong) return salinan;
  const isi = await salinan.blob(), awal = Number(potong[1]), akhir = Math.min(potong[2] ? Number(potong[2]) : isi.size - 1, isi.size - 1);
  if (awal > akhir) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${isi.size}` } });
  return new Response(isi.slice(awal, akhir + 1), {
    status: 206,
    headers: { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': String(akhir - awal + 1), 'Content-Range': `bytes ${awal}-${akhir}/${isi.size}` }
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const alamat = new URL(request.url);
  if (alamat.href.startsWith(DASAR)) {
    const jalur = alamat.href.slice(DASAR.length).split(/[?#]/)[0];
    if (/^audio\/day-\d+\.mp3$/.test(jalur)) event.respondWith(audio(request));
    else if (jalur === '' || jalur === 'index.html') event.respondWith(internetDulu(event, DASAR + 'index.html'));
    else if (/^(readingChallenges\.data\.js|manifest\.webmanifest|privacy\.html)$/.test(jalur)) event.respondWith(internetDulu(event, DASAR + jalur));
    else if (/^(ikon\/|Logo)/.test(jalur)) event.respondWith(salinanDulu(event, request, true));
    return; // verify.html dan halaman lain selalu langsung dari internet
  }
  if (LUAR.includes(alamat.href) || alamat.hostname === 'fonts.gstatic.com') event.respondWith(salinanDulu(event, request, false));
  else if (alamat.hostname === 'fonts.googleapis.com') event.respondWith(salinanDulu(event, request, true));
});
