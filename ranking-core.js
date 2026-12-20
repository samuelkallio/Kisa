// ranking-core.js – rankingin laskenta (ranking.html ja Kisan parisarjan pariehdotus, peli.html). Versio 1.11.0.
// Tavallinen skripti: kaikki on RankingCore-olion sisällä, jotta nimet (esc, encKey ...) eivät törmää kisa-core.js:n
// globaaleihin. ranking.html purkaa olion omiksi nimikseen. Testit lukevat RANKING-LOGIC-merkkien välisen osan.
const RankingCore = (() => {
    // ==== RANKING-LOGIC-START
    // Pysyvä ranking tapahtumien tuloksista (menetelmä D). Jokaisella pelaajalla on taso mu (Kisan yksiköt,
    // näytetään 1000 + 100 × mu) ja varmuus lambda. Tuonti kerrallaan: varmuus pienenee tauon mukaan, uudet
    // pelaajat saavat lähtöarvon tapahtuman rankatuista pelaajista, ja tasot sovitetaan samalla logistisella
    // mallilla kuin Kisan tapahtumataso (pistesuhde ~ joukkueiden tasojen erotus). Lähtöarvona on ranking-taso
    // ja painona pelaajan varmuus, joten rankatut pelaajat ankkuroivat asteikon eri tapahtumien välillä.
    // Ranking lasketaan aina kokonaan uudelleen tallennetuista tuonneista päivämääräjärjestyksessä.
    const RANK_DEFAULTS = {
      K: 0.35,            // sama kuin Kisan RATING_K
      tau2: 0.01,         // varmuuden heikkeneminen viikossa (varianssin lisäys)
      lambdaNew: 0.15,    // uuden pelaajan lähtövarmuus
      lambdaMax: 3,       // varmuuden katto: ranking liikkuu myös vakiopelaajalla
      levelWeight: 0.4,   // lopputasotuonnin paino (vrt. yksi erä ~0,09)
      duprWeight: 0.5,    // DUPR-tapahtuman paino, kun luotettavuus on 100 % (painona duprWeight × luotettavuus)
      placeGames: 4,      // sijoitustuonti vastaa pelaajalle noin tätä erämäärää
      provisional: 1.0,   // varmuus, jonka alla pelaaja on alustava
      inactiveDays: 183,  // passiivinen, jos ei pelannut näin moneen päivään
      seedC: 0.5          // aloituskenttien kvantiilikerroin (sama kuin Kisan SEED_PRIOR_C)
    };
    const RANK_FORMATS = { kisa: '3-erää', americano: 'Ameri', mexicano: 'Mexi', kunkku: 'King', parisarja: 'Parit' }; // pelimuotojen näyttönimet (Kisa 5.19.0)
    const RANK_SOURCES = { kisa: 'Amexi', mexi: 'Mexi', games: 'Erätulokset', levels: 'Lopputasot', placement: 'Sijoitus', dupr: 'DUPR' };
    const RANK_PLACE_HOW = { kisa: 'tapahtuman oma luokitus kuten Amexin loppusijoituksessa', mexi: 'tapahtuman erien perusteella laskettu luokitus', games: 'tapahtuman erien perusteella laskettu luokitus', levels: 'tuotu lopputaso', placement: 'tuotu loppusijoitus' };

    function rkParams(r) { return Object.assign({}, RANK_DEFAULTS, (r && r.params) || {}); }
    function rkLabel(mu) { return Math.round(1000 + 100 * (mu || 0)); }
    function esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    const FORBIDDEN_KEY_RE = /[%.$#\[\]\/\u0000-\u001f\u007f]/g;
    function encKey(s) { return String(s).replace(FORBIDDEN_KEY_RE, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')); }
    function decKey(s) { return String(s).replace(/%([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))); }

    // Firebase palauttaa taulukot joskus olioina: [indeksi, arvo] -parit numerojärjestyksessä, tyhjät pois
    function rkEntries(v) {
      if (Array.isArray(v)) return v.map((x, i) => [i, x]).filter(e => e[1] != null);
      if (v && typeof v === 'object') return Object.keys(v).filter(k => /^\d+$/.test(k)).sort((a, b) => a - b).map(k => [Number(k), v[k]]).filter(e => e[1] != null);
      return [];
    }
    function rkArr(v) { return rkEntries(v).map(e => e[1]); }
    // Tuonnin lähde näytettäväksi: Kisan pelimuodot näkyvät lähteen perässä ("Kisa · Mexi", "Kisa · 3-erää")
    function rkSourceLabel(imp) {
      const src = RANK_SOURCES[imp && imp.source] || (imp && imp.source) || '';
      const f = imp && imp.source === 'kisa' && imp.format ? RANK_FORMATS[imp.format] : '';
      return f ? src + ' · ' + f : src;
    }

    // ---------- Nimet ----------
    function rkNorm(s) { return String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(); }
    function rkCompact(s) { return rkNorm(s).replace(/[\s.\-_'’]/g, ''); }
    function rkAliasKey(s) { return encKey(rkNorm(s)); }
    function rkNameError(n) {
      const s = String(n ?? '').trim();
      if (!s) return 'Nimi on tyhjä.';
      if (s.length > 40) return `Nimi "${s}" on liian pitkä (enintään 40 merkkiä).`;
      if (/[\u0000-\u001f\u007f]/.test(s)) return `Nimessä "${s}" on kiellettyjä merkkejä.`;
      return null;
    }

    // Ehdotus tapahtuman nimelle: aiempi kohdistus (alias) > sama nimi > lyhenne/etunimi (esim. "JukkaH",
    // "Jukka", "J. Holopainen" -> "Jukka Holopainen"). Useampi osuma = ei automaattista valintaa.
    function rkSuggest(src, players, aliases) {
      const reg = players || {};
      const ids = Object.keys(reg);
      const ap = aliases && aliases[rkAliasKey(src)];
      if (ap && reg[ap]) return { pid: ap, how: 'alias', candidates: [ap] };
      const n = rkNorm(src), c = rkCompact(src);
      const exact = ids.filter(id => rkNorm(reg[id].name) === n);
      if (exact.length === 1) return { pid: exact[0], how: 'exact', candidates: exact };
      if (exact.length > 1) return { pid: null, how: 'ambiguous', candidates: exact };
      if (c.length < 2) return { pid: null, how: null, candidates: [] };
      const cand = ids.filter(id => {
        const pc = rkCompact(reg[id].name);
        if (!pc) return false;
        if (c.length >= 3 && pc.startsWith(c)) return true;
        if (pc.length >= 3 && c.startsWith(pc)) return true;
        const toks = rkNorm(reg[id].name).split(' ').map(rkCompact).filter(Boolean);
        if (toks.length >= 2) {
          const first = toks[0], last = toks[toks.length - 1];
          if (c === last || c === first[0] + last || c === last + first[0] || c === last + first) return true;
        }
        return false;
      });
      if (cand.length === 1) return { pid: cand[0], how: 'fuzzy', candidates: cand };
      return { pid: null, how: cand.length ? 'ambiguous' : null, candidates: cand };
    }

    // ---------- Tekstimuotoiset tuonnit ----------
    function rkLines(text) { return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')); }
    function rkCells(line) {
      const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
      return line.split(sep).map(s => s.trim()).filter(s => s !== '');
    }
    function rkIsNum(s) { return /^[-+]?\d+(?:[.,]\d+)?$/.test(String(s).trim()); }
    function rkNum(s) { return Number(String(s).trim().replace(',', '.')); }

    // Erätulokset: "Pelaaja 1; Pelaaja 2; Pelaaja 3; Pelaaja 4; 21; 15" (1+2 vastaan 3+4) tai kaksinpeli
    // "Pelaaja 1; Pelaaja 2; 21; 15". Pisteet voivat olla myös yhtenä soluna "21-15". Otsikkorivi ohitetaan.
    function rkParseGames(text) {
      const games = [], errors = [];
      rkLines(text).forEach((line, i) => {
        let cells = rkCells(line);
        const m = cells.length && cells[cells.length - 1].match(/^(\d+)\s*[-–:]\s*(\d+)$/);
        if (m) cells = [...cells.slice(0, -1), m[1], m[2]];
        const hasScores = cells.length >= 2 && rkIsNum(cells[cells.length - 1]) && rkIsNum(cells[cells.length - 2]);
        if (!hasScores) { if (i > 0) errors.push(`Rivi ${i + 1}: pisteitä ei löytynyt.`); return; }
        const names = cells.slice(0, -2), a = rkNum(cells[cells.length - 2]), b = rkNum(cells[cells.length - 1]);
        if (a < 0 || b < 0) { errors.push(`Rivi ${i + 1}: pisteet eivät voi olla negatiivisia.`); return; }
        if (names.length !== 2 && names.length !== 4) { errors.push(`Rivi ${i + 1}: odotettiin 2 tai 4 nimeä, löytyi ${names.length}.`); return; }
        if (new Set(names.map(rkNorm)).size !== names.length) { errors.push(`Rivi ${i + 1}: sama nimi kahdesti.`); return; }
        const half = names.length / 2;
        games.push({ t1: names.slice(0, half), t2: names.slice(half), a, b });
      });
      return { games, errors };
    }

    // Lopputasot: "Nimi; 1043" (myös "1; Nimi; 1043" – viimeinen luku on taso)
    function rkParseLevels(text) {
      const levels = [], errors = [], seen = new Set();
      rkLines(text).forEach((line, i) => {
        const cells = rkCells(line);
        const name = cells.find(c => !rkIsNum(c));
        const nums = cells.filter(rkIsNum);
        if (!name || !nums.length) { if (i > 0 || name) errors.push(`Rivi ${i + 1}: tarvitaan nimi ja luku.`); return; }
        if (seen.has(rkNorm(name))) { errors.push(`Rivi ${i + 1}: "${name}" on jo listalla.`); return; }
        seen.add(rkNorm(name));
        levels.push({ name, value: rkNum(nums[nums.length - 1]) });
      });
      return { levels, errors };
    }

    // Loppusijoitus: nimi per rivi järjestyksessä, tai "3; Nimi" (sama sija = tasasijoitus)
    function rkParsePlacement(text) {
      const rows = [], errors = [], seen = new Set();
      rkLines(text).forEach((line, i) => {
        const cells = rkCells(line);
        const name = cells.find(c => !rkIsNum(c));
        const num = cells.find(rkIsNum);
        if (!name) { errors.push(`Rivi ${i + 1}: nimi puuttuu.`); return; }
        if (seen.has(rkNorm(name))) { errors.push(`Rivi ${i + 1}: "${name}" on jo listalla.`); return; }
        seen.add(rkNorm(name));
        rows.push({ name, place: num !== undefined ? rkNum(num) : null });
      });
      const numbered = rows.filter(r => r.place !== null).length;
      if (numbered && numbered !== rows.length) errors.push('Anna sija joko kaikille riveille tai ei yhdellekään.');
      const places = rows.map((r, i) => ({ name: r.name, place: numbered ? r.place : i + 1 }));
      return { places, errors };
    }

    function rkLocalDate(iso) {
      const d = iso ? new Date(iso) : new Date();
      if (isNaN(d)) return rkLocalDate();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    // Kisan americano-, mexicano- tai kunkku-tapahtuma (peli.html): games[kierros].matches[kenttä] = { t1, t2 },
    // results[kierros][kenttä] = { team1Score, team2Score }. Pelkkä voittaja -tilassa (settings.scoring 'win')
    // erät merkitään wo: true. Aloitusjärjestys lähtötasoista (startLevels, avaimet koodattu): suurin taso = 1.
    function rkFromKisaModeEvent(ev) {
      const dec = k => String(k).replace(/%([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
      const wo = !!(ev.settings && ev.settings.scoring === 'win');
      const games = [];
      rkEntries(ev.games).forEach(([r, round]) => {
        const rr = ev.results && ev.results[r];
        const skipped = (round && round.skipped) || {};
        rkEntries(round && round.matches).forEach(([c, m]) => {
          const res = rr && rr[c];
          if (!res || skipped[c]) return; // ohitettu kenttä (Kisa 5.2.0): ei pelattu
          const a = Number(res.team1Score), b = Number(res.team2Score);
          const t1 = rkArr(m.t1), t2 = rkArr(m.t2);
          if (!isFinite(a) || !isFinite(b) || a < 0 || b < 0 || a + b === 0 || !t1.length || t1.length !== t2.length) return;
          games.push(Object.assign({ t1, t2, a, b }, wo ? { wo: true } : {}));
        });
      });
      const lv = {};
      Object.keys(ev.startLevels || {}).forEach(k => { const v = Number(ev.startLevels[k]); if (isFinite(v)) lv[dec(k)] = v; });
      const steps = [...new Set(Object.values(lv))].sort((a, b) => b - a);
      const starts = {};
      Object.keys(lv).forEach(p => { starts[p] = steps.indexOf(lv[p]) + 1; });
      return { name: ev.name || ev.playerCode || RANK_FORMATS[ev.type], date: rkLocalDate(ev.createdAt), games, starts, format: ev.type };
    }

    // Kisa-tapahtuma (events/{koodi}) -> erät nimillä + aloituskentät (1. kierroksen kenttäjako)
    function rkFromKisaEvent(ev) {
      if (ev && ['americano', 'mexicano', 'kunkku', 'parisarja'].includes(ev.type)) return rkFromKisaModeEvent(ev);
      const games = [];
      const add = (courts, rounds) => {
        rkEntries(rounds).forEach(([idx, round]) => {
          const rIdx = Number.isInteger(round.roundIndex) ? round.roundIndex : idx;
          rkArr(courts).forEach(court => {
            const res = round.results && round.results[court.courtIndex];
            const pair = court.rounds && rkArr(court.rounds).find((p, i) => (Number.isInteger(p.roundIndex) ? p.roundIndex : i) === rIdx);
            if (!res || !pair) return;
            const a = Number(res.team1Score), b = Number(res.team2Score);
            if (!isFinite(a) || !isFinite(b)) return;
            games.push({ t1: rkArr(pair.team1), t2: rkArr(pair.team2), a, b });
          });
        });
      };
      const cycles = rkArr(ev && ev.previousCycles);
      cycles.forEach(c => add(c.courts, c.rounds));
      add(ev && ev.courts, ev && ev.rounds);
      const firstCourts = rkArr((cycles[0] && cycles[0].courts) || (ev && ev.courts)).slice().sort((a, b) => a.courtNumber - b.courtNumber);
      const starts = {};
      firstCourts.forEach(c => rkArr(c.players).forEach(p => { if (starts[p] === undefined) starts[p] = c.courtNumber; }));
      return { name: (ev && (ev.name || ev.playerCode)) || 'Amexi-tapahtuma', date: rkLocalDate(ev && ev.createdAt), games, starts, format: 'kisa' };
    }

    // Mexi-tapahtuma (events/{koodi}) -> erät nimillä. Mexissä pelaajat ovat indeksejä state.players-listaan,
    // erä: { p1: [i, j], p2: [k, l], winner: 0 | 1 | 2 (tasan) | null, score1, score2 }. Pelkän voittajan
    // erät ("voitto"-tila tai pisteet puuttuvat) merkitään wo: true, jolloin pistesuhde on PLACE_Y eikä 1–0.
    function rkFromMexiEvent(ev, code) {
      const st = (ev && ev.state) || {};
      const raw = rkArr(st.players).map(p => String((p && p.name) || '').trim());
      // Sama nimi kahdesti samassa tapahtumassa: jälkimmäinen erotetaan numerolla
      const names = [], seen = {};
      raw.forEach((n, i) => {
        let nm = n || `Pelaaja ${i + 1}`;
        const k = nm.toLowerCase();
        if (seen[k]) { seen[k]++; nm = `${nm} (${seen[k]})`; } else seen[k] = 1;
        names.push(nm);
      });
      const winOnly = (st.scoringMode || 'win') === 'win';
      const games = [];
      const rounds = rkArr(st.rounds).concat(st.currentRound ? [st.currentRound] : []);
      rounds.forEach(r => rkArr(r && r.matches).forEach(m => {
        if (!m || ![0, 1, 2].includes(m.winner)) return;
        const t1 = rkArr(m.p1).map(i => names[i]), t2 = rkArr(m.p2).map(i => names[i]);
        if (!t1.length || t1.length !== t2.length || t1.concat(t2).some(n => n === undefined)) return;
        const s1 = Number(m.score1), s2 = Number(m.score2);
        const hasScores = !winOnly && m.score1 != null && m.score2 != null && isFinite(s1) && isFinite(s2) && s1 >= 0 && s2 >= 0;
        if (hasScores) games.push({ t1, t2, a: s1, b: s2 });
        else games.push({ t1, t2, a: m.winner === 0 ? 1 : m.winner === 1 ? 0 : 1, b: m.winner === 1 ? 1 : m.winner === 0 ? 0 : 1, wo: true });
      }));
      return { name: 'Mexi ' + (code || ''), date: rkLocalDate(ev && ev.createdAt), games };
    }

    // ---------- Laskenta ----------
    function rkDays(a, b) {
      const t = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
      return Math.round((t(b) - t(a)) / 86400000);
    }
    function rkQnorm(p) {
      const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
      const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
      const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
      const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
      const pl = 0.02425;
      if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
      if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
      const q = p - 0.5, r = q * q;
      return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    function rkSigmoid(x) { return 1 / (1 + Math.exp(-x)); }

    // Aloituskentistä lähtöarvot kuten Kisan startLevelMap (seedByCourt): kentän pelaajille kentän keskiarvo
    function rkStartPriors(starts, pids, P) {
      const withS = pids.filter(p => starts && starts[p] != null);
      if (withS.length < 2) return null;
      const courts = [...new Set(withS.map(p => Number(starts[p])))].sort((a, b) => a - b);
      const n = withS.length, q = {};
      let i = 0;
      courts.forEach(cn => {
        const ps = withS.filter(p => Number(starts[p]) === cn);
        let s = 0;
        ps.forEach(() => { s += P.seedC * rkQnorm(1 - (i + 0.5) / n); i++; });
        ps.forEach(p => { q[p] = s / ps.length; });
      });
      return q;
    }

    // MAP-sovitus koordinaatti-Newtonilla. games: [{t1, t2, y (pistesuhde), w (paino)}]
    function rkFit(pids, prior, lam, games, K) {
      const r = {}, byP = {};
      pids.forEach(p => { r[p] = prior[p]; byP[p] = []; });
      games.forEach((g, gi) => { g.t1.forEach(p => byP[p].push([gi, 1])); g.t2.forEach(p => byP[p].push([gi, -1])); });
      const diff = g => g.t1.reduce((s, p) => s + r[p], 0) - g.t2.reduce((s, p) => s + r[p], 0);
      for (let it = 0; it < 300; it++) {
        let maxStep = 0;
        for (const p of pids) {
          let grad = -lam[p] * (r[p] - prior[p]), h = lam[p];
          for (const [gi, s] of byP[p]) {
            const g = games[gi], e = rkSigmoid(K * diff(g)), w = g.w ?? 1;
            grad += s * (g.y - e) * w; h += K * e * (1 - e) * w;
          }
          const step = h > 0 ? grad / h : 0;
          r[p] += step;
          if (Math.abs(step) > maxStep) maxStep = Math.abs(step);
        }
        if (maxStep < 1e-9) break;
      }
      const info = {};
      pids.forEach(p => {
        let h = 0;
        for (const [gi] of byP[p]) { const g = games[gi], e = rkSigmoid(K * diff(g)); h += K * e * (1 - e) * (g.w ?? 1); }
        info[p] = h;
      });
      return { r, info };
    }

    // Sijoitus pareittaisiksi vertailuiksi: parempi sija = selvä voitto (pistesuhde 0,6, esim. 21–14), ei
    // täysi 1/0, jotta pelkkä järjestys ei liikuta tasoa enemmän kuin vastaava määrä oikeita eriä.
    const PLACE_Y = 0.6;
    function rkPlacementGames(places, P) {
      const ids = Object.keys(places || {});
      const n = ids.length, games = [];
      if (n < 2) return games;
      const w = P.placeGames / (n - 1);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = Number(places[ids[i]]), b = Number(places[ids[j]]);
        games.push({ t1: [ids[i]], t2: [ids[j]], y: a < b ? PLACE_Y : a > b ? 1 - PLACE_Y : 0.5, w });
      }
      return games;
    }

    function rkImportGames(imp) {
      return rkArr(imp.games).map(g => {
        const a = Number(g.a), b = Number(g.b);
        // wo = pelkkä voittaja tiedossa: selvä voitto (kuten sijoitustuonnissa), ei täyttä 1–0
        const y = g.wo ? (a > b ? PLACE_Y : a < b ? 1 - PLACE_Y : 0.5) : a + b > 0 ? a / (a + b) : 0.5;
        return { t1: rkArr(g.t1), t2: rkArr(g.t2), y, w: 1 };
      });
    }
    function rkImportPids(imp) {
      const s = new Set();
      rkArr(imp.games).forEach(g => { rkArr(g.t1).forEach(p => s.add(p)); rkArr(g.t2).forEach(p => s.add(p)); });
      Object.keys(imp.levels || {}).forEach(p => s.add(p));
      Object.keys(imp.places || {}).forEach(p => s.add(p));
      return [...s];
    }

    // Pelaajan sija tapahtumassa (ei ranking-sija): sijoitustuonnissa annettu sija, tasotuonnissa taso suurin ensin,
    // erätuonneissa (Kisa, Mexi, CSV) tapahtuman oma luokitus kuten Kisan loppusijoituksessa: vain tämän tapahtuman
    // erät, lähtöarvona aloituskentät (jos tiedossa), tasatilanteessa voitto-% ja pisteosuus. Tasasijat jaetaan.
    const EVENT_LAMBDA = 0.02, EVENT_SEED_LAMBDA = 0.5;
    const RK_MX_FORMATS = ['americano', 'mexicano', 'kunkku', 'parisarja'];
    function rkEventPlaces(imp, P) {
      const pids = rkImportPids(imp);
      const place = {};
      if (!pids.length) return { place, total: 0 };
      let rows;
      if (imp.source === 'placement') {
        rows = pids.map(p => ({ p, k: [-Number(imp.places[p])] }));
      } else if (imp.source === 'levels') {
        rows = pids.map(p => ({ p, k: [Number(imp.levels[p])] }));
      } else {
        const games = rkImportGames(imp);
        const q = rkStartPriors(imp.starts, pids, P);
        const prior = {}, lam = {};
        pids.forEach(p => { prior[p] = q && q[p] != null ? q[p] : 0; lam[p] = q ? EVENT_SEED_LAMBDA : EVENT_LAMBDA; });
        const { r } = rkFit(pids, prior, lam, games, P.K);
        const st = {};
        pids.forEach(p => { st[p] = { w: 0, n: 0, pf: 0, pa: 0 }; });
        const raws = rkArr(imp.games);
        games.forEach((g, gi) => {
          const raw = raws[gi] || {};
          const a = Number(raw.a) || 0, b = Number(raw.b) || 0, w1 = g.y > 0.5 ? 1 : g.y < 0.5 ? 0 : 0.5;
          g.t1.forEach(p => { const x = st[p]; x.n++; x.w += w1; x.pf += a; x.pa += b; });
          g.t2.forEach(p => { const x = st[p]; x.n++; x.w += 1 - w1; x.pf += b; x.pa += a; });
        });
        if (RK_MX_FORMATS.includes(imp.format)) {
          // Kisan americano, mexicano ja kunkku (5.2.0): sija kuten peli.html:ssä, eli voittoprosentti, piste-eron
          // keskiarvo ja vähimmäispelimäärä (puolet eniten pelanneen peleistä)
          const maxN = pids.reduce((m, p) => Math.max(m, st[p].n), 0), minN = Math.max(1, Math.ceil(maxN * 0.5));
          rows = pids.map(p => { const x = st[p]; return { p, k: [x.n >= minN ? 1 : 0, x.n ? Math.round(x.w / x.n * 1e9) / 1e9 : 0, x.n ? Math.round((x.pf - x.pa) / x.n * 1e9) / 1e9 : 0] }; });
        } else rows = pids.map(p => { const x = st[p]; return { p, k: [Math.round(r[p] * 1e6) / 1e6, x.n ? x.w / x.n : 0, x.pf + x.pa > 0 ? x.pf / (x.pf + x.pa) : 0.5] }; });
      }
      const cmp = (a, b) => { for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return b.k[i] - a.k[i]; return 0; };
      rows.sort(cmp);
      rows.forEach((row, i) => { place[row.p] = i > 0 && cmp(rows[i - 1], row) === 0 ? place[rows[i - 1].p] : i + 1; });
      return { place, total: rows.length };
    }

    // ---------- DUPR (nelinpeli) ----------
    // DUPRin esimerkki: 0,5:n ero -> odotettu tulos 11–5 (pisteosuus 31 %). Rankingin mallissa nelinpelin joukkueiden
    // summien erotus 2 × u antaa saman osuuden, kun u = ln(11/5) / (2 × 0,35) ≈ 1,13 yksikköä per 0,5 DUPR.
    // Siis 1,0 DUPR ≈ 2,25 yksikköä ≈ 225 ranking-pistettä. Kerroin sovitetaan datasta, kun luotettavia DUPR-lukuja on
    // tarpeeksi; tasokohta d0 (ranking 1000) sovitetaan aina rankattujen DUPR-pelaajien perusteella.
    const DUPR_SCALE = 2.25, DUPR_MIN_REL = 60, DUPR_FIT_MIN = 8, DUPR_SCALE_RANGE = [1, 5];
    function rkDupr(reg, pid) {
      const d = reg && reg[pid] && reg[pid].dupr;
      const v = d ? Number(d.doubles) : NaN;
      if (!(v >= 1 && v <= 9)) return null;
      const rel = Number(d.reliability);
      return { v, rel: isFinite(rel) ? Math.max(0, Math.min(100, rel)) : 0, date: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : '' };
    }
    // Muunnos rankatuista pelaajista, joilla on DUPR: { b (yksikköä / DUPR), d0, n, nRel, fitted } tai null
    function rkDuprMap(players, reg, opts = {}) {
      // Vain pelanneet pelaajat (pelkän DUPRin perusteella rankattu ei kerro muunnoksesta mitään)
      const pts = Object.keys(players || {}).filter(p => p !== opts.exclude && players[p].events !== 0).map(p => ({ mu: players[p].mu, d: rkDupr(reg, p) }))
        .filter(x => x.d && (!opts.beforeDate || !x.d.date || x.d.date <= opts.beforeDate));
      if (!pts.length) return null;
      const rel = pts.filter(x => x.d.rel >= DUPR_MIN_REL);
      let b = DUPR_SCALE, fitted = false;
      if (rel.length >= DUPR_FIT_MIN) {
        let sw = 0, sx = 0, sy = 0;
        rel.forEach(x => { const w = x.d.rel / 100; sw += w; sx += w * x.d.v; sy += w * x.mu; });
        const mx = sx / sw, my = sy / sw;
        let sxx = 0, sxy = 0;
        rel.forEach(x => { const w = x.d.rel / 100; sxx += w * (x.d.v - mx) ** 2; sxy += w * (x.d.v - mx) * (x.mu - my); });
        const slope = sxx > 0 ? sxy / sxx : 0;
        if (slope >= DUPR_SCALE_RANGE[0] && slope <= DUPR_SCALE_RANGE[1]) { b = slope; fitted = true; }
      }
      const use = rel.length ? rel : pts;
      let sw = 0, sd = 0;
      use.forEach(x => { const w = Math.max(1, x.d.rel) / 100; sw += w; sd += w * (x.d.v - x.mu / b); });
      return { b, d0: sd / sw, n: pts.length, nRel: rel.length, fitted };
    }
    function rkDuprToMu(v, m) { return m.b * (v - m.d0); }
    function rkMuToDupr(mu, m) { return m.d0 + mu / m.b; }

    // DUPR yhtenä tapahtumana syöttöpäivänä: DUPR muunnetaan ranking-asteikolle muiden (pelanneiden) DUPR-pelaajien
    // perusteella ja yhdistetään pelaajan tasoon painolla duprWeight × luotettavuus. Pelaaja, jolla ei vielä ole
    // tasoa, saa DUPRista lähtötason. Jos muunnosta ei vielä voi laskea (ei muita DUPR-pelaajia), DUPR jää
    // odottamaan ja toimii lähtötasona pelaajan ensimmäisessä tapahtumassa.
    function rkApplyDupr(state, imp, P) {
      const p = imp.pid, date = imp.date;
      const d = rkDupr(P.reg, p);
      const none = { pids: [], before: {}, after: {}, prior: {}, ranked: 0, fresh: 0, skipped: true };
      if (!d) return none;
      const m = rkDuprMap(state.players, P.reg, { beforeDate: date, exclude: p });
      if (!m) return none;
      const x = rkDuprToMu(d.v, m);
      let st = state.players[p];
      const before = {}, after = {};
      if (st) {
        const w = P.duprWeight * d.rel / 100;
        if (!(w > 0)) return none;
        const weeks = Math.max(0, rkDays(st.last, date)) / 7;
        const lam = 1 / (1 / st.lambda + P.tau2 * weeks);
        before[p] = st.mu;
        st.mu = (lam * st.mu + w * x) / (lam + w);
        st.lambda = Math.min(P.lambdaMax, lam + w);
      } else {
        st = state.players[p] = { mu: x, lambda: P.lambdaNew + 0.5 * d.rel / 100, events: 0, games: 0, first: date, last: date, lastPlay: null, history: [] };
      }
      if (date > st.last) st.last = date;
      after[p] = st.mu;
      st.history.push({ iid: imp.id, date, dupr: { v: d.v, rel: d.rel, eq: x }, before: p in before ? before[p] : null, after: st.mu });
      return { pids: [p], before, after, prior: {}, ranked: p in before ? 1 : 0, fresh: p in before ? 0 : 1 };
    }

    // Yksi tuonti rankingiin. state.players muuttuu; palauttaa muutokset.
    function rkApply(state, imp, P) {
      if (imp.source === 'dupr') return rkApplyDupr(state, imp, P);
      const date = imp.date;
      const pids = rkImportPids(imp);
      const pre = {}, before = {};
      pids.forEach(p => {
        const st = state.players[p];
        if (!st) return;
        const weeks = Math.max(0, rkDays(st.last, date)) / 7;
        pre[p] = { mu: st.mu, lambda: 1 / (1 / st.lambda + P.tau2 * weeks) };
        before[p] = st.mu;
      });
      const ranked = pids.filter(p => pre[p]), fresh = pids.filter(p => !pre[p]);
      const after = {}, lamAfter = {}, played = {}, prior0 = {};

      if (imp.source === 'levels') {
        const v = {};
        pids.forEach(p => { v[p] = Number(imp.levels[p]); });
        const x = {};
        let anchored = false;
        if (imp.scale === 'points') {
          if (ranked.length >= 3) {
            let sw = 0, sx = 0, sy = 0;
            ranked.forEach(p => { const w = pre[p].lambda; sw += w; sx += w * v[p]; sy += w * pre[p].mu; });
            const mx = sx / sw, my = sy / sw;
            let sxx = 0, sxy = 0;
            ranked.forEach(p => { const w = pre[p].lambda; sxx += w * (v[p] - mx) ** 2; sxy += w * (v[p] - mx) * (pre[p].mu - my); });
            const beta = sxx > 0 ? sxy / sxx : 0;
            if (beta > 0) { pids.forEach(p => { x[p] = my + beta * (v[p] - mx); }); anchored = true; }
          }
          if (!anchored) {
            const m = pids.reduce((s, p) => s + v[p], 0) / pids.length;
            const sd = Math.sqrt(pids.reduce((s, p) => s + (v[p] - m) ** 2, 0) / pids.length);
            pids.forEach(p => { x[p] = sd > 0 ? P.seedC * (v[p] - m) / sd : 0; });
          }
        } else {
          pids.forEach(p => { x[p] = (v[p] - 1000) / 100; });
        }
        if (!anchored && ranked.length) {
          const sw = ranked.reduce((s, p) => s + pre[p].lambda, 0);
          const c = ranked.reduce((s, p) => s + pre[p].lambda * (x[p] - pre[p].mu), 0) / sw;
          pids.forEach(p => { x[p] -= c; });
        }
        const w = P.levelWeight;
        ranked.forEach(p => {
          const { mu, lambda } = pre[p];
          after[p] = (lambda * mu + w * x[p]) / (lambda + w);
          lamAfter[p] = Math.min(P.lambdaMax, lambda + w);
        });
        fresh.forEach(p => { after[p] = x[p]; lamAfter[p] = Math.min(P.lambdaMax, Math.max(w, P.lambdaNew)); prior0[p] = x[p]; });
      } else {
        if (fresh.length) {
          const q = imp.source === 'placement' ? null : rkStartPriors(imp.starts, pids, P);
          if (q && fresh.every(p => q[p] != null)) {
            const rq = ranked.filter(p => q[p] != null);
            const c = rq.length ? rq.reduce((s, p) => s + pre[p].mu - q[p], 0) / rq.length : 0;
            fresh.forEach(p => { prior0[p] = q[p] + c; });
          } else {
            const m = ranked.length ? ranked.reduce((s, p) => s + pre[p].mu, 0) / ranked.length : 0;
            fresh.forEach(p => { prior0[p] = m; });
          }
          fresh.forEach(p => { pre[p] = { mu: prior0[p], lambda: P.lambdaNew }; });
          // DUPR lähtötasona, jos se oli tiedossa tapahtuman päivänä. Varmuus kasvaa DUPRin luotettavuuden mukaan.
          const fd = fresh.map(p => [p, rkDupr(P.reg, p)]).filter(([, d]) => d && (!d.date || d.date <= date));
          if (fd.length) {
            const m = rkDuprMap(state.players, P.reg, { beforeDate: date });
            if (m) fd.forEach(([p, d]) => { prior0[p] = rkDuprToMu(d.v, m); });
            else {
              const mp = fd.reduce((s, [p]) => s + prior0[p], 0) / fd.length, mv = fd.reduce((s, [, d]) => s + d.v, 0) / fd.length;
              fd.forEach(([p, d]) => { prior0[p] = mp + DUPR_SCALE * (d.v - mv); });
            }
            fd.forEach(([p, d]) => { pre[p] = { mu: prior0[p], lambda: P.lambdaNew + 0.5 * d.rel / 100 }; });
          }
        }
        const games = imp.source === 'placement' ? rkPlacementGames(imp.places, P) : rkImportGames(imp);
        const prior = {}, lam = {};
        pids.forEach(p => { prior[p] = pre[p].mu; lam[p] = pre[p].lambda; });
        const { r, info } = rkFit(pids, prior, lam, games, P.K);
        pids.forEach(p => { after[p] = r[p]; lamAfter[p] = Math.min(P.lambdaMax, lam[p] + info[p]); });
        if (imp.source !== 'placement') games.forEach(g => g.t1.concat(g.t2).forEach(p => { played[p] = (played[p] || 0) + 1; }));
      }

      pids.forEach(p => {
        let st = state.players[p];
        if (!st) st = state.players[p] = { mu: 0, lambda: P.lambdaNew, events: 0, games: 0, first: date, last: date, lastPlay: null, history: [] };
        st.mu = after[p]; st.lambda = lamAfter[p]; st.events++; st.games += played[p] || 0;
        if (date < st.first) st.first = date;
        if (date > st.last) st.last = date;
        if (!st.lastPlay || date > st.lastPlay) st.lastPlay = date;
        st.history.push({ iid: imp.id, date, before: p in before ? before[p] : null, after: after[p] });
      });
      return { pids, before, after, prior: prior0, ranked: ranked.length, fresh: fresh.length };
    }

    function rkSortedImports(ranking) {
      return Object.keys((ranking && ranking.imports) || {}).map(id => Object.assign({}, ranking.imports[id], { id }))
        .filter(i => i && /^\d{4}-\d{2}-\d{2}$/.test(i.date || ''))
        .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.importedAt || '') < String(b.importedAt || '') ? -1 : String(a.importedAt || '') > String(b.importedAt || '') ? 1 : (a.id < b.id ? -1 : 1));
    }

    // Pelaajien DUPR-luvut tapahtumina (syöttöpäivä). Lasketaan ennen saman päivän tuonteja.
    function rkDuprEvents(reg) {
      return Object.keys(reg || {}).map(p => ({ p, d: rkDupr(reg, p) })).filter(x => x.d && x.d.date)
        .map(x => ({ id: 'dupr:' + x.p, source: 'dupr', pid: x.p, date: x.d.date }));
    }
    function rkCompute(ranking) {
      const P = Object.assign(rkParams(ranking), { reg: (ranking && ranking.players) || {} });
      const imports = rkSortedImports(ranking);
      const duprEvents = rkDuprEvents(P.reg);
      const timeline = imports.concat(duprEvents).map((e, i) => [e, i])
        .sort((a, b) => a[0].date < b[0].date ? -1 : a[0].date > b[0].date ? 1 : (a[0].source === 'dupr') !== (b[0].source === 'dupr') ? (a[0].source === 'dupr' ? -1 : 1) : a[1] - b[1])
        .map(x => x[0]);
      const state = { players: {} }, results = {};
      timeline.forEach(imp => {
        const res = rkApply(state, imp, P);
        if (res.skipped) return;
        // Ranking-sija tapahtuman jälkeen (kaikki siihen mennessä rankatut pelaajat)
        // Pelaajat ilman yhtään tapahtumaa (vain DUPR) eivät ole sijoituksessa (ranking 1.12.0): heidän DUPR-rivillään ei sijaa.
        const order = Object.keys(state.players).filter(p => state.players[p].events > 0)
          .sort((a, b) => state.players[b].mu - state.players[a].mu);
        res.rank = {}; res.total = order.length;
        order.forEach((p, i) => { if (res.pids.includes(p)) res.rank[p] = i + 1; });
        if (imp.source !== 'dupr') { const ev = rkEventPlaces(imp, P); res.place = ev.place; res.placeTotal = ev.total; }
        res.pids.forEach(p => { const h = state.players[p].history; h[h.length - 1].rank = res.rank[p]; h[h.length - 1].total = order.length;
          if (res.place) { h[h.length - 1].place = res.place[p]; h[h.length - 1].placeTotal = res.placeTotal; } });
        results[imp.id] = res;
      });
      return { P, imports, duprEvents, players: state.players, results, duprMap: rkDuprMap(state.players, P.reg) };
    }

    // Taulukon rivit tason mukaan. today = 'YYYY-MM-DD'
    // Pelaajat, joilla ei ole yhtään tapahtumaa (pelkkä DUPR ei ole tapahtuma), eivät ole rankingissa (1.12.0):
    // opts.eventless = true ottaa myös heidät mukaan (sija niiden jälkeen), opts.onlyEventless = vain heidät.
    function rkTableRows(comp, registry, today, opts = {}) {
      const P = comp.P;
      const rows = Object.keys(comp.players).filter(p => registry && registry[p]).map(p => {
        const st = comp.players[p];
        const lastH = st.history[st.history.length - 1];
        const change = lastH && lastH.before !== null ? rkLabel(lastH.after) - rkLabel(lastH.before) : null;
        return {
          pid: p, name: registry[p].name, mu: st.mu, label: rkLabel(st.mu), lambda: st.lambda,
          provisional: st.lambda < P.provisional, inactive: rkDays(st.lastPlay || st.last, today) > P.inactiveDays,
          events: st.events, games: st.games, last: st.lastPlay || null, change, isNew: !!lastH && lastH.before === null,
          dupr: rkDupr(registry, p), duprEq: comp.duprMap ? rkMuToDupr(st.mu, comp.duprMap) : null
        };
      }).filter(r => opts.onlyEventless ? r.events === 0 : (opts.eventless || r.events > 0) && (opts.showInactive || !r.inactive));
      rows.forEach(r => { r.eventless = r.events === 0; if (r.eventless) r.inactive = false; });
      rows.sort((a, b) => a.eventless - b.eventless || b.mu - a.mu || a.name.localeCompare(b.name, 'fi'));
      rows.forEach((r, i) => { r.rank = r.eventless ? null : i + 1; });
      return rows;
    }

    // DUPR-luvut tekstinä: "Nimi; 3.845; 72" (luotettavuus valinnainen, % -merkki sallittu)
    function rkParseDupr(text) {
      const rows = [], errors = [], seen = new Set();
      rkLines(text).forEach((line, i) => {
        const cells = rkCells(line.replace(/%/g, ''));
        const name = cells.find(c => !rkIsNum(c));
        const nums = cells.filter(rkIsNum).map(rkNum);
        if (!name || !nums.length) { if (i > 0 || name) errors.push(`Rivi ${i + 1}: tarvitaan nimi ja DUPR-luku.`); return; }
        const v = nums[0], rel = nums.length > 1 ? nums[1] : 0;
        if (!(v >= 1 && v <= 9)) { errors.push(`Rivi ${i + 1}: DUPR-luvun pitää olla välillä 2,000–8,000.`); return; }
        if (rel < 0 || rel > 100) { errors.push(`Rivi ${i + 1}: luotettavuus 0–100 %.`); return; }
        if (seen.has(rkNorm(name))) { errors.push(`Rivi ${i + 1}: "${name}" on jo listalla.`); return; }
        seen.add(rkNorm(name));
        rows.push({ name, doubles: Math.round(v * 1000) / 1000, reliability: Math.round(rel) });
      });
      return { rows, errors };
    }

    // Kopiolista "Nimimerkki;taso" (Kisan lähtötasojen muoto). Nimeksi pelaajan päänimimerkki (players/{pid}/nick),
    // muuten etunimi. Jos sama nimi toistuu valituissa, lisätään sukunimen alkukirjain (tai koko nimi).
    function rkShortName(p) {
      const nick = p && typeof p.nick === 'string' ? p.nick.trim() : '';
      return nick || String((p && p.name) || '').trim().split(/\s+/)[0];
    }
    function rkCopyList(rows, reg) {
      const items = rows.map(r => ({ r, p: reg[r.pid] || { name: '?' } }));
      items.forEach(x => { x.n = rkShortName(x.p); });
      const count = n => items.filter(x => rkNorm(x.n) === rkNorm(n)).length;
      items.forEach(x => {
        if (count(x.n) < 2) return;
        const parts = String(x.p.name).trim().split(/\s+/);
        x.alt = parts.length > 1 && rkNorm(x.n) === rkNorm(parts[0]) ? parts[0] + ' ' + parts[parts.length - 1][0] : x.p.name;
      });
      items.forEach(x => { if (x.alt) x.n = x.alt; });
      const dup = items.map(x => count(x.n) > 1);
      items.forEach((x, i) => { if (dup[i]) x.n = x.p.name; });
      return items.map(x => `${x.n.replace(/;/g, ',')};${x.r.label}`).join('\n');
    }

    // Pelaajan yhdistäminen: korvaa pid:n kaikissa tuonneissa. Palauttaa päivitetyt tuonnit tai virheen.
    function rkMergeImports(imports, fromPid, toPid) {
      const out = {};
      for (const id of Object.keys(imports || {})) {
        const imp = imports[id];
        const pids = rkImportPids(imp);
        if (!pids.includes(fromPid)) continue;
        if (pids.includes(toPid)) return { error: `Molemmat pelaajat ovat tapahtumassa "${imp.name}", joten heitä ei voi yhdistää.` };
        const sw = a => rkArr(a).map(p => p === fromPid ? toPid : p);
        const swKeys = o => { if (!o) return o; const r = {}; Object.keys(o).forEach(k => { r[k === fromPid ? toPid : k] = o[k]; }); return r; };
        const n = Object.assign({}, imp);
        if (imp.games) n.games = rkArr(imp.games).map(g => Object.assign({}, g, { t1: sw(g.t1), t2: sw(g.t2) }));
        ['levels', 'places', 'starts', 'names'].forEach(k => { if (imp[k]) n[k] = swKeys(imp[k]); });
        delete n.id;
        out[id] = n;
      }
      return { imports: out };
    }

    // Tapahtuman nimet ranking-tasoiksi (Kisa 5.15.0, parisarjan pariehdotus): nimimerkki (alias) > sama nimi >
    // yksiselitteinen lyhyt nimi (päänimimerkki tai etunimi, kuten kopiolistassa). Ei arvailua: ilman osumaa pelaaja
    // jää puuttuviin, ja järjestäjä antaa aloitustason. Pelaaja ilman yhtään ranking-tapahtumaa = puuttuva.
    // -> { levels {nimi: taso (1000 + 100 × mu)}, found {nimi: { pid, name, how }}, missing: [nimi] }
    function rkLevelsForNames(ranking, names, comp) {
      const reg = (ranking && ranking.players) || {}, aliases = (ranking && ranking.aliases) || {};
      const c = comp || rkCompute(ranking);
      const ids = Object.keys(reg);
      const out = { levels: {}, found: {}, missing: [] };
      (names || []).forEach(n => {
        let pid = null, how = null;
        const ap = aliases[rkAliasKey(n)];
        if (ap && reg[ap]) { pid = ap; how = 'alias'; }
        if (!pid) { const ex = ids.filter(id => rkNorm(reg[id].name) === rkNorm(n)); if (ex.length === 1) { pid = ex[0]; how = 'exact'; } }
        if (!pid) { const sh = ids.filter(id => rkNorm(rkShortName(reg[id])) === rkNorm(n)); if (sh.length === 1) { pid = sh[0]; how = 'short'; } }
        const st = pid && c.players[pid];
        if (!st) { out.missing.push(n); return; }
        out.levels[n] = rkLabel(st.mu);
        out.found[n] = { pid, name: reg[pid].name, how };
      });
      return out;
    }
    // Nimien tarkistus ennen ranking-tasojen käyttöä (Amexi 5.33.0, Parit + yksilöt -aloitus): kullekin tapahtuman
    // nimelle ehdokkaat rankingista ja niiden peruste. Toisin kuin rkLevelsForNames, etunimi ja lyhyt nimi etsitään
    // kaikista pelaajista (myös niistä, joilla on päänimimerkki), jotta "Jukka" ei osu hiljaa vain yhteen Jukkaan.
    // Valinta (pick) tehdään vain yksiselitteisessä tapauksessa: nimimerkki > koko nimi > ainoa etunimi-/lyhyen nimen osuma.
    // Mukana vain pelaajat, joilla on ranking-taso (rkCompute). Järjestäjä vahvistaa tai vaihtaa valinnan.
    // -> { players: [{ pid, name, nicks, level, events }] nimen mukaan, byName { nimi: { pick, how, cands: [{ pid, how }] } } }
    function rkMatchNames(ranking, names, comp) {
      const reg = (ranking && ranking.players) || {}, aliases = (ranking && ranking.aliases) || {};
      const c = comp || rkCompute(ranking);
      const ids = Object.keys(reg).filter(id => c.players[id]);
      const nicksOf = {};
      ids.forEach(id => { nicksOf[id] = []; });
      Object.keys(aliases).forEach(k => {
        const id = aliases[k];
        if (!nicksOf[id] || k === rkAliasKey(reg[id].name)) return;
        nicksOf[id].push(String((reg[id].nicks && reg[id].nicks[k]) || decKey(k)));
      });
      const players = ids.map(id => ({ pid: id, name: String(reg[id].name || '?'), nicks: nicksOf[id].sort((a, b) => a.localeCompare(b, 'fi')), level: rkLabel(c.players[id].mu), events: c.players[id].events || 0 }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fi'));
      const first = id => String(reg[id].name || '').trim().split(/\s+/)[0];
      const byName = {};
      (names || []).forEach(n => {
        const k = rkNorm(n), kc = rkCompact(n), cands = [], seen = {};
        const add = (id, how) => { if (!seen[id] && nicksOf[id]) { seen[id] = 1; cands.push({ pid: id, how }); } };
        const ap = aliases[rkAliasKey(n)];
        if (ap) add(ap, 'alias');
        ids.forEach(id => { if (rkNorm(reg[id].name) === k) add(id, 'exact'); });
        ids.forEach(id => { if (nicksOf[id].some(x => rkCompact(x) === kc) || rkCompact(reg[id].name) === kc) add(id, 'alias'); });
        ids.forEach(id => { if (rkNorm(rkShortName(reg[id])) === k || rkNorm(first(id)) === k) add(id, 'short'); });
        let pick = null;
        const strong = cands.filter(x => x.how !== 'short');
        if (strong.length === 1) pick = strong[0];
        else if (!strong.length && cands.length === 1) pick = cands[0];
        byName[n] = { pick: pick ? pick.pid : null, how: pick ? pick.how : (cands.length > 1 ? 'many' : 'none'), cands };
      });
      return { players, byName };
    }
    // ==== RANKING-LOGIC-END
    return { RANK_DEFAULTS, RANK_FORMATS, RANK_SOURCES, RANK_PLACE_HOW, rkParams, rkLabel, esc, FORBIDDEN_KEY_RE, encKey, decKey, rkEntries, rkArr, rkSourceLabel, rkNorm, rkCompact, rkAliasKey, rkNameError, rkSuggest, rkLines, rkCells, rkIsNum, rkNum, rkParseGames, rkParseLevels, rkParsePlacement, rkLocalDate, rkFromKisaModeEvent, rkFromKisaEvent, rkFromMexiEvent, rkDays, rkQnorm, rkSigmoid, rkStartPriors, rkFit, PLACE_Y, rkPlacementGames, rkImportGames, rkImportPids, EVENT_LAMBDA, RK_MX_FORMATS, rkEventPlaces, DUPR_SCALE, DUPR_MIN_REL, DUPR_FIT_MIN, rkDupr, rkDuprMap, rkDuprToMu, rkMuToDupr, rkApplyDupr, rkApply, rkSortedImports, rkDuprEvents, rkCompute, rkTableRows, rkParseDupr, rkShortName, rkCopyList, rkMergeImports, rkLevelsForNames, rkMatchNames };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RankingCore;
