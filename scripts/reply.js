// Balas komentar Instagram @perangwarga otomatis dengan template tetap (tanpa AI, tanpa kuota Claude).
// Pakai: node scripts/reply.js [--dry] [--max 30]
//   --dry : hanya mencetak balasan yang AKAN dikirim, tidak mengirim apa pun
// Env: IG_TOKEN, IG_USER_ID (opsional IG_API_HOST, REPLY_SINCE, DAILY_REPLY_MAX)
// Aturan permainan mengikuti doc "Game perang: konsep lengkap" + "Rencana Day 1":
//   komen TIM (BIRU/MERAH) + JOB (TOMBAK/PEMANAH/PENYIHIR) + perintah = jadi pahlawan; follow = otomatis ikut;
//   like terbanyak per tim = Leader (direset tiap perang); perang Selasa, Rabu, Jumat 18.30 WIB.
// Catatan: id komentar yang sudah dibalas disimpan di site/data/replied.json supaya tidak dobel.
const fs = require('fs'), path = require('path');
const BASE = `https://${process.env.IG_API_HOST || 'graph.facebook.com'}/v21.0`;
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'site', 'data');
const FILE = path.join(DATA, 'replied.json');
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const MAX = parseInt((args[args.indexOf('--max') + 1]) || '30', 10) || 30;
// Batas balasan per hari (tanggal WIB). Bisa diubah lewat env DAILY_REPLY_MAX.
const DAILY_MAX = parseInt(process.env.DAILY_REPLY_MAX || '50', 10) || 50;
const todayWIB = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hashStr = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

// Hanya balas komentar di post yang terbit SETELAH waktu ini (post Pohon Warga lama tidak disentuh).
const SINCE = Date.parse(process.env.REPLY_SINCE || '2026-12-17T10:00:00+07:00');
const WAR_INFO = process.env.WAR_INFO || 'Perang #1 Selasa 22 Des jam 18.30 WIB';
const pick = (arr, h) => arr[h % arr.length];
const TEAMS = { BIRU: '🔵', MERAH: '🔴' };
const JOBS = { TOMBAK: ['🛡️', '⚔️'], PEMANAH: ['🏹', '🎯'], PENYIHIR: ['🔮', '✨'] };
function detectTeam(t) { const m = String(t).match(/\b(biru|blue)\b|\b(merah|red)\b/i); return m ? (m[1] ? 'BIRU' : 'MERAH') : null; }
function detectJob(t) {
  const m = String(t).match(/\b(tombak|spear|knight|ksatria|pedang|swordman|swordsman|prajurit)\b|\b(pemanah|panah|archer|ranger|r[ae]ng+[ae]r)\b|\b(penyihir|sihir|mage|meteor|wizard)\b/i);
  return m ? (m[1] ? 'TOMBAK' : m[2] ? 'PEMANAH' : 'PENYIHIR') : null;
}
// Perintah = sisa komentar setelah kata tim/job dibuang (mis. "ledakkan kastil!").
function detectOrder(t) {
  const r = String(t).replace(/\b(biru|blue|merah|red|tombak|spear|knight|ksatria|pedang|swordman|swordsman|prajurit|pemanah|panah|archer|ranger|r[ae]ng+[ae]r|penyihir|sihir|mage|wizard)\b/ig, '').replace(/[-:,.!@#]+|\p{Extended_Pictographic}\uFE0F?/gu, ' ').replace(/\s+/g, ' ').trim();
  return r.split(' ').length >= 2 ? r : '';
}
const GENERIC_EMO = ['⚔️', '🔥', '🙌', '😄', '💪'];

// Template. {u} username, {t} tim, {j} job, {o} perintah, {e} emoji. Dipilih deterministik dari id komentar.
const T_FULL = [        // tim + job (+ perintah)
  '@{u} sip, kamu masuk tim {t} jadi {j} {e} dicatat ya',
  '@{u} {t} {j}, tercatat! {e} sampai ketemu di perang',
  '@{u} siap {e} {j} tim {t} udah saya catat',
  '@{u} oke, {t} {j} masuk daftar pahlawan {e} makasih ya',
  '@{u} {e} dicatat: {t} + {j}. siapin namamu, bisa nongol di video perang',
  '@{u} mantap, {j} dari tim {t} {e} saya catat',
  '@{u} {t} {j} ya? udah saya catat {e} ajak temanmu gabung tim yang sama',
  '@{u} gas {e} {j} {t} tercatat',
];
const T_ORDER = [       // tim + job + perintah
  '@{u} {t} {j} dengan perintah "{o}" {e} dicatat ya, kita lihat nanti di perang',
  '@{u} perintahmu "{o}" saya catat {e} semoga kebagian momen di video',
  '@{u} {e} "{o}" ya? tercatat, kamu masuk {t} sebagai {j}',
  '@{u} siap, {t} {j}: "{o}" {e} like terbanyak bisa tampil jadi kartu skill',
  '@{u} wah perintahnya seru {e} saya catat, {t} {j}',
];
const T_TEAM = [        // tim saja, belum pilih job
  '@{u} sip, masuk tim {t} {e} mau jadi apa? tambah TOMBAK, PEMANAH, atau PENYIHIR. kalau nggak, diacak',
  '@{u} tim {t} tercatat {e} sekalian pilih job ya: TOMBAK / PEMANAH / PENYIHIR',
  '@{u} {t}! {e} kalau mau pilih job tinggal komen lagi: TOMBAK, PEMANAH, atau PENYIHIR',
  '@{u} oke {t} {e} job-nya mau apa? kalau nggak dipilih, saya acak',
  '@{u} masuk {t} ya {e} tambah job-nya juga kalau mau: TOMBAK, PEMANAH, PENYIHIR',
];
const T_JOB = [         // job saja, belum pilih tim
  '@{u} {j} {e} oke! tim-nya mana, BIRU atau MERAH?',
  '@{u} mau jadi {j} ya {e} tinggal tambah tim: BIRU atau MERAH',
  '@{u} {j} tercatat {e} tapi tim-nya belum, BIRU atau MERAH?',
  '@{u} sip {j} {e} komen lagi ya, kamu di BIRU atau MERAH?',
];
const T_SPECIAL = [     // minta jadi naga/golem/karakter khusus/skill khusus
  '@{u} idenya keren {e} tapi musim ini job-nya baru 3: TOMBAK, PEMANAH, PENYIHIR. karakter spesial nanti jadi hadiah',
  '@{u} {e} belum bisa jadi itu, saya catat dulu ya. sementara pilih TOMBAK, PEMANAH, atau PENYIHIR',
  '@{u} wah ambisius {e} untuk sekarang pilih salah satu dari 3 job dulu ya, yang spesial menyusul',
];
const T_SKILL = [       // "mana skill ku", "mau skill X"
  '@{u} skill muncul pas perang {e} tulis perintah lengkap: tim + job + mau ngapain, siapa tau kepilih tampil di video',
  '@{u} sabar ya {e} skill dipakai pas perang dimulai. komenmu sudah saya baca',
  '@{u} {e} komen dengan like terbanyak yang dapat momen skill di video. ajak teman like komenmu',
];
const T_WHEN = [        // kapan perang
  '@{u} {w} {e} follow dulu biar namamu ikut',
  '@{u} {w} ⚔️ jangan sampai kelewat',
  '@{u} {e} {w}. perang berikutnya tiap Selasa, Rabu, Jumat 18.30',
  '@{u} catat ya: {w} 📅',
];
const T_LEADER = [      // Leader, like, mahkota
  '@{u} Leader itu komen dengan like terbanyak di tiap tim {e} dapat mahkota dan jurus khusus, dan direset tiap perang',
  '@{u} kursi Leader kosong dan direset tiap perang 👑 komen tim + pesan perang, lalu kumpulin like',
  '@{u} {e} Leader = like terbanyak per tim. ajak teman like komenmu sebelum perang mulai',
  '@{u} mahkota Leader direbut ulang tiap perang 👑 siapa tahu kamu',
];
const T_FOLLOW = [      // "udah follow", follow = ikut
  '@{u} follow = otomatis masuk pasukan {e} namamu bisa muncul di atas kepala prajurit',
  '@{u} udah follow? berarti kamu sudah ikut perang {e} komen tim + job biar jadi pahlawan',
  '@{u} {e} follow sudah cukup buat ikut. kalau mau jadi pahlawan, komen BIRU/MERAH + job',
];
const T_TAG = [         // "namaku mana?"
  '@{u} coba pause videonya, nama follower ada di atas kepala prajurit 👀',
  '@{u} cari pelan-pelan ya {e} nama kamu kebaca nggak pas pasukannya kelihatan?',
  '@{u} kalau sudah follow, namamu ada di pasukan. coba cek di bagian terima kasih ya {e}',
];
const T_NOWAR = [       // "kok gak perang?"
  '@{u} sabar ya {e} {w}',
  '@{u} perangnya belum mulai {e} {w}, ini masih persiapan',
];
const T_SORRY = [
  '@{u} eh maaf ya, bukan dicuekin kok 🥺 komenmu sudah kebaca sekarang',
  '@{u} waduh sorry 🙏 kelewat tadi, sekarang udah saya baca',
  '@{u} maaf ya kalau sempat kelewat 😅 komenmu sudah dibaca',
];
const T_THANKS = [
  '@{u} sama-sama {e}',
  '@{u} {e} siap, sampai ketemu di perang',
  '@{u} sama-sama ya {e} jangan lupa ajak teman follow',
];
const T_ELSE = [        // sapaan, emoji, komentar umum
  '@{u} makasih udah mampir {e} komen BIRU atau MERAH biar namamu jadi pahlawan',
  '@{u} halo {e} kalau mau ikut: follow, lalu komen tim + job',
  '@{u} {e} makasih ya! pilih tim dulu: BIRU atau MERAH',
  '@{u} seru kan {e} komen tim + job kamu biar masuk pasukan',
];
const CTAS = [
  ' Komen BIRU atau MERAH ya ⚔️',
  ' Jangan lupa komen tim dan job-mu',
  ' Follow biar namamu ikut perang 🔥',
];

// Sentuhan kecil agar tidak seragam (deterministik dari id)
function humanize(t, h) {
  const m = (h >>> 11) % 8;
  if (m === 0) t = t.replace(/\s*(\p{Extended_Pictographic}\uFE0F?)+\s*$/u, '');
  else if (m === 1) t = t.replace(/!(?=\s|$)/, '');
  else if (m === 2) t = t.replace(/ ya\b/, ' yaa');
  return t;
}

function pickReply(c) {
  const text = String(c.text || ''), h = hashStr(c.id);
  const own = (text.match(/\p{Extended_Pictographic}/u) || [])[0];
  const team = detectTeam(text), job = detectJob(text), order = detectOrder(text);
  let list, e = own || pick(GENERIC_EMO, h >>> 3);
  if (/(ga|gak|nggak|tidak|ngga|belum)\s*(di\s*)?(anggap|notice|bales|balas|respon)|dicuekin|diabaikan|cuek/i.test(text)) list = T_SORRY;
  else if (team && job && order) list = T_ORDER;
  else if (team && job) list = T_FULL;
  else if (team) list = T_TEAM;
  else if (job && !/\b(skill|skil|mana)\b/i.test(text)) list = T_JOB;
  else if (/\b(naga|dragon|golem|monster|robot|raja|king|boss)\b/i.test(text)) list = T_SPECIAL;
  else if (/(ga|gak|gk|nggak|ngga|belum)\s*(ada\s*)?perang/i.test(text)) list = T_NOWAR;
  else if (/kapan.*(perang|war|mulai)|(perang|war).*kapan|tanggal berapa|hari apa|jam berapa/i.test(text)) list = T_WHEN;
  else if (/\b(skill|skil|jurus|kekuatan)\b|mana.*(ku|aku)\b/i.test(text)) list = T_SKILL;
  else if (/leader|mahkota|pemimpin|komandan|like\s*terbanyak|cara jadi/i.test(text)) list = T_LEADER;
  else if (/nama(ku|mu|\s*(saya|aku))?\b.*(mana|ada|muncul|kebaca|ketemu)|ketemu nama|atas kepala/i.test(text)) list = T_TAG;
  else if (/(udah|sudah|dah)\s*(follow|ikut)|follow\s*(nih|dong|ya)?\b|\bfollback\b/i.test(text)) list = T_FOLLOW;
  else if (/makasih|terima kasih|thanks|thx|tengkyu/i.test(text)) list = T_THANKS;
  else list = T_ELSE;
  if ((list === T_FULL || list === T_ORDER || list === T_JOB) && job) e = pick(JOBS[job], h >>> 3);
  let out = pick(list, h).replace('{u}', c.username).replace('{t}', team || '').replace('{j}', job || '').replace('{o}', order.length > 40 ? order.slice(0, 40) : order).replace('{e}', e).replace('{w}', WAR_INFO);
  if ([T_THANKS, T_SORRY].includes(list) && (h >>> 5) % 3 === 0) out += (/[.!?\p{Extended_Pictographic}]\uFE0F?$/u.test(out) ? '' : '.') + pick(CTAS, h >>> 7);
  return humanize(out.replace(/\s{2,}/g, ' ').replace(/\.\./g, '.'), h);
}

async function call(method, p, params = {}) {
  const url = new URL(BASE + p);
  const body = new URLSearchParams({ access_token: process.env.IG_TOKEN, ...params });
  let res;
  if (method === 'GET') { body.forEach((v, k) => url.searchParams.set(k, v)); res = await fetch(url); }
  else res = await fetch(url, { method, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) { const e = new Error(`${p}: ${j.error ? j.error.message : res.status}`); e.code = j.error && j.error.code; throw e; }
  return j;
}

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

async function main() {
  const token = process.env.IG_TOKEN, uid = process.env.IG_USER_ID;
  if (!token || !uid) throw new Error('IG_TOKEN / IG_USER_ID belum diisi');
  fs.mkdirSync(DATA, { recursive: true });
  const state = readJson(FILE, { ids: [] });
  const done = new Set(state.ids);
  const today = todayWIB();
  let countToday = state.day === today ? (state.count || 0) : 0;
  const quota = Math.max(0, DAILY_MAX - countToday);
  const me = (await call('GET', `/${uid}`, { fields: 'username' })).username;
  const media = await call('GET', `/${uid}/media`, { fields: 'id,timestamp', limit: 12 });
  media.data = (media.data || []).filter(m => Date.parse(m.timestamp) >= SINCE).slice(0, 4);   // hanya post baru Perang Warga
  if (!media.data.length) console.log('Belum ada post baru sejak ' + new Date(SINCE).toISOString() + ', tidak ada yang dibalas.');
  const todo = [];
  for (const m of media.data || []) {
    let r = await call('GET', `/${m.id}/comments`, { fields: 'id,text,username,timestamp,replies{username}', limit: 50 });
    for (let page = 0; r && page < 5; page++) {
      for (const c of r.data || []) {
        if (!c.id || !c.username || !c.text) continue;
        if (c.username.toLowerCase() === me.toLowerCase()) continue;       // komentar sendiri
        if (done.has(c.id)) continue;                                     // sudah dibalas oleh script
        const ownReply = ((c.replies && c.replies.data) || []).some(x => (x.username || '').toLowerCase() === me.toLowerCase());
        if (ownReply) { done.add(c.id); continue; }                       // sudah dibalas manual
        todo.push(c);
      }
      r = r.paging && r.paging.next ? await (await fetch(r.paging.next)).json() : null;
    }
  }
  todo.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
  console.log(`${todo.length} komentar belum dibalas (akan diproses maksimal ${Math.min(MAX, quota)}, sisa kuota hari ini ${quota}/${DAILY_MAX}).${DRY ? ' MODE DRY: tidak mengirim apa pun.' : ''}`);
  let sent = 0;
  for (const c of todo.slice(0, Math.min(MAX, quota))) {
    const msg = pickReply(c);
    if (DRY) { console.log(`- @${c.username}: "${c.text}"\n    -> ${msg}`); continue; }
    try {
      await call('POST', `/${c.id}/replies`, { message: msg });
      done.add(c.id); sent++; countToday++;
      console.log(`Dibalas @${c.username}`);
    } catch (e) {
      console.log(`Gagal membalas @${c.username}: ${e.message}`);
      if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) { console.log('Batas laju API tercapai, berhenti.'); break; }
      done.add(c.id); // jangan coba ulang komentar yang ditolak (mis. sudah dihapus)
    }
    await sleep(3000 + Math.floor(Math.random() * 7000));     // jeda acak 3-10 detik, seperti orang mengetik
  }
  if (!DRY) fs.writeFileSync(FILE, JSON.stringify({ ids: [...done].slice(-5000), day: today, count: countToday }));
  console.log(`Selesai. Terkirim: ${sent}.`);
}

if (require.main === module) main().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
module.exports = { pickReply, detectJob };
