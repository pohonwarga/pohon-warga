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
const JOBS = { TOMBAK: ['🛡️', '🗡️'], PEMANAH: ['🏹', '🎯'], PENYIHIR: ['🔮', '✨'] };
function detectTeam(t) { const m = String(t).match(/\b(biru|blue)\b|\b(merah|red)\b/i); return m ? (m[1] ? 'BIRU' : 'MERAH') : null; }
function detectJob(t) {
  const m = String(t).match(/\b(tombak|spear|knight|ksatria|pedang|swordman|swordsman|prajurit)\b|\b(pemanah|panah|archer|ranger|r[ae]ng+[ae]r)\b|\b(penyihir|sihir|mage|meteor|wizard)\b/i);
  return m ? (m[1] ? 'TOMBAK' : m[2] ? 'PEMANAH' : 'PENYIHIR') : null;
}
// Perintah = sisa komentar setelah kata tim/job dibuang (mis. "ledakkan kastil!").
function detectOrder(t) {
  const r = String(t).replace(/\b(biru|blue|merah|red|tombak|spear|knight|ksatria|pedang|swordman|swordsman|prajurit|pemanah|archer|ranger|r[ae]ng+[ae]r|penyihir|mage|wizard)\b/ig, '').replace(/[-:,.!@#]+|\p{Extended_Pictographic}\uFE0F?/gu, ' ').replace(/\s+/g, ' ').trim();
  return r.split(' ').length >= 2 ? r : '';
}
const GENERIC_EMO = ['⚔️', '🔥', '🙌', '😄', '💪', '😎', '🫡', '👏'];

// Template. {u} username, {t} tim, {j} job, {o} perintah, {e} emoji job/komentar, {w} info perang. Dipilih deterministik dari id komentar.
// Gaya: santai seperti admin manusia, "aku", banyak emoji, tidak seragam (hindari kata "dicatat/tercatat" berulang).
const T_FULL = [
  '@{u} gaskeun 🔥 {j} tim {t}! {e}⚔️ sampai ketemu di medan perang',
  '@{u} {t} {j} ya, siap! {e}😎 awas musuhnya',
  '@{u} wihh {j} {t} 🔥🔥 mantap {e}',
  '@{u} masuk bang 🙌 {t} + {j} {e} jangan kabur pas perang ya 😆',
  '@{u} {e} oke oke, {j} dari {t} ✌️ nama kamu bakal nongol di perang nih 👀',
  '@{u} sip 😤 {j} {t} udah aku masukin {e} ajak temen juga dong biar {t} makin rame 🔥',
  '@{u} {t} {j}! 💪 {e} semoga kebagian momen di video ya 🎬',
  '@{u} mantul 🔥 {j} tim {t}, {e} ditunggu aksinya 👏',
  '@{u} {e} nah ini baru pahlawan 😄 {t} {j} aman ✅',
  '@{u} otw jadi {j} {t} 🫡 {e} semangat bang 🔥',
];
const T_ORDER = [
  '@{u} wkwk "{o}" 😂 {e} aku masukin ya, {t} {j} 🔥 kita lihat jadi atau nggak',
  '@{u} perintahnya gila sih 🤩 "{o}" {e} semoga kepilih tampil di video 🎬',
  '@{u} "{o}" ya? 👀 {e} siap, {j} {t} udah masuk. ajak temen like komenmu biar naik 🔥',
  '@{u} {e} oke "{o}" 😤 {t} {j} aman ✅ tunggu aja aksinya',
  '@{u} wihh {t} {j} bawa perintah "{o}" {e}🔥 gass',
  '@{u} gila idenya 😆 "{o}" {e} aku simpen ya, siapa tau muncul di perang 💥',
];
const T_TEAM = [
  '@{u} {t} ya! {e} sekalian pilih job dong 😄 tombak, pemanah, atau penyihir? kalau nggak ntar aku acak 🎲',
  '@{u} welcome ke tim {t} 🙌 {e} mau jadi apa nih? tombak 🛡️ / pemanah 🏹 / penyihir 🔮',
  '@{u} sip {t} 😎 tinggal pilih job: tombak, pemanah, atau penyihir {e}',
  '@{u} {t}! 🔥 {e} jobnya apa? komen lagi aja ya, kalau nggak aku acak 😆',
  '@{u} masuk {t} {e} tinggal tambah job-nya, tombak / pemanah / penyihir 🤔',
];
const T_JOB = [
  '@{u} {j} {e} keren! 🔥 tim-nya mana, biru atau merah? 🔵🔴',
  '@{u} mau jadi {j} ya {e} 😎 tinggal pilih tim: biru 🔵 atau merah 🔴',
  '@{u} {j} {e} oke banget 👌 tapi tim-nya belum, biru atau merah?',
  '@{u} wih {j} 🔥 {e} kamu di tim biru 🔵 apa merah 🔴?',
  '@{u} {e} {j} siap! 😤 tambahin timnya ya, biru atau merah',
];
const T_SPECIAL = [
  '@{u} wkwk ide liar 😆 {e} tapi musim ini baru ada 3 job: tombak, pemanah, penyihir. yang spesial nyusul nanti 👀',
  '@{u} {e} seru sih itu 🤩 sayangnya belum bisa dulu, pilih 1 dari 3 job dulu ya 🛡️🏹🔮',
  '@{u} belum bisa jadi itu bang 😅 {e} sementara pilih tombak, pemanah, atau penyihir dulu ya, yang spesial nyusul 🔥',
];
const T_SKILL = [
  '@{u} skillnya keluar pas perang 💥 {e} komen yang like-nya paling banyak bisa tampil jadi kartu skill 🔥',
  '@{u} sabar bang 😆 {e} skill dipake pas perang mulai. ajak temen like komenmu ya 👍',
  '@{u} {e} bagus tuh ide skillnya 👀 tulis lengkap ya: tim + job + mau ngapain 💥',
  '@{u} {e} komenmu udah aku baca 😎 makin banyak like, makin gede peluang tampil di video 🎬',
];
const T_WHEN = [
  '@{u} {w} {e}🔥 follow dulu biar namamu ikut 😉',
  '@{u} {w} ⚔️ jangan sampai ketinggalan ya {e}',
  '@{u} catat ya 📅 {w} {e} abis itu tiap selasa, rabu, jumat jam 18.30 🔥',
  '@{u} {w} 🙌 siap-siap {e}',
];
const T_LEADER = [
  '@{u} Leader itu komen dengan like terbanyak di tiap tim 👑 dapet mahkota + jurus khusus, dan direset tiap perang {e}',
  '@{u} kursi Leader lagi kosong lho 👑👀 komen tim + pesan perang, terus kumpulin like! {e}',
  '@{u} {e} like terbanyak = Leader 👑 jadi ajak temen like komenmu sebelum perang mulai 🔥',
  '@{u} mahkotanya direbut ulang tiap perang 👑 siapa tau kamu {e}😄',
];
const T_FOLLOW = [
  '@{u} udah follow? berarti kamu udah ikut perang 🙌 {e} namamu bisa nongol di atas kepala prajurit 👀',
  '@{u} {e} follow aja udah masuk pasukan lho 😎 kalau mau jadi pahlawan komen biru/merah + job ya 🔥',
  '@{u} mantap 🔥 follow = otomatis ikut perang {e} mau naik level? komen tim + job 💪',
];
const T_TAG = [
  '@{u} coba pause videonya 👀 nama follower ada di atas kepala prajurit {e}',
  '@{u} cari pelan-pelan ya 😄 {e} atau lihat bagian terima kasih di akhir video 🙏',
  '@{u} kalau udah follow, namamu ada di pasukan kok 🙌 {e} coba pause pas barisan lewat 👀',
];
const T_NOWAR = [
  '@{u} sabar bang 😆 {e} {w}, ini masih persiapan 🔥',
  '@{u} belum mulai wkwk 😅 {w} {e} tungguin ya ⚔️',
];
const T_SORRY = [
  '@{u} eh maaf ya, bukan sengaja nyuekin 🥺 sekarang udah aku baca kok 🙏',
  '@{u} waduh sorry kelewat 😅🙏 komenmu udah kebaca sekarang',
  '@{u} aduh maaf bang 🥺 komennya banyak banget yang masuk, sekarang udah dibaca ✅',
];
const T_THANKS = [
  '@{u} sama-sama bang 🙌 {e}',
  '@{u} {e} siap 😄 sampai ketemu di perang ⚔️',
  '@{u} sama-sama! 🔥 ajak temen follow juga ya {e}',
  '@{u} 😆🙏 {e}',
];
const T_ELSE = [
  '@{u} makasih udah mampir {e} 🙌 kalau mau ikut, komen biru atau merah ya 🔵🔴',
  '@{u} halo! {e} 😄 mau ikut perang? follow terus komen tim + job-mu 🔥',
  '@{u} {e} seru kan? 😎 pilih tim dulu dong, biru 🔵 atau merah 🔴?',
  '@{u} wihh {e}🔥 komen tim + job biar kamu masuk pasukan ⚔️',
  '@{u} {e} makasih ya 🙏 ayo gabung, biru atau merah? 😆',
];
const CTAS = [
  ' komen biru atau merah juga ya ⚔️',
  ' jangan lupa komen tim + job-mu 🔥',
  ' follow biar namamu ikut perang 🙌',
];

// Variasi kecil supaya tidak terasa mesin (deterministik dari id): kadang huruf kecil di awal, kadang tanpa emoji akhir, kadang huruf dipanjangin.
function humanize(t, h) {
  const m = (h >>> 11) % 9;
  if (m === 0) t = t.replace(/\s*(\p{Extended_Pictographic}\uFE0F?\s*)+$/u, '');
  else if (m === 1) t = t.replace(/ ya\b/, ' yaa');
  else if (m === 2) t = t.replace(/ banget/, ' bangett');
  else if (m === 3) t = t.replace(/(@\S+ )([A-Z])/, (x, a, b) => a + b.toLowerCase());
  else if (m === 4) t = t.replace(/\bsih\b/, 'siih');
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
  let out = pick(list, h).replace('{u}', c.username).replace(/\{t\}/g, team ? team.toLowerCase() : '').replace(/\{j\}/g, job ? job.toLowerCase() : '').replace('{o}', order.length > 40 ? order.slice(0, 40) : order).replace(/\{e\}/g, e).replace('{w}', WAR_INFO);
  if ([T_THANKS, T_SORRY].includes(list) && (h >>> 5) % 3 === 0) out += (/[.!?\p{Extended_Pictographic}]\uFE0F?$/u.test(out) ? '' : '.') + pick(CTAS, h >>> 7);
  out = out.replace(/\s{2,}/g, ' ').replace(/\.\./g, '.').replace(/([\p{Extended_Pictographic}][\uFE0F]?) (?![🔵🔴])([\p{Extended_Pictographic}][\uFE0F]?)(?= |$)/gu, '$1');
  return humanize(out, h);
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
