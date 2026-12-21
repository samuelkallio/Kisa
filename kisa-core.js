// kisa-core.js – Amexi-sovelluksen yhteinen ydin (versio 5.37.0).
// Tavallinen skripti ilman build-vaihetta: ladataan index.html:ssä ennen sovelluksen moduulia, ja kaikki täällä
// määritellyt funktiot ja vakiot ovat globaaleja. Myöhemmin peli.html (americano, mexicano, kunkku) ja ranking.html
// käyttävät samaa tiedostoa, jotta tason laskenta, tietokantayhteys ja koodit ovat yhdessä paikassa.
// Testit (tests/load-logic.js) lukevat PURE-LOGIC-START/END-merkkien välisen osan suoraan tästä tiedostosta,
// joten sen sisällä ei saa käyttää DOMia eikä tämän tiedoston muita osia (vain LOCAL_LATENCY annetaan).
'use strict';

    // ============================================================
    // ASETUKSET
    // ============================================================
    const firebaseConfig = {
      apiKey: "AIzaSyCh1kTTHGf5cgwT1ybPsTFE8LUniaKjkU8",
      authDomain: "kisa-1a5b7.firebaseapp.com",
      databaseURL: "https://kisa-1a5b7-default-rtdb.europe-west1.firebasedatabase.app",
      projectId: "kisa-1a5b7",
      storageBucket: "kisa-1a5b7.firebasestorage.app",
      messagingSenderId: "305285451356",
      appId: "1:305285451356:web:1073e301fca718d273a099"
    };

    const OP_TIMEOUT_MS = 12000;
    const URL_PARAMS = new URLSearchParams(window.location.search);
    const LOCAL_MODE = URL_PARAMS.get('local') === '1' ||
      (URL_PARAMS.get('local') !== '0' && ['localhost', '127.0.0.1', '[::1]', ''].includes(window.location.hostname));
    const LOCAL_LATENCY = Number(URL_PARAMS.get('latency')) || 0;

    // ==== PURE-LOGIC-START
    const MAX_POINT_DIFF = 5;
    const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    function esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function teamStr(arr) { return (arr || []).map(esc).join(' &amp; '); }

    // Firebase-avaimet: pelaajien nimet koodataan, jotta . $ # [ ] / % eivät riko tallennusta
    const FORBIDDEN_KEY_RE = /[%.$#\[\]\/\u0000-\u001f\u007f]/g;
    function encKey(s) { return String(s).replace(FORBIDDEN_KEY_RE, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')); }
    function decKey(s) { return String(s).replace(/%([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))); }
    function encodeMap(o) { const r = {}; Object.keys(o || {}).forEach(k => { r[encKey(k)] = o[k]; }); return r; }
    function decodeMap(o) { const r = {}; Object.keys(o || {}).forEach(k => { r[decKey(k)] = o[k]; }); return r; }
    function getRestState(d) { return { restCounts: decodeMap(d && d.restCounts), lastRestCycle: decodeMap(d && d.lastRestCycle) }; }

    function playerNameError(n) {
      if (!n) return 'Pelaajan nimi on tyhjä.';
      if (n.length > 30) return `Nimi "${n}" on liian pitkä (enintään 30 merkkiä).`;
      if (n in {}) return `Nimi "${n}" ei ole sallittu.`;
      if (/[\u0000-\u001f\u007f]/.test(n)) return `Nimessä "${n}" on kiellettyjä merkkejä.`;
      return null;
    }

    function isValidPlayerCount(n) {
      if (!Number.isInteger(n) || n < 4) return false;
      const N = Math.floor(n / 4);
      return (n - 4 * N) <= N;
    }

    // Kenttäkoot annetulle pelaajamäärälle; suosii aiempia 5 pelaajan kenttiä (pref)
    function sizesForCount(n, prefSizes = []) {
      if (!isValidPlayerCount(n)) return null;
      const N = Math.floor(n / 4), k = n - 4 * N;
      const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => {
        const pa = prefSizes[a] === 5 ? 0 : 1, pb = prefSizes[b] === 5 ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return b - a;
      });
      const five = new Set(order.slice(0, k));
      return Array.from({ length: N }, (_, i) => five.has(i) ? 5 : 4);
    }

    function generateId() { let id = ''; for (let i = 0; i < 5; i++) id += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)]; return id; }
    function normalizeCode(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }
    function isValidCodeFormat(s) { return /^[A-Z0-9]{3,20}$/.test(s); }
    function capDiff(d) { return Math.sign(d) * Math.min(MAX_POINT_DIFF, Math.abs(d)); }
    function getCourtResult(eventData, r, c) { const rd = eventData?.rounds?.[r]; if (!rd || !rd.results) return null; return rd.results[c] || null; }
    function getRoundPairing(court, r) { return court?.rounds?.[r] || null; }

    // ---------- Kenttien ja taukojen logiikka ----------
    function getCombinations(arr, k) {
      if (k === 0) return [[]];
      if (k < 0 || arr.length < k) return [];
      const [first, ...rest] = arr;
      const withFirst = getCombinations(rest, k - 1).map(c => [first, ...c]);
      const withoutFirst = getCombinations(rest, k);
      return [...withFirst, ...withoutFirst];
    }

    function selectRestersForCycle(players, restCounts, lastRestCycle, lastCompletedCycleIndex) {
      const available = players.filter(p => (lastRestCycle[p] ?? -1000) !== lastCompletedCycleIndex);
      const recently = players.filter(p => (lastRestCycle[p] ?? -1000) === lastCompletedCycleIndex);
      const sortFn = (a, b) => {
        const ca = restCounts[a] || 0, cb = restCounts[b] || 0;
        if (ca !== cb) return ca - cb;
        const la = lastRestCycle[a] ?? -1000, lb = lastRestCycle[b] ?? -1000;
        if (la !== lb) return la - lb;
        return players.indexOf(a) - players.indexOf(b);
      };
      available.sort(sortFn);
      recently.sort(sortFn);
      return [...available, ...recently].slice(0, 3);
    }

    function generateCourtRounds4p(players) {
      const [a, b, c, d] = players;
      return [
        { roundIndex: 0, team1: [a, d], team2: [b, c], resting: null },
        { roundIndex: 1, team1: [a, c], team2: [b, d], resting: null },
        { roundIndex: 2, team1: [a, b], team2: [c, d], resting: null }
      ];
    }

    function generateCourtRounds5p(players, resters) {
      const [r0, r1, r2] = resters;
      const non = players.filter(p => !resters.includes(p));
      const [A, B] = non;
      return [
        { roundIndex: 0, team1: [A, r2], team2: [B, r1], resting: r0 },
        { roundIndex: 1, team1: [A, r0], team2: [B, r2], resting: r1 },
        { roundIndex: 2, team1: [A, B], team2: [r0, r1], resting: r2 }
      ];
    }

    function makeCourt(i, players, restCounts, lastRestCycle, lastCompletedCycleIndex) {
      let rounds, resters = [];
      if (players.length === 5) {
        resters = selectRestersForCycle(players, restCounts, lastRestCycle, lastCompletedCycleIndex);
        rounds = generateCourtRounds5p(players, resters);
      } else {
        rounds = generateCourtRounds4p(players);
      }
      return { courtIndex: i, courtNumber: i + 1, players, rounds, resters };
    }

    function computeInitialCourts(playerNames, restCounts = {}, lastRestCycle = {}, lastCompletedCycleIndex = -1) {
      const n = playerNames.length;
      let remaining = n;
      const sizes = [];
      while (remaining > 0) {
        if (remaining % 4 === 0) { sizes.push(4); remaining -= 4; }
        else { sizes.push(5); remaining -= 5; }
      }
      sizes.reverse();
      const courts = [];
      let idx = 0;
      for (let i = 0; i < sizes.length; i++) {
        const players = playerNames.slice(idx, idx + sizes[i]);
        idx += sizes[i];
        courts.push(makeCourt(i, players, restCounts, lastRestCycle, lastCompletedCycleIndex));
      }
      return courts;
    }

    // Pelaajalista kenttiin annetuilla koilla; muuttumattomien kenttien erät ja taukovuorot säilytetään
    function buildCourtsFromSizes(list, sizes, restState, lastCompletedCycleIndex, oldCourts = []) {
      let idx = 0;
      const courts = [], reused = [];
      sizes.forEach((size, i) => {
        const players = list.slice(idx, idx + size);
        idx += size;
        const old = oldCourts[i];
        const same = !!old && old.players.length === size && (old.rounds || []).length === 3 &&
          old.players.every(p => players.includes(p));
        if (same) {
          courts.push({ courtIndex: i, courtNumber: i + 1, players, rounds: old.rounds, resters: old.resters || [] });
        } else {
          courts.push(makeCourt(i, players, restState.restCounts, restState.lastRestCycle, lastCompletedCycleIndex));
        }
        reused.push(same);
      });
      return { courts, reused };
    }

    // sizes: järjestäjän vapaasti muodostama kenttäjako (jokaisella kentällä 4 tai 5); ilman sitä koot lasketaan
    function planPlayerChanges(d, list, sizesIn) {
      const oldCourts = d.courts || [];
      const sizes = sizesIn ? (validCourtSizes(sizesIn) && sizesIn.reduce((a, b) => a + b, 0) === list.length ? sizesIn : null)
        : sizesForCount(list.length, oldCourts.map(c => c.players.length));
      if (!sizes) return null;
      const lastCompleted = (d.previousCycles || []).length - 1;
      const { courts, reused } = buildCourtsFromSizes(list, sizes, getRestState(d), lastCompleted, oldCourts);
      const oldRounds = d.rounds || [];
      const rounds = [0, 1, 2].map(r => ({ roundIndex: r, results: {} }));
      const resetCourts = [];
      courts.forEach((nc, i) => {
        const oc = oldCourts[i];
        if (!oc) return;
        let hadResults = false;
        for (let r = 0; r < 3; r++) {
          const oldRes = oldRounds[r]?.results?.[oc.courtIndex];
          if (!oldRes) continue;
          hadResults = true;
          if (reused[i]) rounds[r].results[nc.courtIndex] = oldRes;
        }
        if (hadResults && !reused[i]) resetCourts.push(nc.courtNumber);
      });
      return { courts, rounds, resetCourts };
    }

    // Rajasiirrot: palauttaa uudet listat ja siirtyneet pelaajat
    function boundaryExchangePlayers(oldCourts, standings) {
      const N = oldCourts.length;
      const rank = {};
      standings.forEach((s, i) => { rank[s.name] = i; });
      const sends = oldCourts.map(() => []);
      const receives = oldCourts.map(() => []);
      const moved = new Set();
      for (let i = 0; i < N - 1; i++) {
        const upper = oldCourts[i], lower = oldCourts[i + 1];
        const both5p = upper.players.length === 5 && lower.players.length === 5;
        const count = both5p ? 2 : 1;
        const upS = [...upper.players].sort((a, b) => (rank[a] ?? 999) - (rank[b] ?? 999));
        const loS = [...lower.players].sort((a, b) => (rank[a] ?? 999) - (rank[b] ?? 999));
        const drops = upS.slice(-count);
        const rises = loS.slice(0, count);
        sends[i].push(...drops); receives[i + 1].push(...drops);
        sends[i + 1].push(...rises); receives[i].push(...rises);
        drops.forEach(p => moved.add(p)); rises.forEach(p => moved.add(p));
      }
      const lists = oldCourts.map((c, i) => {
        const remaining = c.players.filter(p => !sends[i].includes(p));
        return [...remaining, ...receives[i]];
      });
      return { lists, moved };
    }

    // seed: (vanha kenttä, sija kentällä) -> vertailukelpoinen järjestys; moved-pelaajia ei siirretä uudelleen jos on vaihtoehto
    function rebalanceCourtSizes(lists, targetSizes, seed, moved = new Set()) {
      const N = lists.length;
      const working = lists.map(l => [...l]);
      const deltas = targetSizes.map((t, i) => t - working[i].length);
      const byBest = (a, b) => (seed[a] ?? 1e9) - (seed[b] ?? 1e9);
      const pick = (pool, count, fromBest) => {
        const stay = pool.filter(p => !moved.has(p)).sort(byBest);
        const mv = pool.filter(p => moved.has(p)).sort(byBest);
        const ordered = fromBest ? [...stay, ...mv] : [...stay.reverse(), ...mv.reverse()];
        return ordered.slice(0, count);
      };
      for (let i = 0; i < N - 1; i++) {
        if (deltas[i] > 0) {
          const need = deltas[i];
          const toMove = pick(working[i + 1], need, true);
          working[i + 1] = working[i + 1].filter(p => !toMove.includes(p));
          working[i].push(...toMove);
          deltas[i] -= need; deltas[i + 1] += need;
        } else if (deltas[i] < 0) {
          const excess = -deltas[i];
          const toMove = pick(working[i], excess, false);
          working[i] = working[i].filter(p => !toMove.includes(p));
          working[i + 1].push(...toMove);
          deltas[i] += excess; deltas[i + 1] -= excess;
        }
      }
      return working;
    }

    function determineTargetSizes(exchangedLists, N, seed, moved, restCounts, lastRestCycle, lastCompletedCycleIndex) {
      const n = exchangedLists.reduce((s, l) => s + l.length, 0);
      const k = n - 4 * N;
      if (k <= 0) return Array(N).fill(4);
      if (k >= N) return Array(N).fill(5);
      const combos = getCombinations(Array.from({ length: N }, (_, i) => i), k);
      let bestScore = -Infinity, bestSizes = null;
      for (const combo of combos) {
        const is5p = new Set(combo);
        const targetSizes = Array.from({ length: N }, (_, i) => is5p.has(i) ? 5 : 4);
        const rebalanced = rebalanceCourtSizes(exchangedLists, targetSizes, seed, moved);
        let score = 0, tiebreak = 0, hardViolations = 0;
        for (let i = 0; i < N; i++) {
          if (!is5p.has(i)) continue;
          const players = rebalanced[i];
          score += players.filter(p => !restCounts[p] || restCounts[p] === 0).length * 100;
          const hardOkCount = players.filter(p => (lastRestCycle[p] ?? -1000) !== lastCompletedCycleIndex).length;
          hardViolations += Math.max(0, 3 - hardOkCount);
          for (const p of players) tiebreak -= (lastRestCycle[p] ?? -1);
        }
        score -= hardViolations * 10000;
        const total = score + tiebreak * 0.001;
        if (total > bestScore) { bestScore = total; bestSizes = targetSizes; }
      }
      return bestSizes || Array.from({ length: N }, (_, i) => i >= N - k ? 5 : 4);
    }

    function computeNextCycle(eventData) {
      const lastCompletedCycleIndex = (eventData.previousCycles || []).length;
      const standings = computeStandings(eventData);
      const rankMap = {};
      standings.forEach((s, i) => { rankMap[s.name] = i; });

      const rs = getRestState(eventData);
      const restCounts = { ...rs.restCounts };
      const lastRestCycle = { ...rs.lastRestCycle };
      (eventData.courts || []).forEach(court => {
        (court.rounds || []).forEach(round => {
          if (round.resting) {
            restCounts[round.resting] = (restCounts[round.resting] || 0) + 1;
            lastRestCycle[round.resting] = lastCompletedCycleIndex;
          }
        });
      });

      const { lists: exchangedLists, moved } = boundaryExchangePlayers(eventData.courts, standings);
      const N = eventData.courts.length;
      const seed = {};
      eventData.courts.forEach((c, ci) => {
        [...c.players].sort((a, b) => (rankMap[a] ?? 999) - (rankMap[b] ?? 999)).forEach((p, i) => { seed[p] = ci * 1000 + i; });
      });
      const targetSizes = determineTargetSizes(exchangedLists, N, seed, moved, restCounts, lastRestCycle, lastCompletedCycleIndex);
      const rebalanced = rebalanceCourtSizes(exchangedLists, targetSizes, seed, moved);
      const newCourts = rebalanced.map((players, i) => makeCourt(i, players, restCounts, lastRestCycle, lastCompletedCycleIndex));
      return { courts: newCourts, restCounts, lastRestCycle };
    }

    // ---------- Tilastot ja luokitus ----------
    // Luokitus on koko tapahtuman pelitulosten pienimmän neliösumman/logistinen malli: jokaisella pelaajalla on taso,
    // pelin odotettu pistesuhde riippuu joukkueiden tasojen erotuksesta. Tasapeli = pistesuhde 0,5. Huomioi parit ja vastustajat.
    const RATING_K = 0.35, RATING_ITERS = 300, RATING_STEP = 0.8, RATING_LAMBDA = 0.02;
    const SEED_PRIOR_C = 0.5, SEED_PRIOR_LAMBDA = 0.5;

    function qnormApprox(p) {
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

    // Aloitustaso (luokituksen yksikköinä). Alkujärjestys (vahvin ensin) muutetaan normaalijakauman kvantiileiksi.
    // seedByCourt: saman aloituskentän pelaajat saavat saman tason (kentän pelaajien keskiarvo), koska kentän sisäistä
    // paremmuutta ei alussa tiedetä. Kenttien välinen ero säilyy. Aloituskentät = ensimmäisen kierroksen kenttäjako.
    function startLevelMap(eventData) {
      const m = {};
      if (!eventData) return m;
      if (isMxEvent(eventData)) return levelPriorMap(eventData) || m; // uusissa muodoissa vain annetut tasot
      if (eventData.seedByCourt) {
        const lv = levelPriorMap(eventData);
        if (lv) return lv;
        const first = (eventData.previousCycles || [])[0];
        const courts = ((first && first.courts) || eventData.courts || []).slice().sort((a, b) => a.courtNumber - b.courtNumber);
        const order = [];
        courts.forEach(c => (c.players || []).forEach(p => { if (!order.includes(p)) order.push(p); }));
        if (order.length < 2) return m;
        const q = i => SEED_PRIOR_C * qnormApprox(1 - (i + 0.5) / order.length);
        let i = 0;
        courts.forEach(c => {
          const ps = (c.players || []).filter(p => m[p] === undefined);
          if (!ps.length) return;
          let sum = 0;
          ps.forEach(() => { sum += q(i++); });
          ps.forEach(p => { m[p] = sum / ps.length; });
        });
        return m;
      }
      const order = eventData.seedOrder;
      if (!Array.isArray(order) || order.length < 2) return m;
      order.forEach((p, i) => { m[p] = SEED_PRIOR_C * qnormApprox(1 - (i + 0.5) / order.length); });
      return m;
    }

    // Järjestäjän antamat aloitustasot (startLevels) luokituksen yksiköiksi. Tasojen asteikko on vapaa (1–10, 1200 …),
    // joten tasot standardoidaan tapahtuman sisällä (keskiarvo 0) ja skaalataan samaan hajontaan kuin kenttäjärjestyksestä
    // johdettu aloitustaso. Pelaaja ilman tasoa saa aloituskenttänsä muiden pelaajien aloitustasojen keskiarvon; jos kenenkään
    // kentällä ei ole tasoa, käytetään kentän järjestykseen perustuvaa tasoa. null = tasoja ei ole käytettävissä (alle 2 eri tasoa).
    const LEVEL_Z_CAP = 2.5, LEVEL_WITHIN_W = 0.5;
    function levelPriorMap(eventData) {
      const raw = decodeMap(eventData && eventData.startLevels);
      const first = (eventData.previousCycles || [])[0];
      const courts = (isMxEvent(eventData) ? mxStartCourts(eventData) : ((first && first.courts) || eventData.courts || [])).slice().sort((a, b) => a.courtNumber - b.courtNumber);
      const order = [];
      courts.forEach(c => (c.players || []).forEach(p => { if (!order.includes(p)) order.push(p); }));
      (eventData.playerNames || []).forEach(p => { if (!order.includes(p)) order.push(p); });
      const given = order.filter(p => typeof raw[p] === 'number' && Number.isFinite(raw[p]));
      if (given.length < 2 || order.length < 2) return null;
      const mean = given.reduce((a, p) => a + raw[p], 0) / given.length;
      const sd = Math.sqrt(given.reduce((a, p) => a + (raw[p] - mean) ** 2, 0) / given.length);
      if (!(sd > 1e-9)) return null;
      // kenttäjärjestyksen kvantiiliarvojen hajonta (sama kuin vanhassa aloitustasossa)
      const qs = order.map((_, i) => SEED_PRIOR_C * qnormApprox(1 - (i + 0.5) / order.length));
      const qm = qs.reduce((a, b) => a + b, 0) / qs.length;
      const qsd = Math.sqrt(qs.reduce((a, b) => a + (b - qm) ** 2, 0) / qs.length);
      const m = {};
      given.forEach(p => { m[p] = qsd * Math.max(-LEVEL_Z_CAP, Math.min(LEVEL_Z_CAP, (raw[p] - mean) / sd)); });
      // Puuttuvat: kentän muiden (tasollisten) keskiarvo; jos kentällä ei ole yhtään tasoa, kentän järjestystaso
      let i = 0;
      const placed = new Set();
      courts.forEach(c => {
        const ps = (c.players || []).filter(p => !placed.has(p));
        ps.forEach(p => placed.add(p));
        const withLv = ps.filter(p => m[p] !== undefined);
        let qsum = 0;
        ps.forEach(() => { qsum += qs[i++] || 0; });
        const fill = withLv.length ? withLv.reduce((a, p) => a + m[p], 0) / withLv.length : (ps.length ? qsum / ps.length : 0);
        ps.forEach(p => { if (m[p] === undefined) m[p] = fill; });
        // Kentän sisäiset erot puolella painolla (LEVEL_WITHIN_W): kenttien väliset erot säilyvät, mutta kentän sisällä
        // tulokset ratkaisevat. Simulaatio: kentän parhaat tulokset tehnyt matalimman tason pelaaja voittaa kentän ~85 % (täysi paino ~70 %).
        if (LEVEL_WITHIN_W !== 1 && ps.length) {
          const cm = ps.reduce((a, p) => a + m[p], 0) / ps.length;
          ps.forEach(p => { m[p] = cm + LEVEL_WITHIN_W * (m[p] - cm); });
        }
      });
      order.forEach(p => { if (m[p] === undefined) m[p] = 0; });
      return m;
    }

    // Aloitustaso kevyeksi lähtöarvoksi luokitukselle (ellei lähtötieto ole pois käytöstä)
    function seedPriorOf(eventData) {
      if (!eventData || eventData.useSeedPrior === false) return null;
      if (eventType(eventData) === 'americano' || eventType(eventData) === 'parisarja') return null; // americanossa ja parisarjassa ei tasoa (6.12.2026)
      const pr = startLevelMap(eventData);
      return Object.keys(pr).length ? pr : null;
    }

    // Kaikki pelatut pelit: aiemmat kierrokset + käynnissä oleva (valinnaisesti vain erään maxRound asti)
    function collectGames(eventData, opts = {}) {
      if (isMxEvent(eventData)) return mxGames(eventData, opts.maxRound !== undefined ? { maxRound: opts.maxRound } : {});
      const g = [];
      const add = (courts, rounds, maxRound, cycle) => {
        (rounds || []).forEach((round, rIdx) => {
          if (maxRound !== undefined && rIdx > maxRound) return;
          (courts || []).forEach(court => {
            const res = round && round.results && round.results[court.courtIndex];
            const pair = getRoundPairing(court, rIdx);
            if (!res || !pair) return;
            g.push({ t1: pair.team1 || [], t2: pair.team2 || [], a: Number(res.team1Score), b: Number(res.team2Score), cycle });
          });
        });
      };
      if (!opts.currentOnly) (eventData.previousCycles || []).forEach((c, i) => add(c.courts, c.rounds, undefined, i));
      add(eventData.courts, eventData.rounds, opts.maxRound, (eventData.previousCycles || []).length);
      return g;
    }

    function computeRatings(eventData, opts = {}) {
      const games = collectGames(eventData, opts);
      const names = new Set(eventData.playerNames || []);
      games.forEach(x => { x.t1.concat(x.t2).forEach(p => names.add(p)); });
      const prior = opts.noPrior ? null : seedPriorOf(eventData);
      const r = {}, pr = {};
      names.forEach(p => { pr[p] = prior && prior[p] !== undefined ? prior[p] : 0; r[p] = pr[p]; });
      if (!games.length) return r;
      const lam = prior ? SEED_PRIOR_LAMBDA : RATING_LAMBDA;
      for (let it = 0; it < RATING_ITERS; it++) {
        const gr = {};
        names.forEach(p => { gr[p] = -lam * (r[p] - pr[p]); });
        games.forEach(x => {
          const dd = x.t1.reduce((q, p) => q + (r[p] || 0), 0) - x.t2.reduce((q, p) => q + (r[p] || 0), 0);
          const tot = x.a + x.b;
          const y = x.wo ? (x.a > x.b ? WIN_ONLY_Y : x.a < x.b ? 1 - WIN_ONLY_Y : 0.5) : (tot > 0 ? x.a / tot : 0.5);
          const e = 1 / (1 + Math.exp(-RATING_K * dd));
          const er = y - e;
          x.t1.forEach(p => { gr[p] += er; }); x.t2.forEach(p => { gr[p] -= er; });
        });
        names.forEach(p => { r[p] += RATING_STEP * gr[p]; });
      }
      return r;
    }
    function ratingLabel(r) { return Math.round(1000 + 100 * (r || 0)); }

    function gameStats(games, names) {
      const st = {};
      names.forEach(p => { st[p] = { wins: 0, ties: 0, losses: 0, played: 0, pf: 0, pa: 0 }; });
      games.forEach(x => {
        const w1 = x.a > x.b ? 1 : (x.a === x.b ? 0.5 : 0);
        const upd = (team, sc, opp, w) => team.forEach(p => {
          if (!st[p]) st[p] = { wins: 0, ties: 0, losses: 0, played: 0, pf: 0, pa: 0 };
          const q = st[p]; q.played++; q.pf += sc; q.pa += opp;
          if (w === 1) q.wins++; else if (w === 0) q.losses++; else q.ties++;
        });
        upd(x.t1, x.a, x.b, w1); upd(x.t2, x.b, x.a, 1 - w1);
      });
      return st;
    }
    function statsRow(name, q, rating) {
      const tot = q.pf + q.pa;
      return {
        name, rating, wins: q.wins, ties: q.ties, losses: q.losses, played: q.played,
        winRate: q.played ? (q.wins + 0.5 * q.ties) / q.played : 0,
        share: tot > 0 ? q.pf / tot : 0.5,
        pointsFor: q.pf, pointsAgainst: q.pa,
        pointDiffSum: q.pf - q.pa,
        avgPointDiff: q.played ? (q.pf - q.pa) / q.played : 0
      };
    }
    function sortByRating(rows, order) {
      const idx = {}; (order || []).forEach((p, i) => { idx[p] = i; });
      rows.sort((a, b) => {
        if (Math.abs(b.rating - a.rating) > 1e-9) return b.rating - a.rating;
        if (Math.abs(b.winRate - a.winRate) > 1e-9) return b.winRate - a.winRate;
        if (Math.abs(b.share - a.share) > 1e-9) return b.share - a.share;
        return (idx[a.name] ?? 1e9) - (idx[b.name] ?? 1e9);
      });
      return rows;
    }

    // Käynnissä olevan kierroksen tilasto (V/T/H, pistesuhde) + luokitus koko tapahtumasta. Järjestys = luokitus.
    // Tämän järjestyksen perusteella ratkaistaan kenttäkohtaiset nousijat ja putoajat.
    function computeStandings(eventData) {
      const names = Array.from(new Set((eventData.playerNames || []).concat(
        (eventData.courts || []).flatMap(c => c.players || []))));
      const rating = computeRatings(eventData);
      const st = gameStats(collectGames(eventData, { currentOnly: true }), names);
      const rows = names.map(p => statsRow(p, st[p] || { wins: 0, ties: 0, losses: 0, played: 0, pf: 0, pa: 0 }, rating[p] || 0));
      return sortByRating(rows, eventData.playerNames);
    }

    // Koko tapahtuman tilasto kentittäin (live). upToEräIdx: lasketaan vain tämän erän asti (erä-kohtainen kehitys).
    function computeEventStandingsByCourt(eventData, upToEräIdx) {
      const names = Array.from(new Set((eventData.playerNames || []).concat(
        (eventData.courts || []).flatMap(c => c.players || []))));
      const opts = upToEräIdx !== undefined ? { maxRound: upToEräIdx } : {};
      const rating = computeRatings(eventData, opts);
      const st = gameStats(collectGames(eventData, opts), names);
      const courtOf = {};
      (eventData.courts || []).forEach(c => (c.players || []).forEach(p => { courtOf[p] = c.courtNumber; }));
      const byCourt = {};
      names.forEach(p => {
        const cNum = courtOf[p] || 999;
        (byCourt[cNum] = byCourt[cNum] || []).push(Object.assign(
          statsRow(p, st[p] || { wins: 0, ties: 0, losses: 0, played: 0, pf: 0, pa: 0 }, rating[p] || 0), { court: cNum }));
      });
      Object.keys(byCourt).forEach(k => sortByRating(byCourt[k], eventData.playerNames));
      return byCourt;
    }

    // Koko tapahtuman yleisluokitus (kaikki pelaajat, paras ensin)
    function computeOverallStandings(eventData) {
      const names = Array.from(new Set((eventData.playerNames || []).concat(
        (eventData.courts || []).flatMap(c => c.players || []))));
      const rating = computeRatings(eventData);
      const st = gameStats(collectGames(eventData), names);
      const courtOf = {};
      (eventData.courts || []).forEach(c => (c.players || []).forEach(p => { courtOf[p] = c.courtNumber; }));
      const rows = names.map(p => Object.assign(statsRow(p, st[p], rating[p] || 0), { court: courtOf[p] || null }));
      return sortByRating(rows, eventData.playerNames);
    }

    // Ennustettu siirto: nimi -> kenttänumero seuraavalla kierroksella (null jos ei vielä tuloksia)
    function projectedCourtMap(eventData) {
      if (!eventData || !eventData.courts || !eventData.courts.length) return null;
      const any = (eventData.rounds || []).some(r => r && r.results && Object.keys(r.results).length > 0);
      if (!any) return null;
      try {
        // Päätetyn tapahtuman näkymä: seuraava kenttäjako on jo arvottu, joten näytetään se ennusteen sijaan
        const { courts } = Array.isArray(eventData.closedNextCourts) ? { courts: eventData.closedNextCourts } : computeNextCycle(eventData);
        const m = {};
        courts.forEach(c => c.players.forEach(p => { m[p] = c.courtNumber; }));
        return m;
      } catch (e) { return null; }
    }

    // Pelaajan taukojen lukumäärä: päättyneet kierrokset + käynnissä olevan kierroksen jo pelatut erät
    function computeRestCountsLive(eventData) {
      const rc = {};
      (eventData.previousCycles || []).forEach(c => (c.courts || []).forEach(court => (court.rounds || []).forEach(r => {
        if (r && r.resting) rc[r.resting] = (rc[r.resting] || 0) + 1;
      })));
      (eventData.courts || []).forEach(court => (court.rounds || []).forEach((r, rIdx) => {
        if (r && r.resting && eventData.rounds && eventData.rounds[rIdx] && eventData.rounds[rIdx].results && eventData.rounds[rIdx].results[court.courtIndex]) rc[r.resting] = (rc[r.resting] || 0) + 1;
      }));
      return rc;
    }
    // Aloitustaso näytettäväksi, vaikka lähtötieto ei olisi käytössä luokituksessa
    function seedRatingMap(eventData) { return startLevelMap(eventData); }

    function recordStr(s) {
      if (s.ties === undefined && s.losses === undefined) return `${s.wins}/${s.played}`;
      return `${s.wins}–${s.ties || 0}–${s.losses || 0}`;
    }

    function computePlacementProgression(eventData) {
      const { playerNames } = eventData;
      const result = {};
      (playerNames || []).forEach(p => { result[p] = [null, null, null]; });
      for (let eräIdx = 0; eräIdx < 3; eräIdx++) {
        if (!hasAnyEräResults(eventData, eräIdx)) continue;
        const byCourt = computeEventStandingsByCourt(eventData, eräIdx);
        Object.values(byCourt).forEach(courtPlayers => {
          if (!Array.isArray(courtPlayers)) return;
          courtPlayers.forEach((s, i) => { if (result[s.name]) result[s.name][eräIdx] = i + 1; });
        });
      }
      return result;
    }

    function hasAnyEräResults(eventData, eräIdx) {
      const round = eventData?.rounds?.[eräIdx];
      if (!round?.results) return false;
      return Object.keys(round.results).length > 0;
    }

    function isCycleComplete(eventData) {
      if (!eventData || !eventData.rounds || !eventData.courts) return false;
      if (eventData.courts.length === 0) return false;
      for (let r = 0; r < 3; r++) {
        const round = eventData.rounds[r];
        if (!round || !round.results) return false;
        for (const court of eventData.courts) {
          if (!round.results[court.courtIndex]) return false;
        }
      }
      return true;
    }

    function computeRoundStatus(data) {
      if (!data || !data.courts || !data.rounds) return { totalEntered: 0, total: 0, currentRound: 1, completed: false, hasAny: false };
      const numCourts = data.courts.length;
      const total = 3 * numCourts;
      let totalEntered = 0, currentRound = 3, completed = true;
      for (let r = 0; r < 3; r++) {
        let roundEntered = 0;
        for (const court of data.courts) {
          if (data.rounds[r]?.results?.[court.courtIndex]) { roundEntered++; totalEntered++; }
        }
        if (roundEntered < numCourts) { if (completed) currentRound = r + 1; completed = false; }
      }
      return { totalEntered, total, currentRound, completed, hasAny: totalEntered > 0 };
    }

    // ---------- Paikallinen tietokanta (localStorage) ----------
    // Jäljittelee Firebase Realtime Databasen käyttäytymistä: tyhjät objektit/taulukot
    // katoavat, kielletyt avaimet aiheuttavat virheen, numeroavaimiset objektit palaavat taulukoina.
    // key: localStorage-avain. Testitila käyttää oletusta, "Vain tällä laitteella" -tapahtumat omaa avaintaan.
    function createLocalBackend(key = 'APPL_localdb', opts = {}) {
      const KEY = key;
      const LOCAL_UID = 'local-user';
      const listeners = new Set();
      const BAD_KEY = /[.$#\[\]\/]/;
      // Serialisoi luku-muokkaus-kirjoitus -kierrokset välilehtien välillä (kuten Firebasen atomiset kirjoitukset)
      const withLock = (fn) => (typeof navigator !== 'undefined' && navigator.locks && window.isSecureContext)
        ? navigator.locks.request(KEY + '_lock', async () => fn())
        : Promise.resolve().then(fn);
      const delay = () => !opts.noLatency && LOCAL_LATENCY > 0 ? new Promise(r => setTimeout(r, LOCAL_LATENCY)) : null;

      function readDb() { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) : {}; } catch (e) { return {}; } }
      function writeDb(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
      function parts(path) { return String(path || '').split('/').filter(Boolean); }
      function getAt(root, p) {
        let cur = root;
        for (const k of p) { if (cur == null || typeof cur !== 'object') return undefined; cur = cur[k]; }
        return cur;
      }
      function clean(v) {
        if (v === undefined || v === null) return undefined;
        if (typeof v === 'number' && !isFinite(v)) return undefined;
        if (Array.isArray(v)) { const out = v.map(clean); return out.every(x => x === undefined) ? undefined : out; }
        if (typeof v === 'object') {
          const out = {}; let any = false;
          for (const k of Object.keys(v)) {
            if (k === '' || BAD_KEY.test(k)) throw new Error(`Firebase: virheellinen avain "${k}"`);
            const c = clean(v[k]);
            if (c !== undefined) { out[k] = c; any = true; }
          }
          return any ? out : undefined;
        }
        return v;
      }
      function setIn(node, p, val) {
        if (p.length === 0) return val;
        const [k, ...rest] = p;
        const base = (node && typeof node === 'object') ? (Array.isArray(node) ? node.slice() : { ...node }) : {};
        const child = setIn(base[k], rest, val);
        if (child === undefined) { if (Array.isArray(base)) base[k] = undefined; else delete base[k]; }
        else base[k] = child;
        return clean(base);
      }
      function norm(v) {
        if (v === null || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(x => (x === undefined || x === null) ? null : norm(x));
        const keys = Object.keys(v);
        const out = {};
        keys.forEach(k => { out[k] = norm(v[k]); });
        if (keys.length && keys.every(k => /^(0|[1-9]\d*)$/.test(k))) {
          const max = Math.max(...keys.map(Number));
          if (max < keys.length * 2) {
            const arr = [];
            for (let i = 0; i <= max; i++) arr.push(String(i) in out ? out[String(i)] : null);
            return arr;
          }
        }
        return out;
      }
      function readNorm(path) {
        const raw = getAt(readDb(), parts(path));
        return raw === undefined ? null : norm(raw);
      }
      function notify() { [...listeners].forEach(l => l.check(false)); }

      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('storage', (e) => { if (e.key === KEY) notify(); });
      }

      return {
        mode: opts.mode || 'local',
        async ensureAuth() { return LOCAL_UID; },
        async reauth() {},
        uid() { return LOCAL_UID; },
        async get(path) { const w = delay(); if (w) await w; return JSON.parse(JSON.stringify(readNorm(path))); },
        async set(path, val) {
          const w = delay(); if (w) await w;
          return withLock(() => {
            const nd = setIn(readDb(), parts(path), clean(val));
            writeDb(nd || {}); notify();
          });
        },
        async update(path, obj) {
          const w = delay(); if (w) await w;
          return withLock(() => {
            let db = readDb();
            for (const [k, v] of Object.entries(obj)) {
              db = setIn(db, [...parts(path), ...parts(k)], clean(v)) || {};
            }
            writeDb(db); notify();
          });
        },
        async remove(path) {
          const w = delay(); if (w) await w;
          return withLock(() => {
            const nd = setIn(readDb(), parts(path), undefined);
            writeDb(nd || {}); notify();
          });
        },
        listen(path, cb) {
          const l = { active: true, last: undefined };
          l.check = (force) => {
            if (!l.active) return;
            const s = JSON.stringify(readNorm(path));
            if (force || s !== l.last) {
              l.last = s;
              try { cb(JSON.parse(s)); } catch (e) { console.error('Kuuntelija epäonnistui', e); }
            }
          };
          listeners.add(l);
          setTimeout(() => l.check(true), 0);
          return () => { l.active = false; listeners.delete(l); };
        },
        onConnection(cb) { cb(true); },
        async refresh(path) { return this.get(path); },
        _reset() { localStorage.removeItem(KEY); notify(); }
      };
    }
    // Pelaajan nimen vaihto. Palauttaa muuttuvat juuritason kentät (backend.update-muodossa): nimi vaihdetaan
    // kentistä, eristä, lepovuoroista, historiasta, sijoituksista, aloitusjärjestyksestä ja lepolaskureista.
    // nameChanges (vanha → uusi) kertoo muille laitteille, että niiden valitsema nimi on vaihtunut.
    function renamePlayerFields(ev, oldName, newName) {
      const KEYED = { restCounts: 1, lastRestCycle: 1, startLevels: 1, inactive: 1, genders: 1 };
      const SKIP = { name: 1, playerCode: 1, createdAt: 1, status: 1, organizerCode: 1, nameChanges: 1, useSeedPrior: 1, seedByCourt: 1, type: 1, settings: 1, autoCloseAt: 1 };
      const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
      const walk = (v) => {
        if (typeof v === 'string') return v === oldName ? newName : v;
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === 'object') { const r = {}; Object.keys(v).forEach(k => { r[k] = walk(v[k]); }); return r; }
        return v;
      };
      const out = {};
      Object.keys(ev || {}).forEach(k => {
        if (own(SKIP, k)) return;
        if (own(KEYED, k)) {
          const m = decodeMap(ev[k]);
          if (!own(m, oldName)) return;
          m[newName] = m[oldName]; delete m[oldName];
          out[k] = encodeMap(m);
          return;
        }
        const nv = walk(ev[k]);
        if (JSON.stringify(nv) !== JSON.stringify(ev[k])) out[k] = nv;
      });
      const nc = decodeMap(ev && ev.nameChanges);
      Object.keys(nc).forEach(k => { if (nc[k] === oldName) nc[k] = newName; });
      nc[oldName] = newName;
      delete nc[newName];
      out.nameChanges = encodeMap(nc);
      return out;
    }
    // Peruuttaneen pelaajan poisto tapahtumasta (5.37.0, Samuelin pyyntö 21.12.2026, Ameri/Mexi/King/Parit).
    // Vain Pois peleistä -listalla oleva pelaaja, joka ei ole ollut yhdessäkään ottelussa: pelatut ja arvotut ottelut
    // kuuluvat myös muille pelaajille, joten niitä ei muuteta. Poistaa nimen ja pelaajan tiedot: aloitustaso,
    // sukupuoli, pois-merkintä, taukomerkinnät, pelaamattomat parit, ratkaisujärjestys ja nimenvaihdot. Moottorin
    // lähtöjärjestykset (kocInitialOrder, americanoSlots) jäävät ennalleen, jotta muiden lähtökentät ja Amerin
    // aikataulu eivät muutu. -> { update } (backend.update-muodossa) tai { error }
    // Jos pelaaja on arvottu ensimmäisen kierroksen otteluun eikä kierrokselta ole vielä yhtään tulosta tai ohitusta
    // (Samuelin päätös 21.12.2026), ensimmäinen kierros arvotaan uudelleen ilman häntä: -> { update, redraw: true }.
    // opts: { rng, schedules } kuten mxNextRound.
    function mxRemovePlayerUpdate(ev, name, opts = {}) {
      const names = (ev && ev.playerNames) || [];
      if (!names.includes(name)) return { error: 'Pelaajaa ei löydy.' };
      if (!decodeMap(ev.inactive)[name]) return { error: `Siirrä ${name} ensin pois peleistä.` };
      const rounds = mxRounds(ev);
      const r = rounds.findIndex(x => x.matches.some(m => m.t1.includes(name) || m.t2.includes(name)));
      const firstOpen = rounds.length === 1 && !Object.keys((ev.results && ev.results[0]) || {}).length && !rounds[0].skipped.length;
      if (r >= 0 && !firstOpen) {
        const last = r === rounds.length - 1, sw = mxSwapCheck(ev, name);
        if (last && sw.ok && sw.slot.sit == null) {
          const ina = decodeMap(ev.inactive), sitters = rounds[r].sitOuts.filter(n => !ina[n]);
          return { error: `${name} on käynnissä olevan kierroksen ${r + 1} ottelussa (kenttä ${sw.slot.c + 1}). ` + (sitters.length
            ? 'Vaihda ensin hänen paikkansa tauolla olevan pelaajan kanssa (valitse hänet ja napauta tauolla olevaa), niin hänet voi poistaa.'
            : 'Kierroksella ei ole tauolla olevaa pelaajaa, jonka kanssa paikan voisi vaihtaa. Hänet voi poistaa vain, jos hän ei ole ollut yhdessäkään ottelussa.') };
        }
        return { error: `${name} on ollut ottelussa kierroksella ${r + 1}, joten häntä ei voi poistaa: ottelut ja tulokset kuuluvat myös muille pelaajille. ${name} pysyy Pois peleistä -listalla.` };
      }
      const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
      const update = { playerNames: names.filter(n => n !== name) };
      ['inactive', 'startLevels', 'genders'].forEach(k => { if (own(decodeMap(ev[k]), name)) update[k + '/' + encKey(name)] = null; });
      const games = ev.games && typeof ev.games === 'object' ? ev.games : {};
      Object.keys(games).forEach(k => {
        const so = games[k] && mxList(games[k].sitOuts);
        if (so && so.includes(name)) update[`games/${k}/sitOuts`] = so.filter(n => n !== name);
      });
      const pairs = ev.pairs && typeof ev.pairs === 'object' ? ev.pairs : {};
      Object.keys(pairs).forEach(id => { const q = pairs[id]; if (q && (q.a === name || q.b === name)) update['pairs/' + id] = null; });
      if (r >= 0) {
        // Ensimmäinen kierros uudelleen: tapahtuma ilman pelaajaa ja ilman kierroksia, moottorin tila alusta
        const next = Object.assign({}, ev, { playerNames: update.playerNames, games: [], results: {}, engine: {} });
        ['inactive', 'startLevels', 'genders'].forEach(k => { const m = decodeMap(ev[k]); delete m[name]; next[k] = encodeMap(m); });
        next.pairs = {}; Object.keys(pairs).forEach(id => { if (!own(update, 'pairs/' + id)) next.pairs[id] = pairs[id]; });
        const res = mxNextRound(next, { rng: opts.rng, schedules: opts.schedules });
        if (res.error) return { error: `${name} on arvottu ensimmäiselle kierrokselle, eikä kierrosta voi arpoa uudelleen ilman häntä: ${res.error}` };
        const g0 = mxList(ev.games)[0] || {};
        Object.keys(update).forEach(k => { if (k.startsWith('games/')) delete update[k]; });
        update.games = [Object.assign({}, res.round, g0.startedAt != null ? { startedAt: g0.startedAt } : {})];
        update.engine = res.engine;
        update.results = null;
      } else {
        const tb = mxList(ev.engine && ev.engine.tiebreakOrder);
        if (tb.includes(name)) update['engine/tiebreakOrder'] = tb.filter(n => n !== name);
      }
      const nc = decodeMap(ev.nameChanges);
      if (Object.keys(nc).some(k => k === name || nc[k] === name)) {
        Object.keys(nc).forEach(k => { if (k === name || nc[k] === name) delete nc[k]; });
        update.nameChanges = Object.keys(nc).length ? encodeMap(nc) : null;
      }
      return r >= 0 ? { update, redraw: true } : { update };
    }
    // Seuraa nimenvaihtoja (nameChanges) nykyiseen nimeen; null jos nimeä ei enää ole.
    function resolveRenamedPlayer(ev, name) {
      const names = (ev && ev.playerNames) || [];
      const nc = decodeMap(ev && ev.nameChanges);
      let n = name;
      for (let i = 0; i < 20 && n && !names.includes(n); i++) n = Object.prototype.hasOwnProperty.call(nc, n) ? nc[n] : null;
      return n && names.includes(n) ? n : null;
    }
    // ---------- Pelaajan aloitustaso (järjestäjän antama) ----------
    // Kenttäkoot kelpaavat, kun kenttiä on vähintään yksi ja jokaisella on 4 tai 5 pelaajaa.
    function validCourtSizes(sizes) { return Array.isArray(sizes) && sizes.length > 0 && sizes.every(n => n === 4 || n === 5); }
    // Taso luvuksi: "7", "7,5", "1200". Tyhjä = null, virheellinen = NaN.
    function parseLevel(raw) {
      const t = String(raw == null ? '' : raw).trim().replace(',', '.');
      if (!t) return null;
      if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return NaN;
      const v = Number(t);
      return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
    }
    // Rivi "Nimi;taso" -> { name, level, error }. Taso on vapaaehtoinen.
    // 5.25.0: sukupuolimerkintä (;M / ;N) sallitaan ja ohitetaan, jotta Parit-tapahtumasta kopioitu lista
    // (Nimi;M;1250) kelpaa myös muihin pelimuotoihin. Paluuarvossa gender ('M' | 'N' | null).
    function parsePlayerEntry(line) {
      const s = String(line || '');
      const i = s.indexOf(';');
      const name = (i >= 0 ? s.slice(0, i) : s).trim();
      let level = null, gender = null, error = playerNameError(name);
      if (i >= 0 && !error) {
        const toks = s.slice(i + 1).split(';').map(x => x.trim()).filter(Boolean);
        for (const tok of toks) {
          const low = tok.toLowerCase();
          const gg = ['m', 'mies'].includes(low) ? 'M' : ['n', 'nainen'].includes(low) ? 'N' : null;
          if (gg && !gender) { gender = gg; continue; }
          const lv = parseLevel(tok);
          if (lv != null && !Number.isNaN(lv) && level == null) { level = lv; continue; }
          error = `Pelaajan ${name} taso "${tok}" ei ole luku.`;
          break;
        }
      }
      return { name, level: error ? null : level, gender: error ? null : gender, error };
    }
    // Luonnin nimilista muille kuin Parit-muodolle (5.25.0): rivi per pelaaja. Jos listassa on paririvejä
    // (Kalle + Ville, Parit-tapahtumasta kopioitu), parit puretaan pelaajiksi ja toistuvat nimet yhdistetään
    // (ensimmäinen taso jää voimaan). Ilman paririvejä toistuva nimi jää virheeksi kuten ennen.
    function parseCreateList(raw) {
      const lines = String(raw || '').split('\n').map(x => x.trim()).filter(Boolean);
      if (!lines.some(l => l.includes('+'))) return lines.map(parsePlayerEntry);
      const out = [], at = {};
      lines.forEach(l => l.split('+').map(x => x.trim()).filter(Boolean).forEach(part => {
        const pe = parsePlayerEntry(part);
        if (!pe.error && at[pe.name] != null) {
          const prev = out[at[pe.name]];
          if (prev.level == null && pe.level != null) prev.level = pe.level;
          return;
        }
        if (!pe.error) at[pe.name] = out.length;
        out.push(pe);
      }));
      return out;
    }
    // Osallistujat tekstinä uuden tapahtuman luontia varten (5.25.0, Pelaajat-näkymän Kopioi).
    // data: { names (järjestyksessä), genders {nimi: 'M'|'N'}, levels {nimi: luku}, pairs [[a, b]] }
    // opts: { gender, level, pairs } -> rivit muodossa Nimi[;M|N][;taso]; parit "A + B" ensin, sitten parittomat.
    // Sama muoto kuin luonnin kentässä (pxParseCreate / parseCreateList), joten kopio kelpaa sellaisenaan.
    function formatParticipants(data, opts = {}) {
      const names = (data && data.names) || [], g = (data && data.genders) || {}, lv = (data && data.levels) || {};
      const inSet = new Set(names);
      const one = (n) => {
        let t = n;
        if (opts.gender && (g[n] === 'M' || g[n] === 'N')) t += ';' + g[n];
        if (opts.level && lv[n] != null && Number.isFinite(Number(lv[n]))) t += ';' + String(Number(lv[n]));
        return t;
      };
      const lines = [];
      const paired = new Set();
      if (opts.pairs) {
        const seen = new Set();
        ((data && data.pairs) || []).forEach(([a, b]) => {
          if (!inSet.has(a) || !inSet.has(b) || a === b) return;
          const key = [a, b].sort().join('\n');
          if (seen.has(key)) return;
          seen.add(key); paired.add(a); paired.add(b);
          lines.push(one(a) + ' + ' + one(b));
        });
      }
      names.forEach(n => { if (!paired.has(n)) lines.push(one(n)); });
      return lines.join('\n');
    }
    // Kenttäjärjestys tasojen mukaan: suurin taso ylimmälle kentälle. Tasattomat pysyvät annetussa
    // järjestyksessä tasollisten jälkeen. Jos kellään ei ole tasoa, järjestys on annettu järjestys.
    function orderByStartLevel(entries) {
      return entries.map((e, i) => ({ e, i })).sort((a, b) => {
        const la = a.e.level, lb = b.e.level;
        if (la == null && lb == null) return a.i - b.i;
        if (la == null) return 1;
        if (lb == null) return -1;
        return lb - la || a.i - b.i;
      }).map(x => x.e);
    }
    function levelLabel(v) { return v == null || !Number.isFinite(v) ? '' : String(v).replace('.', ','); }
    // ---- Tapahtuman päättäminen ----
    // Tapahtuma päättyy automaattisesti seuraavana päivänä: ensimmäisenä keskiyönä (Suomen aikaa)
    // luonnin tai järjestäjän uudelleenavauksen jälkeen. Järjestäjä voi päättää sen myös käsin.
    const EVENT_TZ = 'Europe/Helsinki';
    function tzOffsetMs(ms, tz) {
      const p = {};
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
        .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
    }
    // Seuraava keskiyö (00:00 Suomen aikaa) hetken ms jälkeen, millisekunteina
    function nextMidnightMs(ms, tz = EVENT_TZ) {
      const local = new Date(ms + tzOffsetMs(ms, tz));
      const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1);
      let t = guess - tzOffsetMs(guess, tz);
      t = guess - tzOffsetMs(t, tz); // kesäaikasiirtymän korjaus
      return t;
    }
    function eventAutoCloseAt(d) {
      if (!d) return null;
      if (Number.isFinite(d.autoCloseAt)) return d.autoCloseAt;
      const c = Date.parse(d.createdAt || '');
      return Number.isFinite(c) ? nextMidnightMs(c) : null;
    }
    function isEventClosed(d, now) {
      if (!d) return false;
      if (d.status === 'closed') return true;
      const t = eventAutoCloseAt(d);
      return t != null && now >= t;
    }
    // ---------- Pelimuodot americano, mexicano ja kunkku (Mexi-sovelluksen logiikka nimipohjaisena) ----------
    // Tietomalli events/{koodi}: type, playerNames, inactive {encKey(nimi): true}, startLevels, useSeedPrior,
    // settings {courts, scoring 'points'|'win', winningScore, pointsMode 'total'|'to'|'free', pairingMode '1+4'|'1+3'},
    // games [{sitOuts: [nimi], matches: [{t1: [nimi, nimi], t2: [nimi, nimi]}], skipped {kenttä: true}}] (kierrokset, vain järjestäjä kirjoittaa),
    // results {kierros: {kenttä: {team1Score, team2Score, timestamp, by}}} (pelaajat kirjoittavat, by = kirjaaja),
    // engine {tiebreakOrder, americanoSlots, americanoStart, americanoBlock, kocInitialOrder, switchedTo, switchedAt}.
    // Viimeinen kierros on käynnissä oleva.
    // Pelkkä voittaja -tilassa tulos on 1–0 tai 1–1 (tasapeli), ja tason laskennassa erä on pistesuhde WIN_ONLY_Y.
    const EVENT_TYPES = ['americano', 'mexicano', 'kunkku', 'parisarja', 'kisa']; // 5.19.0: järjestys = luontilomakkeen järjestys
    const EVENT_TYPE_LABELS = { kisa: '3-erää', americano: 'Ameri', mexicano: 'Mexi', kunkku: 'King', parisarja: 'Parit' }; // 5.19.0: vain näyttönimet, tyyppitunnisteet ennallaan
    const WIN_ONLY_Y = 0.6;
    const MX_MAX_SCORE = 99;
    const MX_POINTS_MODES = ['total', 'to', 'free'];

    function eventType(ev) { return ev && EVENT_TYPES.includes(ev.type) ? ev.type : 'kisa'; }
    function isMxEvent(ev) { return eventType(ev) !== 'kisa'; }
    function mxSettings(ev) {
      const s = (ev && ev.settings) || {};
      const ws = Math.floor(Number(s.winningScore));
      const winningScore = ws > 0 && ws <= MX_MAX_SCORE ? ws : 0;
      // Pisteytystapa: 'total' = pisteitä yhteensä winningScore, 'to' = voittoon winningScore, 'free' = vapaa (aika tms.).
      // Vanhoissa tapahtumissa pointsMode puuttuu: voittopisteitä ei ole tarkistettu, joten ne ovat vapaita.
      const pm = MX_POINTS_MODES.includes(s.pointsMode) ? s.pointsMode : 'free';
      return {
        courts: Math.max(1, Math.floor(Number(s.courts)) || 1),
        scoring: s.scoring === 'win' ? 'win' : 'points',
        winningScore,
        pointsMode: winningScore ? pm : 'free',
        pairingMode: s.pairingMode === '1+3' ? '1+3' : '1+4',
        pxCross: s.pxCross === true || s.pxMix === true,
        // Parit + yksilöt (5.29.0): kiinteiden parien yhteispelien tavoiteosuus ja kemiabonus
        pxMix: s.pxMix === true,
        pxTarget: PX_TARGETS.includes(Number(s.pxTarget)) ? Number(s.pxTarget) : 0.75,
        pxChem: s.pxChem in PX_CHEM ? s.pxChem : 'low'
      };
    }
    // Pisteytystavan kuvaus pelaajille, esim. "Pelataan yhteensä 24 pistettä". Tyhjä = ei tavoitetta.
    function mxTargetLabel(ev) {
      const s = mxSettings(ev);
      if (s.scoring === 'win') return 'Kirjataan voittaja';
      if (s.pointsMode === 'total') return `Pelataan yhteensä ${s.winningScore} pistettä`;
      if (s.pointsMode === 'to') return `Pelataan ${s.winningScore} pisteeseen`;
      return '';
    }
    function mxActiveNames(ev) {
      const ina = decodeMap(ev && ev.inactive);
      return ((ev && ev.playerNames) || []).filter(p => !ina[p]);
    }
    // Pelimoottori seuraavalle kierrokselle: americano, joka on jatkunut mexicanona (yli 15 pelaajaa), on 'mexicano'
    function mxEngineType(ev) {
      const t = eventType(ev);
      return t === 'americano' && ev && ev.engine && ev.engine.switchedTo === 'mexicano' ? 'mexicano' : t;
    }
    function mxFormatLabel(ev) {
      const t = eventType(ev);
      if (t === 'parisarja' && mxSettings(ev).pxMix) return EVENT_TYPE_LABELS[t] + ' + yksilöt';
      return mxEngineType(ev) !== t ? `${EVENT_TYPE_LABELS[t]} → ${EVENT_TYPE_LABELS[mxEngineType(ev)]}` : EVENT_TYPE_LABELS[t];
    }
    // Firebase palauttaa taulukon olioksi, jos siinä on aukkoja, ja jättää tyhjät taulukot pois
    function mxList(v) { return Array.isArray(v) ? v.filter(x => x != null) : (v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a - b).map(k => v[k]).filter(x => x != null) : []); }
    // Ohitetut kentät (järjestäjä: peliä ei pelattu): games/{kierros}/skipped/{kenttä} = true
    function mxSkipList(v) {
      if (!v || typeof v !== 'object') return [];
      return Object.keys(v).filter(k => v[k]).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
    }
    function mxRounds(ev) {
      return mxList(ev && ev.games).map(g => ({
        sitOuts: mxList(g.sitOuts),
        matches: mxList(g.matches).map(m => Object.assign({ t1: mxList(m.t1), t2: mxList(m.t2) },
          m.series ? { series: m.series, p1: m.p1 || null, p2: m.p2 || null } : {})),
        skipped: mxSkipList(g.skipped)
      }));
    }
    function mxSkipped(ev, r, c) {
      const g = mxList(ev && ev.games)[r];
      return !!(g && g.skipped && g.skipped[c]);
    }
    // Kirjattu tulos sellaisenaan (myös ohitetulla kentällä): { a, b, by, timestamp } tai null
    function mxResultInfo(ev, r, c) {
      const rr = ev && ev.results && ev.results[r];
      const x = rr && rr[c];
      if (!x) return null;
      const a = Number(x.team1Score), b = Number(x.team2Score);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      return { a, b, by: typeof x.by === 'string' ? x.by : null, timestamp: x.timestamp || null };
    }
    // Laskentaan otettava tulos: ohitettu kenttä ei ole tulos
    function mxResult(ev, r, c) {
      if (mxSkipped(ev, r, c)) return null;
      const x = mxResultInfo(ev, r, c);
      return x ? { a: x.a, b: x.b } : null;
    }
    function mxRoundComplete(ev, r) {
      const round = mxRounds(ev)[r];
      return !!round && round.matches.length > 0 && round.matches.every((m, c) => !!mxResult(ev, r, c) || mxSkipped(ev, r, c));
    }
    // Aiemmat kierrokset, joista puuttuu tulos (ei kirjattu eikä ohitettu): kierrosten indeksit
    function mxIncompleteRounds(ev) {
      const rounds = mxRounds(ev), out = [];
      for (let r = 0; r < rounds.length - 1; r++) if (!mxRoundComplete(ev, r)) out.push(r);
      return out;
    }
    // Päätetyn tapahtuman näkymä (5.18.0): jos tapahtuma on päätetty ja viimeisin kierros on jo arvottu, mutta siihen ei
    // ole kirjattu yhtään tulosta (eikä ohitettu kenttää), kaikki näkymät näyttävät edellisen, pelatun kierroksen.
    // Tietokantaan ei kirjoiteta mitään: kun järjestäjä avaa tapahtuman, arvottu kierros näkyy taas sellaisenaan.
    // Palauttaa kopion, jossa shownClosedRound = näytetyn kierroksen indeksi, tai alkuperäisen olion, jos muutosta ei tarvita.
    // Kisa: kentät ja erät otetaan previousCycles-listan viimeisestä kierroksesta (closedArchivedCycle = sen indeksi,
    // closedNextCourts = jo arvottu seuraava kenttäjako siirtoennusteeksi).
    function closedDisplayEvent(ev, now) {
      if (!ev || !isEventClosed(ev, now)) return ev;
      if (isMxEvent(ev)) {
        const games = mxList(ev.games), r = games.length - 1;
        if (r < 1) return ev;
        const g = games[r], res = ev.results && ev.results[r];
        const anyRes = !!(res && typeof res === 'object' && Object.keys(res).some(k => res[k]));
        const anySkip = mxSkipList(g && g.skipped).length > 0;
        if (anyRes || anySkip) return ev;
        return Object.assign({}, ev, { games: games.slice(0, r), shownClosedRound: r - 1 });
      }
      const cycles = Array.isArray(ev.previousCycles) ? ev.previousCycles : mxList(ev.previousCycles);
      if (!cycles.length) return ev;
      const any = (ev.rounds || []).some(x => x && x.results && Object.keys(x.results).some(k => x.results[k]));
      if (any) return ev;
      const last = cycles[cycles.length - 1];
      if (!last || !Array.isArray(last.courts) || !last.courts.length) return ev;
      return Object.assign({}, ev, {
        courts: last.courts, rounds: last.rounds || [0, 1, 2].map(i => ({ roundIndex: i, results: {} })),
        previousCycles: cycles.slice(0, -1), shownClosedRound: cycles.length - 1,
        closedArchivedCycle: cycles.length - 1, closedNextCourts: ev.courts || []
      });
    }
    // Pelatut erät tason laskentaan ja tilastoihin. opts.maxRound: vain tähän kierrokseen asti.
    function mxGames(ev, opts = {}) {
      const wo = mxSettings(ev).scoring === 'win';
      const g = [];
      mxRounds(ev).forEach((round, r) => {
        if (opts.maxRound !== undefined && r > opts.maxRound) return;
        round.matches.forEach((m, c) => {
          const res = mxResult(ev, r, c);
          if (!res) return;
          g.push(Object.assign({ t1: m.t1, t2: m.t2, a: res.a, b: res.b, round: r, court: c }, wo ? { wo: true } : {}));
        });
      });
      return g;
    }
    // Aloituskentät tason ryhmittelyyn (levelPriorMap): mexicano ja kunkku = ensimmäisen kierroksen kentät,
    // americano (tai ennen ensimmäistä kierrosta) = jokainen pelaaja omana ryhmänään, eli tasot sellaisenaan.
    function mxStartCourts(ev) {
      const first = mxRounds(ev)[0];
      if (eventType(ev) !== 'americano' && first && first.matches.length) {
        return first.matches.map((m, i) => ({ courtNumber: i + 1, players: m.t1.concat(m.t2) }));
      }
      return ((ev && ev.playerNames) || []).map((p, i) => ({ courtNumber: i + 1, players: [p] }));
    }

    function mxShuffled(arr, rng) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    }
    // Aloitusjärjestys (vahvin ensin): annetun tason mukaan, tasottomat perään satunnaisessa järjestyksessä.
    // Sama taso -> satunnainen järjestys keskenään.
    function mxStartOrder(ev, rng = Math.random) {
      const lv = decodeMap(ev && ev.startLevels);
      const has = p => typeof lv[p] === 'number' && Number.isFinite(lv[p]);
      const base = mxShuffled((ev && ev.playerNames) || [], rng);
      return base.map((p, i) => ({ p, i })).sort((x, y) => {
        const hx = has(x.p), hy = has(y.p);
        if (hx !== hy) return hx ? -1 : 1;
        if (hx && lv[y.p] !== lv[x.p]) return lv[y.p] - lv[x.p];
        return x.i - y.i;
      }).map(o => o.p);
    }
    // Tasapelien ratkaisujärjestys: säilyy kierroksesta toiseen, uudet pelaajat arvotaan loppuun.
    // Ensimmäisellä kerralla edellisen kierroksen tauolla olleet viimeisiksi (kuten Mexissä).
    function mxTiebreak(prev, active, lastSitOuts, rng) {
      const set = new Set(active);
      const p = mxList(prev).filter(x => set.has(x));
      if (p.length) return p.concat(mxShuffled(active.filter(x => !p.includes(x)), rng));
      const all = mxShuffled(active, rng), last = lastSitOuts || [];
      return all.filter(x => !last.includes(x)).concat(all.filter(x => last.includes(x)));
    }
    // Tauolle: vähiten taukoja pitäneet ensin, tasatilanteessa ratkaisujärjestys. Ei vielä pelannut ei jää tauolle.
    function mxPickSitOuts(active, rounds, sitOutCount, tiebreakOrder) {
      const cnt = {}, played = {}, tie = {};
      rounds.forEach(r => {
        r.sitOuts.forEach(p => { cnt[p] = (cnt[p] || 0) + 1; });
        r.matches.forEach(m => m.t1.concat(m.t2).forEach(p => { played[p] = true; }));
      });
      tiebreakOrder.forEach((p, i) => { tie[p] = i; });
      const tp = p => tie[p] !== undefined ? tie[p] : 9999;
      const key = p => (played[p] ? (cnt[p] || 0) * 10000 : 1e9) + tp(p);
      const sorted = active.slice().sort((a, b) => key(a) - key(b));
      return { sitOuts: sorted.slice(0, sitOutCount), playing: sorted.slice(sitOutCount), tie: tp };
    }
    // Parien toistot: kuinka monta kertaa kukin pari on pelannut yhdessä
    const mxPairKey = (a, b) => (a < b ? a + '\u0001' + b : b + '\u0001' + a);
    function mxPartnerCounts(rounds) {
      const pc = {};
      rounds.forEach(r => r.matches.forEach(m => [m.t1, m.t2].forEach(t => {
        if (t.length === 2) { const k = mxPairKey(t[0], t[1]); pc[k] = (pc[k] || 0) + 1; }
      })));
      return pc;
    }

    // Americano: kiinteä aikataulu pelaajamäärän mukaan. Pelaajat arvotaan aikataulun paikoille (ei tasoa).
    // Lohkon jälkeen ja pelaajamäärän muuttuessa aikataulu alkaa alusta, ja paikat valitaan niin, että jo pelanneet
    // parit toistuvat mahdollisimman vähän (paras MX_AMERICANO_TRIES arvonnasta).
    const MX_AMERICANO_TRIES = 300;
    function mxAmericanoSlots(active, sch, rounds, rng) {
      const pc = mxPartnerCounts(rounds);
      if (!Object.keys(pc).length) return mxShuffled(active, rng);
      let best = null, bestCost = Infinity;
      for (let t = 0; t < MX_AMERICANO_TRIES && bestCost > 0; t++) {
        const s = mxShuffled(active, rng);
        let cost = 0;
        sch.forEach(round => round.forEach(md => {
          const x = pc[mxPairKey(s[md[0]], s[md[1]])] || 0, y = pc[mxPairKey(s[md[2]], s[md[3]])] || 0;
          cost += x * x + y * y;
        }));
        if (cost < bestCost) { bestCost = cost; best = s; }
      }
      return best;
    }
    function mxAmericanoRound(ev, rounds, rng, schedules) {
      const active = mxActiveNames(ev), n = active.length;
      const sch = schedules && schedules[n];
      if (!sch || !sch.length) return { error: n > 15 ? `Ameri on enintään 15 pelaajalle (nyt ${n}). Jatka 3-erää- tai Mexi-muodossa hallinnasta.` : `Amerin aikataulu on 4–15 pelaajalle (nyt ${n}).` };
      const len = sch.length, e = (ev && ev.engine) || {}, set = new Set(active);
      const prevSlots = mxList(e.americanoSlots), prevMap = mxList(e.americanoMapping);
      let slots = null, start = rounds.length;
      if (prevSlots.length === n && prevSlots.every(p => set.has(p))) {
        slots = prevSlots; start = Number.isInteger(e.americanoStart) ? e.americanoStart : 0;
      } else if (!prevSlots.length && prevMap.length === n && rounds.length) {
        slots = prevMap.map(i => active[i]); start = 0; // ennen versiota 5.2.0 luotu tapahtuma
      }
      const k = rounds.length - start, inBlock = k % len, block = Math.floor(k / len);
      if (!slots || (inBlock === 0 && block !== e.americanoBlock)) slots = mxAmericanoSlots(active, sch, rounds, rng);
      const matches = sch[inBlock].map(md => ({ t1: [slots[md[0]], slots[md[1]]], t2: [slots[md[2]], slots[md[3]]] }));
      const playing = new Set(matches.flatMap(m => m.t1.concat(m.t2)));
      return { round: { sitOuts: active.filter(p => !playing.has(p)), matches }, engine: { americanoSlots: slots, americanoStart: start, americanoBlock: block } };
    }
    // Americanon aikataulun tila käynnissä olevalla kierroksella: { round (1..len), len } tai null
    function mxAmericanoInfo(ev, schedules) {
      if (mxEngineType(ev) !== 'americano') return null;
      const e = (ev && ev.engine) || {}, slots = mxList(e.americanoSlots).length || mxList(e.americanoMapping).length;
      const all = schedules || (typeof AMERICANO_SCHEDULES !== 'undefined' ? AMERICANO_SCHEDULES : null);
      const sch = all ? all[slots] : null;
      const cur = mxRounds(ev).length - 1;
      if (!sch || cur < 0) return null;
      const start = Number.isInteger(e.americanoStart) ? e.americanoStart : 0;
      return { round: ((cur - start) % sch.length) + 1, len: sch.length };
    }

    // Mexicano sijoituksen mukaan (Samuelin päätös 6.12.2026, kuten klassisessa mexicanossa): pelaajat järjestetään
    // sijoituksen (mxStandings: voittoprosentti, piste-eron keskiarvo) mukaan ja jaetaan neljän ryhmiin, kärki kentälle 1.
    // Tasatilanteet (esim. ensimmäinen kierros, ei vielä pelejä) ratkaisee aloitustaso, sitten ratkaisujärjestys.
    // Toistojen esto (5.2.0): jos sama nelikko pelasi edellisellä kierroksella, rajalla olevat pelaajat vaihtavat kenttää;
    // ryhmän sisällä valitaan paritus, jossa parit ovat pelanneet yhdessä vähiten (asetettu 1+4 / 1+3 ensisijainen).
    function mxGroupPairing(g, pc, pref) {
      const opts = [[[g[0], g[3]], [g[1], g[2]]], [[g[0], g[2]], [g[1], g[3]]], [[g[0], g[1]], [g[2], g[3]]]];
      const order = pref === '1+3' ? [1, 0, 2] : [0, 1, 2];
      let best = null, bestCost = Infinity;
      order.forEach((i, rank) => {
        const rep = opts[i].reduce((s, t) => s + (pc[mxPairKey(t[0], t[1])] || 0), 0);
        const cost = rep * 10 + (i === 2 ? 15 : rank); // 1+2 vastaan 3+4 vain, jos muut toistaisivat selvästi
        if (cost < bestCost) { bestCost = cost; best = opts[i]; }
      });
      return { t1: best[0], t2: best[1] };
    }
    const mxFourKey = (ps) => ps.slice().sort().join('\u0001');
    function mxMexicanoRound(ev, rounds, rng) {
      const s = mxSettings(ev), active = mxActiveNames(ev);
      const sitOutCount = active.length - s.courts * 4;
      if (sitOutCount < 0) return { error: `${s.courts} kenttää tarvitsee vähintään ${s.courts * 4} aktiivista pelaajaa (nyt ${active.length}).` };
      const e = (ev && ev.engine) || {};
      const last = rounds.length ? rounds[rounds.length - 1].sitOuts : [];
      const tiebreakOrder = mxTiebreak(e.tiebreakOrder, active, last, rng);
      const { sitOuts, playing, tie } = mxPickSitOuts(active, rounds, sitOutCount, tiebreakOrder);
      const rows = mxStandings(ev), pos = {};
      rows.forEach((x, i) => { pos[x.name] = i; });
      const rowOf = {}; rows.forEach(x => { rowOf[x.name] = x; });
      const lv = decodeMap(ev && ev.startLevels);
      const lev = p => (typeof lv[p] === 'number' && Number.isFinite(lv[p]) ? lv[p] : -Infinity);
      const same = (x, y) => x && y && x.ranked === y.ranked && Math.abs(x.winRate - y.winRate) < 1e-9 && Math.abs(x.avgPointDiff - y.avgPointDiff) < 1e-9;
      playing.sort((a, b) => {
        const ra = rowOf[a], rb = rowOf[b];
        if (!same(ra, rb)) return (pos[a] ?? 1e9) - (pos[b] ?? 1e9);
        if (lev(a) !== lev(b)) return lev(b) - lev(a);
        return tie(a) - tie(b);
      });
      const groups = [];
      for (let c = 0; c < s.courts; c++) groups.push(playing.slice(c * 4, c * 4 + 4));
      const prevFours = new Set(rounds.length ? rounds[rounds.length - 1].matches.map(m => mxFourKey(m.t1.concat(m.t2))) : []);
      for (let c = 0; c < groups.length && groups.length > 1; c++) {
        if (!prevFours.has(mxFourKey(groups[c]))) continue;
        if (c < groups.length - 1) { const t = groups[c][3]; groups[c][3] = groups[c + 1][0]; groups[c + 1][0] = t; }
        else { const t = groups[c][0]; groups[c][0] = groups[c - 1][3]; groups[c - 1][3] = t; }
      }
      const pc = mxPartnerCounts(rounds);
      const matches = groups.map(g => mxGroupPairing(g, pc, s.pairingMode));
      return { round: { sitOuts, matches }, engine: { tiebreakOrder } };
    }

    // Kunkku: voittajat nousevat kentän ylöspäin, häviäjät putoavat (kenttä 1 = ylin). Tasapeli ei siirrä.
    // Lähtökentät aloitustason mukaan (kocInitialOrder, neljä pelaajaa kentälle), tasottomat arvotaan.
    // Myöhemmin lisätty pelaaja aloittaa alimmalta kentältä.
    function mxKunkkuLevels(ev, rounds, courts, initialOrder) {
      const lv = {};
      initialOrder.forEach((p, i) => { lv[p] = Math.min(courts, Math.floor(i / 4) + 1); });
      ((ev && ev.playerNames) || []).forEach(p => { if (lv[p] === undefined) lv[p] = courts; });
      rounds.forEach((round, r) => {
        const next = Object.assign({}, lv);
        round.matches.forEach((m, ci) => {
          const res = mxResult(ev, r, ci);
          if (!res || res.a === res.b) return;
          const win = res.a > res.b ? m.t1 : m.t2, lose = res.a > res.b ? m.t2 : m.t1;
          win.forEach(p => { next[p] = Math.max(1, ci); });
          lose.forEach(p => { next[p] = Math.min(courts, ci + 2); });
        });
        Object.assign(lv, next);
      });
      return lv;
    }
    function mxKunkkuRound(ev, rounds, rng) {
      const s = mxSettings(ev), active = mxActiveNames(ev), courts = s.courts;
      if (courts < 2) return { error: 'King tarvitsee vähintään 2 kenttää.' };
      const sitOutCount = active.length - courts * 4;
      if (sitOutCount < 0) return { error: `${courts} kenttää tarvitsee vähintään ${courts * 4} aktiivista pelaajaa (nyt ${active.length}).` };
      const e = (ev && ev.engine) || {};
      let initial = mxList(e.kocInitialOrder);
      if (!initial.length) initial = mxStartOrder(ev, rng);
      const lv = mxKunkkuLevels(ev, rounds, courts, initial);
      const tiebreakOrder = mxTiebreak(e.tiebreakOrder, active, [], rng);
      const { sitOuts, playing, tie } = mxPickSitOuts(active, rounds, sitOutCount, tiebreakOrder);
      playing.sort((a, b) => lv[a] - lv[b] || tie(a) - tie(b));
      // Viimeisin kenttä, jolla pelaaja pelasi (parit sekoitetaan niin, että samalta kentältä tulleet eivät ole pari)
      const lastCourt = (p) => {
        for (let r = rounds.length - 1; r >= 0; r--) {
          const ci = rounds[r].matches.findIndex(m => m.t1.includes(p) || m.t2.includes(p));
          if (ci >= 0) return ci + 1;
        }
        return lv[p];
      };
      const order = {}; ((ev && ev.playerNames) || []).forEach((p, i) => { order[p] = i; });
      const matches = [];
      for (let c = 0; c < courts; c++) {
        const g = playing.slice(c * 4, c * 4 + 4).map(p => ({ p, from: lastCourt(p) }));
        g.sort((a, b) => a.from - b.from || order[a.p] - order[b.p]);
        matches.push({ t1: [g[0].p, g[2].p], t2: [g[1].p, g[3].p] });
      }
      return { round: { sitOuts, matches }, engine: { tiebreakOrder, kocInitialOrder: initial } };
    }
    // Kunkut: viimeisimmän ratkaistun kenttä 1 -pelin voittajat. { round, names } tai null.
    function mxKunkkuChampions(ev) {
      if (eventType(ev) !== 'kunkku') return null;
      const rounds = mxRounds(ev);
      for (let r = rounds.length - 1; r >= 0; r--) {
        const m = rounds[r].matches[0], res = mxResult(ev, r, 0);
        if (m && res && res.a !== res.b) return { round: r, names: res.a > res.b ? m.t1 : m.t2 };
      }
      return null;
    }

    // ---------- Parisarja (5.7.0): kiinteät parit, sarjat miehet / seka / naiset ----------
    // Lisäkentät events/{koodi}: genders {encKey(nimi): 'M' | 'N'}, pairs {id: {a, b, from, to?}}. from = ensimmäinen
    // kierros (indeksi), jolla pari voi pelata, to = kierros, josta alkaen pari ei enää pelaa (poistettu pari, jolla on
    // pelejä). Sarja tulee parin pelaajien sukupuolesta: kaksi miestä = M, kaksi naista = N, mies + nainen = S.
    // Ottelussa lisäksi series ja parien id:t p1, p2. Pelaajalla voi olla useita pareja, myös samassa sarjassa
    // (Samuelin päätös 10.12.2026), mutta kierroksella kukin pelaa enintään yhdessä ottelussa.
    const PX_SERIES = ['M', 'S', 'N'];
    const PX_SERIES_LABELS = { M: 'Miehet', S: 'Seka', N: 'Naiset', A: 'Kaikki parit' };
    // Kaikki parit -tila (5.9.0, settings.pxCross): mikä tahansa pari voi pelata mitä tahansa paria vastaan. Ottelun
    // series on silloin 'A', ja parisijoitus on yksi yhteinen lista (avain 'A').
    const PX_CROSS = 'A';
    function pxCross(ev) { return isPxEvent(ev) && mxSettings(ev).pxCross; }
    // Joukkueen sarja pelaajien sukupuolesta (M, S tai N)
    function pxTeamSeries(ev, t) { const g = pxGenders(ev); return pxSeriesOf(g[t[0]], g[t[1]]); }
    // Ottelun sarjan nimi näkymiin: sama sarja -> "Miehet", eri sarjat -> "Miehet – Seka"
    function pxMatchLabel(ev, m) {
      if (!m || !m.series) return '';
      if (m.series !== PX_CROSS) return PX_SERIES_LABELS[m.series] || '';
      const a = pxTeamSeries(ev, m.t1), b = pxTeamSeries(ev, m.t2);
      if (!a || !b) return '';
      if (a === b) return PX_SERIES_LABELS[a];
      const [x, y] = PX_SERIES.indexOf(a) < PX_SERIES.indexOf(b) ? [a, b] : [b, a];
      return PX_SERIES_LABELS[x] + ' – ' + PX_SERIES_LABELS[y];
    }
    // Merkintäväri: sama sarja -> sarjan kirjain, muuten 'A'
    function pxMatchClass(ev, m) {
      if (!m || !m.series) return '';
      if (m.series !== PX_CROSS) return m.series;
      const a = pxTeamSeries(ev, m.t1), b = pxTeamSeries(ev, m.t2);
      return a && a === b ? a : PX_CROSS;
    }
    const PX_MAX_NODES = 400000;
    function isPxEvent(ev) { return eventType(ev) === 'parisarja'; }
    // Parisarja, jonka ensimmäistä kierrosta ei ole vielä aloitettu (järjestäjä muodostaa parit, 5.12.0)
    function pxNotStarted(ev) { return isPxEvent(ev) && mxRounds(ev).length === 0; }
    // Aloituksen yhteenveto: voimassa olevat parit sarjoittain ja aktiiviset pelaajat ilman paria
    // -> { counts: { M, S, N }, pairs, unpaired: [nimi] }
    function pxStartSummary(ev) {
      const r = mxRounds(ev).length, act = pxActivePairs(ev, r), counts = { M: 0, S: 0, N: 0 };
      act.forEach(p => { counts[p.series]++; });
      const inPair = new Set(act.flatMap(p => [p.a, p.b]));
      return { counts, pairs: act.length, unpaired: mxActiveNames(ev).filter(n => !inPair.has(n)) };
    }
    // Käyttääkö pelimuoto aloitustasoa (mexicano ja kunkku). Americanossa ja parisarjassa ei tasoja.
    function mxUsesLevels(ev) { const t = eventType(ev); return t === 'mexicano' || t === 'kunkku'; }
    function pxGenders(ev) {
      const g = decodeMap(ev && ev.genders), out = {};
      Object.keys(g).forEach(k => { if (g[k] === 'M' || g[k] === 'N') out[k] = g[k]; });
      return out;
    }
    function pxSeriesOf(ga, gb) { return (ga === 'M' || ga === 'N') && (gb === 'M' || gb === 'N') ? (ga === gb ? ga : 'S') : null; }
    const pxIdNum = (id) => { const n = parseInt(String(id).replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : 1e9; };
    // Kaikki parit (myös poistetut): [{ id, a, b, from, to, series }] id:n mukaan järjestettynä
    function pxPairs(ev) {
      const g = pxGenders(ev), raw = ev && ev.pairs && typeof ev.pairs === 'object' ? ev.pairs : {};
      return Object.keys(raw).filter(k => raw[k] && typeof raw[k].a === 'string' && typeof raw[k].b === 'string').map(id => {
        const x = raw[id];
        return { id, a: x.a, b: x.b, from: Math.max(0, Math.floor(Number(x.from)) || 0), to: Number.isInteger(x.to) ? x.to : null, series: pxSeriesOf(g[x.a], g[x.b]) };
      }).sort((x, y) => pxIdNum(x.id) - pxIdNum(y.id) || (x.id < y.id ? -1 : 1));
    }
    const pxPairLabel = (p) => p ? `${p.a} + ${p.b}` : '';
    // Parien yhteistaso (5.28.0, Samuelin pyyntö 18.12.2026, vain järjestäjän Pelaajat-näkymä): summa = pelaajien
    // tasojen summa (null, jos jommaltakummalta puuttuu taso). Keskiarvo lasketaan listan aktiivisista pareista, joilla
    // on taso (isActive(p), oletus kaikki); low = summa yli PX_LEVEL_LOW_SHARE alle keskiarvon.
    // -> { byId: { id: { sum, low } }, mean, sorted } ; sorted: aktiiviset summan mukaan laskevasti (tasoton viimeisenä,
    // tasatilanteessa alkuperäinen järjestys), lopettaneet perässä.
    const PX_LEVEL_LOW_SHARE = 0.2;
    function pxPairLevels(pairs, levels, isActive) {
      const lv = levels || {}, act = isActive || (() => true), byId = {};
      const num = (n) => { const v = lv[n]; return typeof v === 'number' && Number.isFinite(v) ? v : null; };
      (pairs || []).forEach(p => {
        const a = num(p.a), b = num(p.b);
        byId[p.id] = { sum: a != null && b != null ? Math.round((a + b) * 100) / 100 : null, low: false };
      });
      const known = (pairs || []).filter(p => act(p) && byId[p.id].sum != null);
      const mean = known.length ? known.reduce((s, p) => s + byId[p.id].sum, 0) / known.length : null;
      if (mean != null && mean > 0) known.forEach(p => { byId[p.id].low = byId[p.id].sum < mean * (1 - PX_LEVEL_LOW_SHARE); });
      const idx = new Map((pairs || []).map((p, i) => [p.id, i]));
      const key = (p) => byId[p.id].sum == null ? -Infinity : byId[p.id].sum;
      const sorted = (pairs || []).slice().sort((x, y) => (act(x) ? 0 : 1) - (act(y) ? 0 : 1) || key(y) - key(x) || idx.get(x.id) - idx.get(y.id));
      return { byId, mean, sorted };
    }
    // Nimet aakkosjärjestykseen (Kuka olet -valinnat, 5.28.0)
    const namesAlpha = (list) => (list || []).slice().sort((x, y) => String(x).localeCompare(String(y), 'fi', { sensitivity: 'base' }) || (x < y ? -1 : x > y ? 1 : 0));
    // Korvaava pari (5.14.0, K4): kesken tapahtuman muodostettu pari, jonka toisella pelaajalla oli jo aiemmin pari
    // pelaajan kanssa, joka on nyt pois peleistä tai jonka kanssa pari on lopetettu viimeistään uuden parin alkaessa.
    // -> korvattujen pelaajien nimet (tyhjä lista, jos pari ei ole korvaava). pairs = pxPairs(ev) (valinnainen).
    function pxReplaces(ev, p, pairs) {
      if (!p || !(p.from > 0)) return [];
      const ina = decodeMap(ev && ev.inactive), out = [];
      (pairs || pxPairs(ev)).forEach(q => {
        if (q.id === p.id || q.from >= p.from) return;
        [[q.a, q.b], [q.b, q.a]].forEach(([x, y]) => {
          if ((x !== p.a && x !== p.b) || y === p.a || y === p.b) return;
          if ((ina[y] || (q.to != null && q.to <= p.from)) && !out.includes(y)) out.push(y);
        });
      });
      return out;
    }
    // Kierroksella r pelaamaan kelpaavat parit: voimassa, molemmat pelaajat mukana eikä pois peleistä, sarja tiedossa
    function pxActivePairs(ev, r) {
      if (pxMix(ev)) return pxMixPairs(ev, r);
      const names = new Set((ev && ev.playerNames) || []), ina = decodeMap(ev && ev.inactive);
      return pxPairs(ev).filter(p => p.series && p.from <= r && (p.to == null || p.to > r)
        && names.has(p.a) && names.has(p.b) && !ina[p.a] && !ina[p.b]);
    }
    // Voimassa oleva pari kahdelle pelaajalle (järjestyksestä riippumatta) tai null; all = myös poistetut
    function pxFindPair(ev, a, b, all) {
      const r = mxRounds(ev).length;
      return pxPairs(ev).find(p => ((p.a === a && p.b === b) || (p.a === b && p.b === a)) && (all || p.to == null || p.to > r)) || null;
    }
    // Rivi "Nimi;M" tai "Nimi;N" -> { name, gender ('M' | 'N' | null), level, error }. 5.15.0: lisäksi valinnainen taso
    // (rankingin "Nimi;taso"), joko "Nimi;M;1250" tai "Nimi;1250;M". Taso ehdottaa tasaiset parit (pxSuggestPairs).
    function pxParseEntry(line) {
      const s = String(line || ''), parts = s.split(';');
      const name = parts[0].trim();
      let gender = null, level = null, error = playerNameError(name);
      parts.slice(1).map(x => x.trim()).filter(Boolean).forEach(tok => {
        if (error) return;
        const low = tok.toLowerCase();
        const gg = ['m', 'mies', 'miehet'].includes(low) ? 'M' : ['n', 'nainen', 'naiset'].includes(low) ? 'N' : null;
        if (gg) { if (gender && gender !== gg) error = `Pelaajan ${name} sukupuoli on annettu kahdesti eri tavalla.`; gender = gg; return; }
        const lv = parseLevel(tok);
        if (lv != null && !Number.isNaN(lv) && level == null) { level = lv; return; }
        error = Number.isNaN(lv) && /\d/.test(tok) ? `Pelaajan ${name} taso "${tok}" ei ole luku.` : `Pelaajan ${name} sukupuoli "${tok}": käytä M (mies) tai N (nainen).`;
      });
      return { name, gender, level, error };
    }
    // Luonnin tekstikenttä: rivi per pelaaja (Nimi;M) tai pari (Nimi;M + Nimi;N). Sukupuoli riittää kerran per pelaaja.
    // -> { names (ensimmäisen maininnan järjestyksessä), genders {nimi: 'M'|'N'}, pairs [[a, b]], levels {nimi: luku}, error }
    // 5.22.0: opts.requireGender === false -> puuttuva sukupuoli ei ole virhe (luonnissa sukupuolet valitaan omassa
    // vaiheessaan, ;M / ;N nimilistassa vain esitäyttää valinnan).
    function pxParseCreate(text, opts = {}) {
      const names = [], genders = {}, pairs = [], seenPair = new Set(), levels = {};
      const out = (error) => ({ names, genders, pairs, levels, error });
      const lines = String(text || '').split('\n').map(x => x.trim()).filter(Boolean);
      const addPlayer = (pe) => {
        if (pe.error) return pe.error;
        if (!names.includes(pe.name)) names.push(pe.name);
        if (pe.gender) {
          if (genders[pe.name] && genders[pe.name] !== pe.gender) return `Pelaajan ${pe.name} sukupuoli on annettu kahdesti eri tavalla.`;
          genders[pe.name] = pe.gender;
        }
        if (pe.level != null) {
          if (levels[pe.name] != null && levels[pe.name] !== pe.level) return `Pelaajan ${pe.name} taso on annettu kahdesti eri tavalla.`;
          levels[pe.name] = pe.level;
        }
        return null;
      };
      for (const line of lines) {
        const parts = line.split('+').map(x => x.trim());
        if (parts.length > 2) return out(`Rivillä "${line}" on enemmän kuin kaksi pelaajaa. Parissa on kaksi pelaajaa: Nimi + Nimi.`);
        if (parts.some(x => !x)) return out(`Rivi "${line}": parissa pitää olla kaksi nimeä (Nimi + Nimi).`);
        const pes = parts.map(pxParseEntry);
        for (const pe of pes) { const e = addPlayer(pe); if (e) return out(e); }
        if (pes.length === 2) {
          const [a, b] = pes.map(x => x.name);
          if (a === b) return out(`Rivi "${line}": pelaaja ei voi olla pari itsensä kanssa.`);
          const key = [a, b].sort().join('\n');
          if (seenPair.has(key)) return out(`Pari ${a} + ${b} on annettu kahdesti.`);
          seenPair.add(key); pairs.push([a, b]);
        }
      }
      const miss = opts.requireGender === false ? null : names.find(n => !genders[n]);
      if (miss) return out(`Anna pelaajan ${miss} sukupuoli: ${miss};M tai ${miss};N.`);
      return out(null);
    }
    // Luonnin sukupuolivaihe (5.22.0): esitäyttö = aiemmat valinnat (vain listassa yhä olevat) + nimilistan ;M / ;N,
    // joka voittaa, koska se on kirjoitettu erikseen.
    function pxMergeGenders(names, chosen, fromText) {
      const out = {};
      names.forEach(n => {
        const g = (fromText && fromText[n]) || (chosen && chosen[n]);
        if (g === 'M' || g === 'N') out[n] = g;
      });
      return out;
    }
    // Voiko kahdesta pelaajasta muodostaa parin: { series } tai { error }
    function pxPairCheck(ev, a, b) {
      const names = (ev && ev.playerNames) || [], g = pxGenders(ev);
      if (!a || !b || a === b) return { error: 'Valitse kaksi eri pelaajaa.' };
      const miss = [a, b].find(p => !names.includes(p));
      if (miss) return { error: `${miss} ei ole tapahtumassa.` };
      if (pxFindPair(ev, a, b)) return { error: `${a} ja ${b} ovat jo pari.` };
      if (pxMix(ev)) {
        // Parit + yksilöt: sukupuolta ei tarvita, enintään kaksi kiinteää paria pelaajaa kohden
        const act = pxMixPairs(ev, mxRounds(ev).length);
        const full = [a, b].find(p => act.filter(q => q.a === p || q.b === p).length >= PX_MIX_MAX_PAIRS);
        if (full) return { error: `Pelaajalla ${full} on jo ${PX_MIX_MAX_PAIRS} kiinteää paria.` };
        return { series: pxSeriesOf(g[a], g[b]) };
      }
      const ng = [a, b].find(p => !g[p]);
      if (ng) return { error: `Pelaajalta ${ng} puuttuu sukupuoli.` };
      return { series: pxSeriesOf(g[a], g[b]) };
    }
    // Uusi pari (tai aiemmin poistettu pari takaisin, jolloin sen tulokset jatkuvat): { update, id, series } tai { error }.
    // Pari pelaa seuraavalta kierrokselta.
    function pxPairUpdate(ev, a, b) {
      const chk = pxPairCheck(ev, a, b);
      if (chk.error) return chk;
      const old = pxFindPair(ev, a, b, true);
      if (old) return { update: { [`pairs/${old.id}/to`]: null }, id: old.id, series: chk.series, restored: true };
      const id = 'p' + (pxPairs(ev).reduce((m, p) => Math.max(m, pxIdNum(p.id) < 1e9 ? pxIdNum(p.id) : 0), 0) + 1);
      return { update: { ['pairs/' + id]: { a, b, from: mxRounds(ev).length } }, id, series: chk.series };
    }
    // Parin poisto: pari, joka ei ole vielä pelannut (eikä ole käynnissä olevalla kierroksella), poistetaan kokonaan,
    // muuten se lopettaa seuraavalta kierrokselta ja sen tulokset säilyvät sijoituksessa.
    function pxRemovePairUpdate(ev, id) {
      const p = pxPairs(ev).find(x => x.id === id);
      if (!p) return { error: 'Paria ei löydy.' };
      const used = mxRounds(ev).some(r => r.matches.some(m => m.p1 === id || m.p2 === id));
      return { update: used ? { [`pairs/${id}/to`]: mxRounds(ev).length } : { ['pairs/' + id]: null }, removed: !used };
    }
    // Kierroksen ottelut (5.8.0, Samuelin pyyntö 10.12.2026): tauot kiertävät pelaaja kerrallaan kuten muissa
    // pelimuodoissa (eniten pelanneet tauolle, tasatilanteessa ratkaisujärjestys). Pari hajoaa tauon ajaksi, ja sen
    // toinen pelaaja pelaa tilapäisparina toisen parittoman kanssa. Sarjassa M on 4 miestä, S 2 + 2 ja N 4 naista, joten
    // pelaavien miesten ja naisten määrän pitää olla parillinen: tauolle valitaan reiluin tämän ehdon täyttävä joukko,
    // ja jos täysiä kenttiä ei saa, kenttiä käytetään yksi vähemmän.
    // Pelaavista muodostetaan joukkueet ja ottelut järjestyksessä (5.10.0):
    // 1) jäljessä olevat kiinteät parit ensin: yksi peli jäljessä sallitaan, kahdesta alkaen paino 8^(jälki-1),
    //    enintään 8^3. Muita pareja hajotetaan tilapäispareiksi, jotta myös toissijaiset parit (esim. Samu + JukkaH,
    //    kun molemmilla on myös toinen pari) pääsevät pelaamaan ja kiinteiden parien pelimäärät pysyvät lähellä
    //    toisiaan. 2) mahdollisimman monta kiinteää paria, 3) eri sarjojen pelit samalla kierroksella, 4) sarja, jota
    //    on pelattu vähiten, 5) vähiten kohdattu vastustaja, 6) tilapäisparina uusi pari, 7) arvonta.
    function pxPlan(ev, rounds, rng) {
      const g = pxGenders(ev), courtsMax = mxSettings(ev).courts;
      const active = mxActiveNames(ev).filter(p => g[p]);
      const e = (ev && ev.engine) || {};
      const lastSit = rounds.length ? rounds[rounds.length - 1].sitOuts : [];
      const tiebreakOrder = mxTiebreak(e.tiebreakOrder, active, lastSit, rng);
      const order = mxPickSitOuts(active, rounds, 0, tiebreakOrder).playing; // ensimmäinen = ensimmäisenä tauolle
      if (mxSettings(ev).pxCross) {
        const C = Math.min(courtsMax, Math.floor(active.length / 4));
        if (C < 1) return { error: 'Pelaajia ei saa jaettua otteluihin: tarvitaan vähintään 4 pelaajaa.' };
        const k = active.length - 4 * C;
        return { courts: C, sitOuts: order.slice(0, k), playing: order.slice(k), tiebreakOrder };
      }
      // Saman sarjan tila (5.12.0): kenttiä ei jätetä tyhjäksi eikä taukoja pakoteta yhdelle sukupuolelle. Tauolle
      // menevät reiluimmat (kuten Kaikki parit -tilassa). Jos pelaavien miesten ja naisten määrä ei silloin mene tasan,
      // haetaan yhtä reilu tauotus, jolla menee (kukaan ei ole tauolla useammin kuin reiluin valinta vaatii); muuten
      // kierrokselle tulee yksi sarjojen välinen ottelu (pxRound).
      const C = Math.min(courtsMax, Math.floor(active.length / 4));
      if (C < 1) return { error: 'Pelaajia ei saa jaettua otteluihin: tarvitaan vähintään 4 pelaajaa.' };
      const k = active.length - 4 * C;
      const fair = order.slice(0, k);
      const parityOk = (sit) => { const s = new Set(sit); return active.filter(p => !s.has(p) && g[p] === 'M').length % 2 === 0; };
      let sit = fair;
      if (k && !parityOk(fair)) {
        const cnt = {}; rounds.forEach(rd => rd.sitOuts.forEach(p => { cnt[p] = (cnt[p] || 0) + 1; }));
        const played = {}; rounds.forEach(rd => rd.matches.forEach(m => m.t1.concat(m.t2).forEach(p => { played[p] = true; })));
        const key = (p) => played[p] || !rounds.length ? (cnt[p] || 0) : 1e9;
        const t = key(fair[k - 1]);
        // Vaihdetaan yksi tauolle menijä toiseen sukupuoleen, jos tällä on yhtä vähän taukoja (sama taukomäärä t)
        let best = null;
        fair.forEach((a, ia) => {
          if (key(a) !== t) return;
          order.slice(k).forEach((b, ib) => {
            if (g[b] === g[a] || key(b) !== t) return;
            const cand = fair.filter(x => x !== a).concat([b]);
            const cost = (k - 1 - ia) + ib;
            if (!best || cost < best.cost) best = { cost, cand };
          });
        });
        if (best) sit = best.cand;
      }
      const sitSet = new Set(sit);
      return { courts: C, sitOuts: order.filter(p => sitSet.has(p)), playing: order.filter(p => !sitSet.has(p)), tiebreakOrder };
    }
    function pxRound(ev, rounds, rng) {
      if (mxSettings(ev).pxMix) return pxMixRound(ev, rounds, rng);
      const r = rounds.length, g = pxGenders(ev), cross = mxSettings(ev).pxCross;
      const plan = pxPlan(ev, rounds, rng);
      if (plan.error) return plan;
      const P = mxShuffled(plan.playing, rng);
      const inP = new Set(P);
      const fixed = pxActivePairs(ev, r).filter(p => inP.has(p.a) && inP.has(p.b));
      const fixedOf = {}; fixed.forEach(p => { (fixedOf[p.a] = fixedOf[p.a] || []).push(p); (fixedOf[p.b] = fixedOf[p.b] || []).push(p); });
      // Historia: kiinteiden parien pelit, sarjojen pelit, kohtaamiset (joukkueen avain), pelikaverit
      const pg = {}, sg = { M: 0, S: 0, N: 0 }, met = {}, os = {};
      const teamKey = (t) => t.id || mxPairKey(t.pl[0], t.pl[1]);
      // Kaikki parit: kiinteän parin vastustajat sarjoittain (os[id][sarja]), jotta vastustajat jakautuvat tasaisesti
      const osAdd = (id, opp) => { const sr = pxSeriesOf(g[opp[0]], g[opp[1]]); if (id && sr) { os[id] = os[id] || {}; os[id][sr] = (os[id][sr] || 0) + 1; } };
      rounds.forEach(rd => rd.matches.forEach(m => {
        if (cross) { osAdd(m.p1, m.t2); osAdd(m.p2, m.t1); }
        if (m.p1) pg[m.p1] = (pg[m.p1] || 0) + 1;
        if (m.p2) pg[m.p2] = (pg[m.p2] || 0) + 1;
        if (m.series) sg[m.series] = (sg[m.series] || 0) + 1;
        const k1 = m.p1 || mxPairKey(m.t1[0], m.t1[1]), k2 = m.p2 || mxPairKey(m.t2[0], m.t2[1]);
        const k = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1; met[k] = (met[k] || 0) + 1;
      }));
      const pc = mxPartnerCounts(rounds);
      // Parin paino (5.12.0): yhden pelin ero sallitaan (paino 1), kahden pelin jälkeä alkaen pari menee muiden edelle
      // (8^(jälki-1), enintään 8^6, jotta myös 4+ peliä jäljessä olevien järjestys säilyy). Pari, joka on jo vähintään
      // 3 peliä vähiten pelanneen parin edellä, saa painon -1: sen pelaajat pelaavat mieluummin muiden kanssa. Vertailu
      // suhteutetaan kierroksiin, joina pari on ollut voimassa (vain parit, jotka ovat olleet voimassa vähintään 3 kierrosta).
      // Jälki mitataan pelitahdista (5.14.0, K1): pari on jäljessä, jos se on pelannut vähemmän kuin nopeimman parin
      // tahdilla (pelejä per voimassaolokierros) sen omana voimassaoloaikana olisi kertynyt. Kesken tapahtuman muodostettu
      // (esim. loukkaantuneen tilalle tullut) pari ei siis saa kiinniottopainoa kaikista ennen sitä pelatuista kierroksista
      // eikä vie pelejä korvaajan muilta pareilta. Kun kaikki parit ovat alusta asti, tulos on sama kuin ennen (enimmäispelit - pelit).
      const span = (p) => r - p.from;
      const refPairs = pxActivePairs(ev, r).filter(p => span(p) >= 3);
      const minRate = refPairs.length ? Math.min(...refPairs.map(p => (pg[p.id] || 0) / span(p))) : null;
      const rateBase = fixed.filter(p => span(p) >= 3).length ? fixed.filter(p => span(p) >= 3) : fixed.filter(p => span(p) >= 1);
      const maxRate = rateBase.reduce((m, p) => Math.max(m, (pg[p.id] || 0) / span(p)), 0);
      const qwOf = {};
      fixed.forEach(p => {
        const v = pg[p.id] || 0, gap = maxRate * span(p) - v;
        qwOf[p.id] = minRate != null && v - minRate * span(p) >= 3 - 1e-9 ? -1 : gap <= 1 + 1e-9 ? 1 : Math.pow(8, Math.min(6, gap - 1));
      });
      const qw = (id) => qwOf[id];
      const better = (s, b) => { if (!b) return true; for (let i = 0; i < s.length; i++) { if (Math.abs(s[i] - b[i]) > 1e-9) return s[i] > b[i]; } return false; };
      // Saman sarjan joukkueet otteluiksi: paras jako (vähiten kohdattuja), [{ t1, t2 }] ja toistot
      // Kaikki parit -tilassa ensin vähiten kohdatut (5.12.0), sitten vastustajasarjojen tasainen jako (osRep).
      const osCost = (x, y) => (x.id && os[x.id] && os[x.id][y.series] || 0) + (y.id && os[y.id] && os[y.id][x.series] || 0);
      const matchUp = (teams) => {
        let bestM = null;
        const rec = (left, acc, rep, osRep) => {
          if (!left.length) { if (!bestM || rep < bestM.rep || (rep === bestM.rep && osRep < bestM.osRep)) bestM = { rep, osRep, list: acc.slice() }; return; }
          const [x, ...rest] = left;
          rest.forEach((y, i) => {
            const k1 = teamKey(x), k2 = teamKey(y), k = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
            acc.push([x, y]);
            rec(rest.filter((_, j) => j !== i), acc, rep + (met[k] || 0), osRep + (cross ? osCost(x, y) : 0));
            acc.pop();
          });
        };
        rec(teams, [], 0, 0);
        return bestM;
      };
      let best = null, nodes = 0;
      const teams = [], used = new Set();
      // Sarjojen välisiä otteluita vähintään: 1, jos pelaavia miehiä (ja naisia) on pariton määrä (saman sarjan tila)
      const minCross = !cross && P.filter(p => g[p] === 'M').length % 2 ? 1 : 0;
      const leaf = () => {
        if (cross) {
          // Kaikki parit: yksi ryhmä, sarjoja ei huomioida
          let nFixed = 0, qs = 0, tempRep = 0;
          teams.forEach(t => { if (t.id) { nFixed++; qs += qw(t.id); } else tempRep += pc[mxPairKey(t.pl[0], t.pl[1])] || 0; });
          if (best && qs < best.s[1]) return;
          const mu = matchUp(teams);
          // Uudet vastustajat ensin, sitten vastustajien sarjajakauma (sama vastustajasarja uudelleen maksaa sen aiempien kertojen verran)
          const s = [0, qs, nFixed, -mu.rep, -mu.osRep, -tempRep];
          if (better(s, best && best.s)) best = { s, matches: mu.list.map(([x, y]) => ({ x, y, series: PX_CROSS })) };
          return;
        }
        const bySeries = { M: [], S: [], N: [] };
        teams.forEach(t => bySeries[t.series].push(t));
        // Pariton määrä joukkueita kahdessa sarjassa (miesten tai naisten määrä ei mene tasan): yksi sarjojen välinen
        // ottelu (series 'A', kuten Kaikki parit -tilassa). Kaikki vaihtoehdot kokeillaan.
        const odd = PX_SERIES.filter(sr => bySeries[sr].length % 2);
        let nFixed = 0, qs = 0, tempRep = 0;
        teams.forEach(t => { if (t.id) { nFixed++; qs += qw(t.id); } else tempRep += pc[mxPairKey(t.pl[0], t.pl[1])] || 0; });
        const nCross = odd.length ? 1 : 0;
        if (best && (-nCross < best.s[0] || (-nCross === best.s[0] && qs < best.s[1]))) return;
        const options = odd.length ? [] : [null];
        if (odd.length === 2) bySeries[odd[0]].forEach(x => bySeries[odd[1]].forEach(y => options.push([x, y])));
        for (const cm of options) {
          let rep = 0, sgSum = 0, distinct = 0;
          const matches = [];
          if (cm) {
            const k1 = teamKey(cm[0]), k2 = teamKey(cm[1]), k = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
            rep += met[k] || 0;
            matches.push({ x: cm[0], y: cm[1], series: PX_CROSS });
          }
          for (const sr of PX_SERIES) {
            const list = cm ? bySeries[sr].filter(t => t !== cm[0] && t !== cm[1]) : bySeries[sr];
            if (!list.length) continue;
            distinct++;
            const mu = matchUp(list);
            rep += mu.rep;
            mu.list.forEach(([x, y]) => matches.push({ x, y, series: sr }));
            sgSum += sg[sr] * list.length / 2;
          }
          // 5.12.0: vähiten kohdatut ennen sarjasääntöjä (eri sarjat samalla kierroksella, vähiten pelattu sarja)
          const s = [-nCross, qs, nFixed, -rep, distinct, -sgSum, -tempRep];
          if (better(s, best && best.s)) best = { s, matches };
        }
      };
      const rec = () => {
        if (++nodes > PX_MAX_NODES) return;
        const p = P.find(x => !used.has(x));
        if (p === undefined) { leaf(); return; }
        // Karsinta: parien painoa (qs) ei voi tulla enempää kuin jäljellä olevista pelaajista muodostuvien
        // kiinteiden parien suurimmat painot
        if (best && best.s[0] === -minCross) {
          const cur = teams.reduce((x, t) => x + (t.id ? qw(t.id) : 0), 0), k = Math.floor((P.length - used.size) / 2);
          const avail = fixed.filter(fp => !used.has(fp.a) && !used.has(fp.b)).map(fp => qw(fp.id)).filter(x => x > 0).sort((x, y) => y - x);
          let ub = cur; for (let i = 0; i < k && i < avail.length; i++) ub += avail[i];
          if (ub < best.s[1]) return;
        }
        used.add(p);
        const opts = [];
        (fixedOf[p] || []).forEach(fp => { const q = fp.a === p ? fp.b : fp.a; if (!used.has(q)) opts.push({ q, fp }); });
        P.forEach(q => { if (q !== p && !used.has(q)) opts.push({ q, fp: null }); });
        for (const o of opts) {
          if (!o.fp && (fixedOf[p] || []).some(fp => fp.a === o.q || fp.b === o.q)) continue; // kiinteä pari käsitelty jo
          used.add(o.q);
          teams.push(o.fp ? { id: o.fp.id, pl: [o.fp.a, o.fp.b], series: o.fp.series } : { id: null, pl: [p, o.q], series: pxSeriesOf(g[p], g[o.q]) });
          rec();
          teams.pop(); used.delete(o.q);
          if (nodes > PX_MAX_NODES) break;
        }
        used.delete(p);
      };
      rec();
      if (!best) return { error: 'Kierrosta ei saatu muodostettua. Tarkista pelaajien sukupuolet.' };
      const sOrd = (x) => x === PX_CROSS ? 9 : PX_SERIES.indexOf(x);
      const ms = cross ? best.matches : best.matches.sort((u, v) => sOrd(u.series) - sOrd(v.series));
      return {
        round: {
          sitOuts: plan.sitOuts,
          matches: ms.map(({ x, y, series }) => Object.assign({ t1: x.pl.slice(), t2: y.pl.slice(), series }, x.id ? { p1: x.id } : {}, y.id ? { p2: y.id } : {}))
        },
        engine: { tiebreakOrder: plan.tiebreakOrder }
      };
    }
    // ---------- Parit + yksilöt (5.29.0, Samuelin pyyntö 19.12.2026) ----------
    // Parit-muodon kolmas tila (settings.pxMix, aina myös pxCross): osalla pelaajista on 1–2 kiinteää paria, loput
    // pelaavat yksilöinä. Kiinteä pari pelaa yhdessä tavoiteosuuden eristään (settings.pxTarget, oletus 75 %; kahden
    // parin pelaajalla parien pelit yhteensä saman tavoiteosuuden verran, 5.30.0). Yksilöt saavat lähellä omaa tasoaan olevan parin, ja hyvin yhdessä
    // pärjänneet yksilöt pelaavat useammin yhdessä (kemiabonus, settings.pxChem). Kaikki joukkueet kohtaavat toisiaan
    // tasoikkunan sisällä (kaikki vastaan kaikki, mutta kärki ei pelaa häntää vastaan). Sijoitus = suoritustaso
    // (pxPerfFit): vain tapahtuman eristä laskettu taso, jossa voitto vahvoja vastaan on arvokkaampi.
    // Seuraava kierros r+1 käyttää tasoja, jotka on laskettu kierrokseen r−1 asti (taso kierroksen viiveellä), joten
    // kierros on tiedossa jo kierroksen r aikana (mxNextPreview). Kierrokset 1 ja 2: aloitustasot.
    const PX_TARGETS = [0.5, 0.75, 1];
    // Kemia (5.30.0): bonus = paino × parin oma kemiavaikutus (tasoyksiköissä, 1 = 100 pistettä), relief = kuinka paljon
    // toistosakkoa kevennetään, kun kemia on vähintään PX_CHEM_FULL.
    const PX_CHEM = { off: null, low: { bonus: 10, relief: 0.6 }, high: { bonus: 16, relief: 0.8 } };
    const PX_CHEM_FULL = 0.3, PX_CHEM_LAMBDA = 0.2;
    const PX_MIX_W = { level: 1, rep: 4, consec: 3, band: 1, wBand: 4, wDiff: 0.3, opp: 1, met: 4, bal: 1, liveLambda: 1, perfLambda: 0.5 };
    function pxMix(ev) { return isPxEvent(ev) && mxSettings(ev).pxMix; }
    // Aloitustasot luokituksen yksiköiksi (ranking-asteikko 1000 + 100 × taso). Muulla asteikolla (esim. 1–10) annetut
    // tasot standardoidaan rankingin tyypilliseen hajontaan. Tasoton = annettujen keskiarvo, ei tasoja = 0.
    function pxMixStartMu(ev, names) {
      const raw = decodeMap(ev && ev.startLevels), out = {};
      const given = names.filter(n => typeof raw[n] === 'number' && Number.isFinite(raw[n]));
      if (!given.length) { names.forEach(n => { out[n] = 0; }); return out; }
      const vals = given.map(n => raw[n]).sort((a, b) => a - b), med = vals[Math.floor(vals.length / 2)];
      let mu;
      if (med >= 100) mu = (v) => (v - 1000) / 100;
      else {
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
        mu = (v) => sd > 1e-9 ? 1.5 * (v - mean) / sd : 0;
      }
      const m = given.reduce((a, n) => a + mu(raw[n]), 0) / given.length;
      names.forEach(n => { out[n] = given.includes(n) ? mu(raw[n]) : m; });
      return out;
    }
    // Tasojen sovitus (MAP, logistinen pistesuhdemalli kuten luokituksessa ja rankingissa). games: [{ t1, t2, a, b, wo? }],
    // prior {nimi: taso}, lam = lähtötason paino (pieni = tulokset ratkaisevat). -> {nimi: taso}
    function pxPerfFit(names, prior, lam, games) {
      const r = {}, byP = {};
      names.forEach(p => { r[p] = prior[p] || 0; byP[p] = []; });
      const gs = games.filter(g => g.t1.concat(g.t2).every(p => p in r)).map(g => {
        const tot = g.a + g.b;
        return { t1: g.t1, t2: g.t2, y: g.wo ? (g.a > g.b ? WIN_ONLY_Y : g.a < g.b ? 1 - WIN_ONLY_Y : 0.5) : (tot > 0 ? g.a / tot : 0.5) };
      });
      gs.forEach((g, gi) => { g.t1.forEach(p => byP[p].push([gi, 1])); g.t2.forEach(p => byP[p].push([gi, -1])); });
      const diff = (g) => g.t1.reduce((s, p) => s + r[p], 0) - g.t2.reduce((s, p) => s + r[p], 0);
      for (let it = 0; it < 200; it++) {
        let mx = 0;
        names.forEach(p => {
          let grad = -lam * (r[p] - (prior[p] || 0)), h = lam;
          byP[p].forEach(([gi, s]) => { const g = gs[gi], e = 1 / (1 + Math.exp(-RATING_K * diff(g))); grad += s * (g.y - e); h += RATING_K * e * (1 - e); });
          const st = h > 0 ? grad / h : 0;
          r[p] += st; mx = Math.max(mx, Math.abs(st));
        });
        if (mx < 1e-7) break;
      }
      return r;
    }
    // Tasot ja yksilöparien kemia yhdessä (5.30.0): joukkueen vahvuus = pelaajien tasot + parin oma kemiavaikutus.
    // Kemia saa oman, tiukemmin nollaan sidotun termin (lamC), jotta yhdessä onnistuminen ei valu kokonaan pelaajien
    // omiin tasoihin. Kiinteillä pareilla (fixedKeys) ei ole kemiatermiä. -> { r: {nimi: taso}, c: {pariavain: kemia} }
    function pxChemFit(names, prior, lam, games, lamC, fixedKeys) {
      const r = {}, c = {}, byP = {}, byC = {};
      names.forEach(p => { r[p] = prior[p] || 0; byP[p] = []; });
      const gs = games.filter(g => g.t1.concat(g.t2).every(p => p in r)).map(g => {
        const tot = g.a + g.b;
        const k = (t) => { const kk = mxPairKey(t[0], t[1]); return fixedKeys && fixedKeys.has(kk) ? null : kk; };
        return { t1: g.t1, t2: g.t2, k1: k(g.t1), k2: k(g.t2), y: g.wo ? (g.a > g.b ? WIN_ONLY_Y : g.a < g.b ? 1 - WIN_ONLY_Y : 0.5) : (tot > 0 ? g.a / tot : 0.5) };
      });
      gs.forEach((g, gi) => {
        g.t1.forEach(p => byP[p].push([gi, 1])); g.t2.forEach(p => byP[p].push([gi, -1]));
        [[g.k1, 1], [g.k2, -1]].forEach(([kk, sg]) => { if (kk) { c[kk] = 0; (byC[kk] = byC[kk] || []).push([gi, sg]); } });
      });
      const diff = (g) => g.t1.reduce((q, p) => q + r[p], 0) - g.t2.reduce((q, p) => q + r[p], 0) + (g.k1 ? c[g.k1] : 0) - (g.k2 ? c[g.k2] : 0);
      const step = (list, x, l, x0) => {
        let grad = -l * (x - x0), h = l;
        list.forEach(([gi, sg]) => { const g = gs[gi], e = 1 / (1 + Math.exp(-RATING_K * diff(g))); grad += sg * (g.y - e); h += RATING_K * e * (1 - e); });
        return h > 0 ? grad / h : 0;
      };
      for (let it = 0; it < 200; it++) {
        let mx = 0;
        names.forEach(p => { const st = step(byP[p], r[p], lam, prior[p] || 0); r[p] += st; mx = Math.max(mx, Math.abs(st)); });
        Object.keys(byC).forEach(kk => { const st = step(byC[kk], c[kk], lamC, 0); c[kk] += st; mx = Math.max(mx, Math.abs(st)); });
        if (mx < 1e-7) break;
      }
      return { r, c };
    }
    // Kiinteät parit tässä tilassa: voimassa olevat, molemmat mukana eikä pois peleistä (sukupuolta ei tarvita)
    function pxMixPairs(ev, r) {
      const names = new Set((ev && ev.playerNames) || []), ina = decodeMap(ev && ev.inactive);
      return pxPairs(ev).filter(p => p.from <= r && (p.to == null || p.to > r) && names.has(p.a) && names.has(p.b) && !ina[p.a] && !ina[p.b]);
    }
    const PX_MIX_MAX_PAIRS = 2;
    // Pienimmän hinnan paritus (lista järjestyksessä, kumppani enintään win:n päästä). cost(x, y) -> luku.
    function pxMinMatching(list, cost, win, cap) {
      // ahne alku: vierekkäiset, jotta karsinnalla on raja heti
      let best = null, nodes = 0;
      if (list.length % 2 === 0) {
        let c = 0; const t = [];
        for (let i = 0; i < list.length; i += 2) { c += cost(list[i], list[i + 1]); t.push([list[i], list[i + 1]]); }
        best = { c, t };
      }
      const acc = [];
      const rec = (left, c) => {
        if (++nodes > cap) return;
        if (best && c >= best.c - 1e-12) return;
        if (!left.length) { best = { c, t: acc.slice() }; return; }
        const [x, ...rest] = left;
        for (let i = 0; i < rest.length && i < win; i++) {
          acc.push([x, rest[i]]);
          rec(rest.filter((_, j) => j !== i), c + cost(x, rest[i]));
          acc.pop();
          if (nodes > cap) break;
        }
      };
      rec(list, 0);
      return best ? best.t : [];
    }
    function pxMixRound(ev, rounds, rng) {
      const r = rounds.length, s = mxSettings(ev), W = PX_MIX_W;
      const active = mxActiveNames(ev);
      const C = Math.min(s.courts, Math.floor(active.length / 4));
      if (C < 1) return { error: 'Pelaajia ei saa jaettua otteluihin: tarvitaan vähintään 4 pelaajaa.' };
      const k = active.length - 4 * C;
      const e = (ev && ev.engine) || {};
      const lastSit = r ? rounds[r - 1].sitOuts : [];
      const tiebreakOrder = mxTiebreak(e.tiebreakOrder, active, lastSit, rng);
      const order = mxPickSitOuts(active, rounds, 0, tiebreakOrder).playing; // ensimmäinen = ensimmäisenä tauolle
      const pairs = pxMixPairs(ev, r);
      const matesOf = {}, pairsOf = {};
      pairs.forEach(p => { [[p.a, p.b], [p.b, p.a]].forEach(([x, y]) => { (matesOf[x] = matesOf[x] || []).push(y); (pairsOf[x] = pairsOf[x] || []).push(p); }); });
      // Historia (vain kokoonpanot, ei tuloksia): taukomäärät, pelit, kiinteät pelit, parien pelit, kumppanit, vastustajat
      const cnt = {}, played = {}, G = {}, F = {}, pg = {}, pc = {}, opp = {}, met = {}, last = {};
      rounds.forEach((rd, ri) => {
        rd.sitOuts.forEach(p => { cnt[p] = (cnt[p] || 0) + 1; });
        rd.matches.forEach(m => {
          [[m.t1, m.p1], [m.t2, m.p2]].forEach(([t, id]) => {
            t.forEach(p => { played[p] = true; G[p] = (G[p] || 0) + 1; if (id) F[p] = (F[p] || 0) + 1; });
            if (id) pg[id] = (pg[id] || 0) + 1;
            if (t.length === 2) { const kk = mxPairKey(t[0], t[1]); pc[kk] = (pc[kk] || 0) + 1; if (ri === r - 1) { last[t[0]] = t[1]; last[t[1]] = t[0]; } }
          });
          m.t1.forEach(a => m.t2.forEach(b => { const kk = mxPairKey(a, b); opp[kk] = (opp[kk] || 0) + 1; }));
          const k1 = mxPairKey(m.t1[0], m.t1[1]), k2 = mxPairKey(m.t2[0], m.t2[1]), kk = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1;
          met[kk] = (met[kk] || 0) + 1;
        });
      });
      // 1. Tauot: vähiten taukoja pitäneet; kiinteän parin jäsenet tauolle yhdessä, kun taukomäärät ovat samat
      // (parillinen määrä paikkoja jäljellä). Parittomalla taukomäärällä ainakin yksi pari hajoaa tauon ajaksi.
      const restKey = (p) => played[p] || !r ? (cnt[p] || 0) : 1e9;
      const sit = new Set();
      for (const p of order) {
        if (sit.size >= k) break;
        if (sit.has(p)) continue;
        const mate = (matesOf[p] || []).find(q => !sit.has(q) && restKey(q) === restKey(p) && order.includes(q));
        if (mate && sit.size + 2 <= k) { sit.add(p); sit.add(mate); } else sit.add(p);
      }
      const playing = order.filter(p => !sit.has(p));
      const inPlay = new Set(playing);
      // 2. Pelaavat kiinteät parit: jäsenten vaje tavoitteesta d = tavoite × (pelit + 1) − kiinteät pelit. Pari pelaa, kun
      // vaje ylittää porrastetun kynnyksen (parit eri kierroksilla erillään). Kahden parin pelaajan pelit jaetaan pareille
      // (vähemmän pelannut pari ensin). Pelaaja voi olla vain yhdessä pelaavassa parissa.
      // Tavoite sama kaikille (5.30.0, Samuelin pyyntö 19.12.2026): myös kahden parin pelaajalla kiinteiden parien
      // pelejä yhteensä tavoiteosuus, jaettuna parien kesken, loput muiden kanssa
      const tgt = () => s.pxTarget;
      const d = (p) => tgt(p) * ((G[p] || 0) + 1) - (F[p] || 0);
      const cand = [];
      pairs.forEach((p, i) => {
        if (!inPlay.has(p.a) || !inPlay.has(p.b)) return;
        const off = (i / pairs.length) * 0.9;
        const need = (x) => d(x) - off * (1 - tgt(x));
        const na = need(p.a), nb = need(p.b);
        const ok = (na >= -1e-9 && nb >= -1e-9) || (na >= -1e-9 && d(p.b) >= -1e-9) || (nb >= -1e-9 && d(p.a) >= -1e-9);
        // parin oma tavoite (5.30.0): kahden parin pelaajan tavoiteosuus jaetaan tasan hänen pareilleen
        const tp = Math.min(...[p.a, p.b].map(x => tgt(x) / pairsOf[x].length));
        const dp = tp * (r + 1) - (pg[p.id] || 0) - off * (1 - tp);
        if (!ok || dp < -1e-9) return;
        const bal = [p.a, p.b].reduce((t, x) => t + (pg[p.id] || 0) - Math.min(...pairsOf[x].map(q => pg[q.id] || 0)), 0);
        cand.push({ p, w: 10 + na + nb - W.bal * bal });
      });
      let sel = [], selW = 0, sn = 0;
      const recS = (j, used, cur, w) => {
        if (++sn > 200000) return;
        if (j === cand.length) { if (w > selW + 1e-9) { selW = w; sel = cur.slice(); } return; }
        const c = cand[j];
        if (!used.has(c.p.a) && !used.has(c.p.b)) {
          used.add(c.p.a); used.add(c.p.b); cur.push(c.p);
          recS(j + 1, used, cur, w + c.w);
          cur.pop(); used.delete(c.p.a); used.delete(c.p.b);
        }
        recS(j + 1, used, cur, w);
      };
      recS(0, new Set(), [], 0);
      // 3. Tasot viiveellä (tulokset kierrokseen r−2 asti) ja kemia samoista eristä
      const start = pxMixStartMu(ev, active);
      const lagGames = [];
      rounds.forEach((rd, ri) => {
        if (ri >= r - 1) return;
        rd.matches.forEach((m, c) => { const res = mxResult(ev, ri, c); if (res) lagGames.push({ t1: m.t1, t2: m.t2, a: res.a, b: res.b, wo: s.scoring === 'win' }); });
      });
      // Kemia päällä: tasot ja yksilöparien kemia sovitetaan yhdessä (pxChemFit), muuten pelkät tasot
      const ch = PX_CHEM[s.pxChem];
      const fixedKeys = new Set(pairs.map(p => mxPairKey(p.a, p.b)));
      const fit = ch ? pxChemFit(active, start, W.liveLambda, lagGames, PX_CHEM_LAMBDA, fixedKeys) : { r: pxPerfFit(active, start, W.liveLambda, lagGames), c: {} };
      const mu = fit.r;
      const lv = (p) => mu[p] || 0;
      const chemOf = (a, b) => fit.c[mxPairKey(a, b)] || 0;
      // 4. Muut parit: pienin hinta (tasoero, toistot, peräkkäisyys, kemiabonus). Kiinteä pari ei pelaa yhdessä kierroksella,
      // jolla se on erillään. Positiivinen kemia antaa bonuksen ja keventää toistosakkoa, mutta peräkkäisten kierrosten
      // sakko pysyy, joten kemiaparista ei tule kiinteää paria.
      const fixedSet = new Set(sel.flatMap(p => [p.a, p.b]));
      const pool = playing.filter(p => !fixedSet.has(p)).sort((a, b) => lv(b) - lv(a) || order.indexOf(a) - order.indexOf(b));
      const pcost = (a, b) => {
        const kk = mxPairKey(a, b), chem = ch ? Math.max(0, chemOf(a, b)) : 0;
        const relief = ch ? ch.relief * Math.min(1, chem / PX_CHEM_FULL) : 0;
        return W.level * (lv(a) - lv(b)) ** 2 + W.rep * (1 - relief) * (pc[kk] || 0) ** 2 + (last[a] === b ? W.consec : 0)
          - (ch ? ch.bonus * chem : 0) + ((matesOf[a] || []).includes(b) ? 1000 : 0);
      };
      const loose = pxMinMatching(pool, pcost, 4, 150000);
      // 5. Ottelut tasoikkunassa: joukkueiden tasoero yli ikkunan maksaa paljon, aiemmin kohdatut vastustajat ja samat ottelut
      // maksavat, jotta vastustajat vaihtelevat.
      const teams = sel.map(p => ({ t: [p.a, p.b], id: p.id })).concat(loose.map(t => ({ t, id: null })));
      // joukkueen vahvuus otteluihin: tasot + yksilöparin kemia (kemiapari ei saa liian helppoja vastustajia)
      teams.forEach(x => { x.s = lv(x.t[0]) + lv(x.t[1]) + (x.id ? 0 : chemOf(x.t[0], x.t[1])); x.k = mxPairKey(x.t[0], x.t[1]); });
      teams.sort((x, y) => y.s - x.s || order.indexOf(x.t[0]) - order.indexOf(y.t[0]));
      const mcost = (x, y) => {
        const df = Math.abs(x.s - y.s);
        let rep = 0; x.t.forEach(a => y.t.forEach(b => { rep += opp[mxPairKey(a, b)] || 0; }));
        const kk = x.k < y.k ? x.k + '|' + y.k : y.k + '|' + x.k;
        return W.wBand * Math.max(0, df - W.band) ** 2 + W.wDiff * df * df + W.opp * rep + W.met * (met[kk] || 0);
      };
      const games = pxMinMatching(teams, mcost, 6, 150000);
      return {
        round: {
          sitOuts: order.filter(p => sit.has(p)),
          matches: games.map(([x, y]) => Object.assign({ t1: x.t.slice(), t2: y.t.slice(), series: PX_CROSS }, x.id ? { p1: x.id } : {}, y.id ? { p2: y.id } : {}))
        },
        engine: { tiebreakOrder }
      };
    }
    // Suoritustaso (sijoitus): kaikki aloittavat samalta tasolta, aloitustasot eivät vaikuta. -> {nimi: taso}
    function pxMixPerf(ev, opts = {}) {
      const games = mxGames(ev, opts);
      const names = Array.from(new Set(((ev && ev.playerNames) || []).concat(games.flatMap(g => g.t1.concat(g.t2)))));
      return pxPerfFit(names, {}, PX_MIX_W.perfLambda, games);
    }
    // Pelaajalista: kaikki erät, järjestys suoritustason mukaan. Rivi kuten mxStandings + perf ja level (näyttöluku).
    function pxMixStandings(ev, opts = {}) {
      const games = mxGames(ev, opts);
      const names = Array.from(new Set(((ev && ev.playerNames) || []).concat(games.flatMap(g => g.t1.concat(g.t2)))));
      const st = gameStats(games, names), perf = pxPerfFit(names, {}, PX_MIX_W.perfLambda, games);
      const ina = decodeMap(ev && ev.inactive), sit = {};
      mxRounds(ev).forEach((rd, i) => { if (opts.maxRound === undefined || i <= opts.maxRound) rd.sitOuts.forEach(p => { sit[p] = (sit[p] || 0) + 1; }); });
      const idx = {}; ((ev && ev.playerNames) || []).forEach((p, i) => { idx[p] = i; });
      const rows = names.map(p => {
        const row = statsRow(p, st[p] || { wins: 0, ties: 0, losses: 0, played: 0, pf: 0, pa: 0 }, 0);
        delete row.rating;
        return Object.assign(row, { sitOuts: sit[p] || 0, inactive: !!ina[p], perf: perf[p] || 0, level: pxPerfLabel(perf[p]) });
      });
      return pxPerfRank(rows, (x) => idx[x.name] ?? 1e9);
    }
    // Suoritustaso näytettäväksi ranking-asteikolla (1000 = tapahtuman keskitaso)
    function pxPerfLabel(v) { return Math.round(1000 + 100 * (v || 0)); }
    // Kiinteiden parien lista: parin suoritustaso vain yhdessä pelatuista eristä, vastustajien suoritustasot pelaajalistasta.
    // Rivi kuten pxStandingsCore + perf (parin taso pelaajan asteikolla, keskiarvo kahdesta) ja level (näyttöluku).
    function pxMixPairRows(ev, opts = {}) {
      const rounds = mxRounds(ev), cur = rounds.length - 1, wo = mxSettings(ev).scoring === 'win';
      const perf = pxMixPerf(ev, opts);
      const all = pxPairs(ev), playedIn = {}, games = [], byPair = {};
      rounds.forEach((rd, r) => {
        if (opts.maxRound !== undefined && r > opts.maxRound) return;
        rd.matches.forEach((m, c) => {
          [m.p1, m.p2].forEach(id => { if (id) (playedIn[id] = playedIn[id] || new Set()).add(r); });
          const res = mxResult(ev, r, c);
          if (!res || (!m.p1 && !m.p2)) return;
          games.push({ t1: [m.p1 || '\u0000t'], t2: [m.p2 || '\u0000t'], a: res.a, b: res.b });
          const tot = res.a + res.b;
          const y = wo ? (res.a > res.b ? WIN_ONLY_Y : res.a < res.b ? 1 - WIN_ONLY_Y : 0.5) : (tot > 0 ? res.a / tot : 0.5);
          const sumOf = (t) => t.reduce((q, p) => q + (perf[p] || 0), 0);
          if (m.p1) (byPair[m.p1] = byPair[m.p1] || []).push({ y, opp: sumOf(m.t2) });
          if (m.p2) (byPair[m.p2] = byPair[m.p2] || []).push({ y: 1 - y, opp: sumOf(m.t1) });
        });
      });
      const st = gameStats(games, all.map(p => p.id));
      const ina = decodeMap(ev && ev.inactive), lastR = opts.maxRound !== undefined ? Math.min(opts.maxRound, cur) : cur;
      // parin taso (kahden pelaajan summa) Newtonilla, lähtöarvo 0 (keskitaso), paino kuten pelaajilla
      const pairPerf = (list) => {
        let x = 0;
        for (let it = 0; it < 100; it++) {
          let grad = -PX_MIX_W.perfLambda * x, h = PX_MIX_W.perfLambda;
          list.forEach(g => { const e = 1 / (1 + Math.exp(-RATING_K * (x - g.opp))); grad += g.y - e; h += RATING_K * e * (1 - e); });
          const step = grad / h; x += step;
          if (Math.abs(step) < 1e-7) break;
        }
        return x;
      };
      const rows = all.filter(p => playedIn[p.id] || p.to == null).map(p => {
        const row = statsRow(p.id, st[p.id], 0);
        delete row.rating;
        let so = 0;
        for (let r = p.from; r <= lastR && (p.to == null || r < p.to); r++) if (!(playedIn[p.id] && playedIn[p.id].has(r))) so++;
        const pf = (byPair[p.id] || []).length ? pairPerf(byPair[p.id]) / 2 : 0;
        return Object.assign(row, { id: p.id, name: pxPairLabel(p), a: p.a, b: p.b, series: p.series, sitOuts: so, oppWinRate: null,
          perf: pf, level: pxPerfLabel(pf), replaces: pxReplaces(ev, p, all), inactive: p.to != null || !!ina[p.a] || !!ina[p.b] });
      });
      return pxPerfRank(rows, pxIdNum, PX_MIX_PAIR_MIN_SHARE);
    }
    // Järjestys suoritustason mukaan (tasatilanteessa voitto-%, piste-ero, pelit). Sijan saa, kun on pelannut vähintään
    // puolet kärjen pelimäärästä (kuten muissa pelaajalistoissa).
    // Kiinteiden parien listassa sijan saa kolmanneksella kärjen pelimäärästä (5.30.0): kahden parin pelaajan parit
    // pelaavat vähemmän kuin yhden parin pelaajien parit.
    const PX_MIX_PAIR_MIN_SHARE = 1 / 3;
    function pxPerfRank(rows, tieKey, share = MX_MIN_GAMES_SHARE) {
      const maxPlayed = rows.reduce((mx, x) => Math.max(mx, x.played), 0);
      const minGames = Math.max(1, Math.ceil(maxPlayed * share));
      rows.forEach(x => { x.ranked = x.played >= minGames; });
      const same = (x, y) => Math.abs(x.perf - y.perf) < 1e-9 && Math.abs(x.winRate - y.winRate) < 1e-9;
      rows.sort((x, y) => {
        if (x.ranked !== y.ranked) return x.ranked ? -1 : 1;
        if (Math.abs(y.perf - x.perf) > 1e-9) return y.perf - x.perf;
        if (Math.abs(y.winRate - x.winRate) > 1e-9) return y.winRate - x.winRate;
        if (Math.abs(y.avgPointDiff - x.avgPointDiff) > 1e-9) return y.avgPointDiff - x.avgPointDiff;
        if (y.played !== x.played) return y.played - x.played;
        return tieKey(x) - tieKey(y);
      });
      rows.forEach((x, i) => { x.place = !x.ranked ? null : (i > 0 && rows[i - 1].ranked && same(rows[i - 1], x) ? rows[i - 1].place : i + 1); });
      rows.minGames = minGames;
      return rows;
    }
    // Sijoitus sarjoittain pareittain, sama järjestys kuin muissa muodoissa (voitto-%, piste-eron keskiarvo, pelit).
    // Sijan saa jokainen pari, jolla on pelejä (5.11.0, pxRankRows).
    // -> { M: rows, S: rows, N: rows } (Kaikki parit -tilassa { A: rows }, opts.bySeries -> { M, S, N } vain sarjan sisäisistä eristä), rivi { id, name, a, b, series, wins, ties, losses, played, winRate,
    // pointDiffSum, avgPointDiff, sitOuts, oppWinRate, replaces, inactive, ranked, place }, rows.minGames. opts.maxRound kuten mxStandings.
    function pxStandings(ev, opts = {}) {
      const cross = pxCross(ev);
      // Parit + yksilöt (5.29.0): yksi lista suoritustason mukaan, ei sarjoittaisia listoja
      if (pxMix(ev)) return opts.bySeries ? { M: [], S: [], N: [] } : { [PX_CROSS]: pxMixPairRows(ev, opts) };
      // Sarjan sisäinen erä: molemmat joukkueet kuuluvat sarjaan (kiinteä pari sarjansa mukaan, tilapäispari sukupuolten
      // mukaan). Sarjoittaiset listat lasketaan vain niistä (Kaikki parit -tilassa 5.16.0, saman sarjan tilassa 5.17.0,
      // Samuelin pyynnöt 15.12.2026); myös vastusten taso. Sarjojen väliset erät näkyvät vain pelaajan omissa
      // tilastoissa (pelaajalista, Minä, historia) ja Kaikki parit -tilan yhteisessä listassa.
      // opts.allGames: parin kaikki erät (parin tiedot ja Pelaajat-näkymä), ei rajausta.
      const pairSr = {}; pxPairs(ev).forEach(p => { pairSr[p.id] = p.series; });
      const teamSr = (m, i) => { const id = i ? m.p2 : m.p1; return id ? pairSr[id] : pxTeamSeries(ev, i ? m.t2 : m.t1); };
      const inSeries = (sr) => opts.allGames ? null : (m) => teamSr(m, 0) === sr && teamSr(m, 1) === sr;
      if (cross && opts.bySeries) {
        const by = {};
        PX_SERIES.forEach(sr => { by[sr] = pxStandingsCore(ev, opts, [sr], inSeries(sr), true); });
        return by;
      }
      const out = {};
      if (cross) out[PX_CROSS] = pxStandingsCore(ev, opts, PX_SERIES, null, true);
      else PX_SERIES.forEach(sr => { out[sr] = pxStandingsCore(ev, opts, [sr], inSeries(sr), false); });
      return out;
    }
    // Yhden listan rivit: parit, joiden sarja on listassa seriesList; inGame(m) rajaa lasketut erät (null = kaikki).
    function pxStandingsCore(ev, opts, seriesList, inGame, cross) {
      const rounds = mxRounds(ev), cur = rounds.length - 1;
      const games = [], playedIn = {}, tg = [];
      rounds.forEach((rd, r) => {
        if (opts.maxRound !== undefined && r > opts.maxRound) return;
        rd.matches.forEach((m, c) => {
          [m.p1, m.p2].forEach(id => { if (id) (playedIn[id] = playedIn[id] || new Set()).add(r); });
          if (inGame && !inGame(m)) return;
          // Kaikki joukkueiden pelit vastusten tason laskemiseen (tilapäispari = pelaajapari)
          const res = mxResult(ev, r, c);
          if (res && m.series) tg.push({ k1: m.p1 || mxPairKey(m.t1[0], m.t1[1]), k2: m.p2 || mxPairKey(m.t2[0], m.t2[1]), w1: res.a > res.b ? 1 : res.a < res.b ? 0 : 0.5 });
          if (!m.p1 && !m.p2) return;
          // Tilapäisparin (ei kiinteä pari) pelit eivät kuulu parisijoitukseen; kiinteän parin vastustajana peli lasketaan
          if (res) games.push({ t1: [m.p1 || '\u0000t'], t2: [m.p2 || '\u0000t'], a: res.a, b: res.b });
        });
      });
      const ina = decodeMap(ev && ev.inactive), last = opts.maxRound !== undefined ? Math.min(opts.maxRound, cur) : cur;
      const all = pxPairs(ev);
      const st = gameStats(games, all.map(p => p.id));
      // Vastusten taso (oppWinRate): parin vastustajien voitto-% muissa peleissä kuin tätä paria vastaan, keskiarvo
      // parin peleistä. null = ei vertailukelpoisia pelejä.
      const oppWin = (id) => {
        const vals = [];
        tg.forEach(x => {
          if (x.k1 !== id && x.k2 !== id) return;
          const o = x.k1 === id ? x.k2 : x.k1;
          let w = 0, n = 0;
          tg.forEach(y => {
            if ((y.k1 === id || y.k2 === id) || (y.k1 !== o && y.k2 !== o)) return;
            w += y.k1 === o ? y.w1 : 1 - y.w1; n++;
          });
          if (n) vals.push(w / n);
        });
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      };
      const rows = all.filter(p => seriesList.includes(p.series) && (playedIn[p.id] || p.to == null)).map(p => {
        const row = statsRow(p.id, st[p.id], 0);
        delete row.rating;
        let so = 0;
        for (let r = p.from; r <= last && (p.to == null || r < p.to); r++) if (!(playedIn[p.id] && playedIn[p.id].has(r))) so++;
        return Object.assign(row, { id: p.id, name: pxPairLabel(p), a: p.a, b: p.b, series: p.series, sitOuts: so, oppWinRate: oppWin(p.id),
          replaces: pxReplaces(ev, p, all),
          inactive: p.to != null || !!ina[p.a] || !!ina[p.b] });
      });
      return pxRankRows(rows, cross);
    }
    // Paririvien järjestys (5.11.0, Samuelin pyyntö 11.12.2026): kaikki parit, joilla on pelejä, saavat sijan
    // pelimäärästä riippumatta, koska voitto-% ja piste-eron keskiarvo ovat jo suhteessa pelien määrään.
    // Järjestys: voitto-%, piste-eron keskiarvo, (Kaikki parit -tilassa vastusten taso), pelimäärä.
    function pxRankRows(rows, cross) {
      rows.forEach(x => { x.ranked = x.played > 0; });
      const ow = (x) => x.oppWinRate == null ? -1 : x.oppWinRate;
      const same = (x, y) => Math.abs(x.winRate - y.winRate) < 1e-9 && Math.abs(x.avgPointDiff - y.avgPointDiff) < 1e-9 && (!cross || Math.abs(ow(x) - ow(y)) < 1e-9);
      rows.sort((x, y) => {
        if (x.ranked !== y.ranked) return x.ranked ? -1 : 1;
        if (Math.abs(y.winRate - x.winRate) > 1e-9) return y.winRate - x.winRate;
        if (Math.abs(y.avgPointDiff - x.avgPointDiff) > 1e-9) return y.avgPointDiff - x.avgPointDiff;
        if (cross && Math.abs(ow(y) - ow(x)) > 1e-9) return ow(y) - ow(x);
        if (y.played !== x.played) return y.played - x.played;
        return pxIdNum(x.id) - pxIdNum(y.id);
      });
      rows.forEach((x, i) => { x.place = !x.ranked ? null : (i > 0 && rows[i - 1].ranked && same(rows[i - 1], x) ? rows[i - 1].place : i + 1); });
      rows.minGames = 1;
      return rows;
    }
    // Luonnin tarkistus: kaikilla sukupuoli ja parit kelpaavat. Kiinteitä pareja ei tarvita: pelaajat ilman paria
    // pelaavat tilapäispareina (5.8.0).
    function pxBuildError(names, genders, pairs, opts = {}) {
      if (opts.mix) {
        // Parit + yksilöt: sukupuolet valinnaisia, enintään kaksi kiinteää paria pelaajaa kohden
        for (const [a, b] of pairs) {
          if (!names.includes(a) || !names.includes(b) || a === b) return `Pari ${a} + ${b} ei kelpaa.`;
        }
        const over = names.find(n => pairs.filter(([a, b]) => a === n || b === n).length > PX_MIX_MAX_PAIRS);
        if (over) return `Pelaajalla ${over} on yli ${PX_MIX_MAX_PAIRS} kiinteää paria.`;
        if (names.length < 4) return 'Tarvitaan vähintään 4 pelaajaa.';
        return null;
      }
      const miss = names.find(n => genders[n] !== 'M' && genders[n] !== 'N');
      if (miss) return `Anna pelaajan ${miss} sukupuoli: ${miss};M tai ${miss};N.`;
      for (const [a, b] of pairs) {
        if (!names.includes(a) || !names.includes(b) || a === b) return `Pari ${a} + ${b} ei kelpaa.`;
      }
      const m = names.filter(n => genders[n] === 'M').length, w = names.length - m;
      if (!(m >= 4 || w >= 4 || (m >= 2 && w >= 2))) return 'Tarvitaan vähintään 4 pelaajaa: neljä miestä, neljä naista tai kaksi kumpaakin.';
      return null;
    }

    // Pariehdotus (5.15.0, Samuelin pyyntö 12.12.2026; 5.23.0 täydentävä, Samuelin pyyntö 17.12.2026): järjestäjä voi
    // ensin tehdä parit käsin, ja ehdotus säilyttää ne ja vain lisää uusia pareja tasojen mukaan. Tavoite: jokaisella
    // pelaajalla 2–3 paria (enintään 3; käsin tehtyjä pareja ei rajoiteta). Järjestys:
    //  1. saman sukupuolen pari (M-M tai N-N) kahdelle, joilla kummallakin on alle 2 paria eikä vielä saman sukupuolen paria,
    //  2. sekapari niille, joilla on alle 2 paria eikä vielä sekaparia,
    //  3. saman sukupuolen pari niille, joilta se yhä puuttuu ja joilla on alle 3 paria (pariton määrä: kumppaniksi
    //     kelpaa jo parin saanut pelaaja),
    //  4. mikä tahansa pari niille, joilla on yhä alle 2 paria (esim. ainoa nainen saa toisen sekaparin),
    //  5. Saman sarjan parit -tilassa (cross = false) sarja, jossa on vain yksi pari, saa toisen parin, jotta parilla on
    //     vastustaja omassa sarjassaan.
    // Parin valinta: ääripäät ensin (kauimpana keskitasosta), kumppaniksi ensisijaisesti toinen paria tarvitseva, muuten
    // vähiten pareja omaava; niiden kesken pari, jonka tasojen summa on lähimpänä sarjan tavoitetta (2 × keskitaso; sekaparissa
    // miesten + naisten keskitaso). Näin vahvin pelaaja saa heikoimman kumppanin. Taso = ranking / järjestäjän antama
    // (pxSuggestLevels). Tasoton pelaaja saa muiden keskiarvon; jos tasoja ei ole lainkaan, parit arvotaan. Samaa paria ei
    // muodosteta kahdesti.
    // names = pelaajat (järjestys = tasatilanteiden järjestys), genders {nimi: 'M'|'N'}, levels {nimi: luku},
    // opts.existing = nykyiset parit [{ a, b }] (säilyvät), opts.cross = Kaikki parit -tila (oletus true).
    // -> { pairs: [uudet { a, b, series, sum }], kept: [nykyiset samassa muodossa], counts {nimi: parit yhteensä},
    //      short: [alle 2 paria jääneet], levels {nimi: käytetty taso}, hasLevels, missing: [tasottomat] }
    const PX_SUGGEST_MIN = 2, PX_SUGGEST_MAX = 3;
    function pxSuggestPairs(names, genders, levels, rng = Math.random, opts = {}) {
      const lvIn = levels || {}, given = names.filter(n => Number.isFinite(lvIn[n]));
      const hasLevels = new Set(given.map(n => lvIn[n])).size >= 2;
      const avg = given.length ? given.reduce((t, n) => t + lvIn[n], 0) / given.length : 0;
      // keskiarvo kokonaislukuna, kun annetut tasot ovat kokonaislukuja (ranking 1000 + 100 × mu), muuten 2 desimaalia
      const mean = given.every(n => Number.isInteger(lvIn[n])) ? Math.round(avg) : Math.round(avg * 100) / 100;
      const lv = {}; names.forEach(n => { lv[n] = Number.isFinite(lvIn[n]) ? lvIn[n] : mean; });
      const order = hasLevels ? names.slice() : mxShuffled(names, rng);
      const rank = {}; order.forEach((n, i) => { rank[n] = i; });
      const cross = opts.cross !== false, inSet = new Set(names);
      const g = (n) => genders[n] === 'M' || genders[n] === 'N' ? genders[n] : null;
      const sumOf = (a, b) => Math.round(((lv[a] ?? mean) + (lv[b] ?? mean)) * 100) / 100;
      const mk = (a, b) => {
        // sekaparissa mies ensin
        if (g(a) === 'N' && g(b) === 'M') [a, b] = [b, a];
        return { a, b, series: pxSeriesOf(g(a), g(b)), sum: sumOf(a, b) };
      };
      const key = (a, b) => [a, b].sort().join('\n');
      const taken = new Set(), cnt = {}, kinds = {};
      names.forEach(n => { cnt[n] = 0; kinds[n] = { same: 0, mixed: 0 }; });
      const note = (p) => {
        taken.add(key(p.a, p.b));
        [p.a, p.b].forEach(n => { if (n in cnt) { cnt[n]++; kinds[n][p.series === 'S' ? 'mixed' : 'same']++; } });
      };
      const kept = [];
      (opts.existing || []).forEach(x => {
        if (!x || typeof x.a !== 'string' || typeof x.b !== 'string' || x.a === x.b || taken.has(key(x.a, x.b))) return;
        const p = mk(x.a, x.b); kept.push(p); note(p);
      });
      const avgOf = (G) => { const L = names.filter(n => g(n) === G); return L.length ? L.reduce((t, n) => t + lv[n], 0) / L.length : mean; };
      const target = { M: 2 * avgOf('M'), N: 2 * avgOf('N'), S: avgOf('M') + avgOf('N') };
      const out = [];
      const add = (a, b) => { const p = mk(a, b); out.push(p); note(p); return p; };
      const free = (a, b) => a !== b && !taken.has(key(a, b)) && cnt[b] < PX_SUGGEST_MAX && cnt[a] < PX_SUGGEST_MAX;
      // needs(n) = tarvitseeko pelaaja tämän vaiheen paria; okPartner(x, y) = kelpaako y x:n kumppaniksi tässä vaiheessa
      const extremeFirst = (L) => L.slice().sort((x, y) => {
        const sx = g(x) === 'M' ? 'M' : 'N', sy = g(y) === 'M' ? 'M' : 'N';
        return Math.abs(lv[y] - target[sy] / 2) - Math.abs(lv[x] - target[sx] / 2) || lv[y] - lv[x] || rank[x] - rank[y];
      });
      const lexLess = (u, w) => { for (let i = 0; i < u.length; i++) { if (Math.abs(u[i] - w[i]) > 1e-9) return u[i] < w[i]; } return false; };
      const fill = (needs, okPartner) => {
        for (const x of extremeFirst(names.filter(needs))) {
          if (!needs(x)) continue;
          let best = null, bestV = null;
          for (const y of names) {
            if (!free(x, y) || !okPartner(x, y) || (g(x) !== g(y) && (reserved(x) || reserved(y)))) continue;
            const sr = pxSeriesOf(g(x), g(y));
            const v = [needs(y) ? 0 : 1, load(x, y) - (needs(y) ? cnt[y] : 0), Math.abs(lv[x] + lv[y] - target[sr]), rank[y]];
            if (!bestV || lexLess(v, bestV)) { best = y; bestV = v; }
          }
          if (best) add(x, best);
        }
      };
      const low = (n) => cnt[n] < PX_SUGGEST_MIN;
      const needSame = (n) => g(n) && low(n) && !kinds[n].same;
      // kumppanin kuormitus = parit + lisä, jos sekapari veisi viimeisen paikan sen saman sukupuolen parilta (pariton
      // pelaaja ei saa kahta sekaparia ennen omaa saman sukupuolen pariaan)
      const genderN = { M: names.filter(n => g(n) === 'M').length, N: names.filter(n => g(n) === 'N').length };
      // viimeinen paikka (3.) varataan saman sukupuolen parille, jos sellainen puuttuu ja on mahdollinen
      const reserved = (n) => !kinds[n].same && genderN[g(n)] >= 2 && cnt[n] + 1 >= PX_SUGGEST_MAX;
      const load = (x, y) => cnt[y] + (g(y) !== g(x) && needSame(y) && genderN[g(y)] >= 2 && cnt[y] + 1 >= PX_SUGGEST_MIN ? 1.5 : 0);
      fill(needSame, (x, y) => g(y) === g(x) && needSame(y));
      fill(n => g(n) && low(n) && !kinds[n].mixed, (x, y) => g(y) && g(y) !== g(x));
      fill(n => g(n) && !kinds[n].same && cnt[n] < PX_SUGGEST_MAX, (x, y) => g(y) === g(x));
      fill(n => g(n) && low(n), (x, y) => !!g(y));
      if (!cross) {
        PX_SERIES.forEach(sr => {
          const all = kept.concat(out).filter(p => p.series === sr && inSet.has(p.a) && inSet.has(p.b));
          if (all.length !== 1) return;
          const ga = sr === 'N' ? 'N' : 'M', gb = sr === 'M' ? 'M' : 'N';
          let best = null, bestV = null;
          names.filter(a => g(a) === ga).forEach(a => names.filter(b => g(b) === gb && b !== a).forEach(b => {
            if (!free(a, b)) return;
            const v = (cnt[a] + cnt[b]) * 1e9 + Math.abs(lv[a] + lv[b] - all[0].sum) * 1e3 + rank[a] + rank[b];
            if (bestV === null || v < bestV) { best = [a, b]; bestV = v; }
          }));
          if (best) add(best[0], best[1]);
        });
      }
      return { pairs: out, kept, counts: cnt, short: names.filter(n => g(n) && cnt[n] < PX_SUGGEST_MIN),
        levels: lv, hasLevels, missing: names.filter(n => !Number.isFinite(lvIn[n])) };
    }
    // Pariehdotuksen tasot (5.15.0): ranking-taso nimimerkin mukaan (rankLevels, ranking-core.js rkLevelsForNames),
    // muuten järjestäjän antama aloitustaso (startLevels), muuten puuttuu (järjestäjältä kysytään).
    // -> { names (aktiiviset, sukupuoli tiedossa), levels {nimi: taso}, source {nimi: 'ranking' | 'event'}, missing: [nimi] }
    function pxSuggestLevels(ev, rankLevels) {
      const g = pxGenders(ev), mix = pxMix(ev), names = mxActiveNames(ev).filter(n => mix || g[n]);
      const own = decodeMap(ev && ev.startLevels), rk = rankLevels || {};
      const out = { names, levels: {}, source: {}, missing: [] };
      names.forEach(n => {
        if (Number.isFinite(rk[n])) { out.levels[n] = rk[n]; out.source[n] = 'ranking'; }
        else if (Number.isFinite(own[n])) { out.levels[n] = own[n]; out.source[n] = 'event'; }
        else out.missing.push(n);
      });
      return out;
    }
    // Ehdotus aloittamattomalle parisarjalle: aktiiviset pelaajat, tasot levels (oletus startLevels). Nykyiset (käsin
    // tehdyt) parit säilyvät, ehdotus lisää uudet parit (5.23.0). Annetut tasot tallentuvat aloitustasoiksi.
    // -> { ...pxSuggestPairs, update } tai { error }
    function pxSuggestUpdate(ev, rng = Math.random, levels) {
      if (!pxNotStarted(ev)) return { error: 'Pariehdotus on käytettävissä ennen ensimmäistä kierrosta.' };
      const g = pxGenders(ev), names = mxActiveNames(ev).filter(n => g[n]);
      const own = decodeMap(ev && ev.startLevels);
      const existing = pxPairs(ev).filter(p => p.to == null);
      const res = pxSuggestPairs(names, g, levels || own, rng, { existing, cross: pxCross(ev) });
      if (!res.pairs.length && !res.kept.length) return { error: 'Pareja ei voi muodostaa: tarvitaan vähintään kaksi pelaajaa.' };
      const raw = ev && ev.pairs && typeof ev.pairs === 'object' ? ev.pairs : {};
      const pairs = {};
      Object.keys(raw).forEach(k => { if (raw[k]) pairs[k] = raw[k]; });
      let next = Math.max(0, ...pxPairs(ev).map(p => pxIdNum(p.id)).filter(n => n < 1e9));
      res.pairs.forEach(p => { pairs['p' + (++next)] = { a: p.a, b: p.b, from: 0 }; });
      const update = { pairs };
      if (levels) {
        const merged = Object.assign({}, own);
        Object.keys(levels).forEach(n => { if (Number.isFinite(levels[n])) merged[n] = levels[n]; });
        if (Object.keys(merged).length) update.startLevels = encodeMap(merged);
      }
      return Object.assign(res, { update });
    }

    // Historian suodatus (5.15.0): valinnat ja ottelun osuma. Pelaajat nimijärjestyksessä; parit = parisarjan kiinteät
    // parit ja kaikki joukkueet, jotka ovat pelanneet yhdessä (muissa pelimuodoissa vaihtuvat pelikaverit).
    // -> { players: [nimi], pairs: [{ key, a, b, fixed }] }. key = nimet aakkosjärjestyksessä rivinvaihdolla erotettuna.
    const mxTeamKey = (a, b) => [a, b].sort().join('\n');
    function mxHistoryFilterOptions(ev) {
      const pl = new Set(), pairs = new Map();
      const addPair = (a, b, fixed) => {
        const k = mxTeamKey(a, b), [x, y] = k.split('\n');
        const o = pairs.get(k);
        if (o) { if (fixed) o.fixed = true; } else pairs.set(k, { key: k, a: x, b: y, fixed: !!fixed });
      };
      if (isPxEvent(ev)) pxPairs(ev).forEach(p => addPair(p.a, p.b, true));
      mxRounds(ev).forEach(r => {
        r.matches.forEach(m => [m.t1, m.t2].forEach(t => { t.forEach(n => pl.add(n)); if (t.length === 2) addPair(t[0], t[1], false); }));
        (r.sitOuts || []).forEach(n => pl.add(n));
      });
      const cmp = (x, y) => x.localeCompare(y, 'fi');
      return { players: [...pl].sort(cmp), pairs: [...pairs.values()].sort((x, y) => (y.fixed - x.fixed) || cmp(x.a, y.a) || cmp(x.b, y.b)) };
    }
    // Osuuko ottelu suodattimeen: f = null (kaikki), { player } tai { pair: key }
    function mxHistoryMatch(m, f) {
      if (!f) return true;
      const teams = [m.t1 || [], m.t2 || []];
      if (f.player) return teams.some(t => t.includes(f.player));
      if (f.pair) return teams.some(t => t.length === 2 && mxTeamKey(t[0], t[1]) === f.pair);
      return true;
    }

    // Seuraava kierros: { round, engine } tai { error }. opts.rng (testit), opts.schedules (americano.js).
    function mxNextRound(ev, opts = {}) {
      const type = mxEngineType(ev);
      if (type === 'kisa') return { error: '3-erää-tapahtumalla ei ole kierrosmoottoria.' };
      const schedules = opts.schedules || (typeof AMERICANO_SCHEDULES !== 'undefined' ? AMERICANO_SCHEDULES : null);
      const rounds = mxRounds(ev);
      // Parit ja Ameri: arvonnan siemen tapahtumasta ja kierroksen numerosta (5.27.0), jotta jokainen laite laskee
      // saman seuraavan kierroksen jo ennen kuin kierros on valmis (mxNextPreview).
      const rng = opts.rng || (MX_PREVIEW_TYPES[type] ? mxSeededRng(ev, rounds.length) : Math.random);
      if (rounds.length && !opts.force && !mxRoundComplete(ev, rounds.length - 1)) return { error: 'Kierroksen kaikki tulokset eivät ole vielä valmiit.' };
      const res = type === 'americano' ? mxAmericanoRound(ev, rounds, rng, schedules)
        : type === 'mexicano' ? mxMexicanoRound(ev, rounds, rng)
        : type === 'parisarja' ? pxRound(ev, rounds, rng) : mxKunkkuRound(ev, rounds, rng);
      if (res.error) return res;
      return { round: res.round, engine: Object.assign({}, (ev && ev.engine) || {}, res.engine) };
    }
    // ---------- Seuraavaksi (5.27.0, Samuelin pyyntö 18.12.2026) ----------
    // Parit- ja Ameri-muodossa seuraavan kierroksen jako ei riipu tuloksista (vain pelatuista kierroksista, pareista ja
    // aktiivisista pelaajista), ja arvonta käyttää kiinteää siementä. Seuraava kierros tiedetään siis varmasti jo
    // ennen kuin kaikki kentät ovat valmiit, ja valmiin kentän pelaajille voidaan näyttää heti seuraava paikka.
    // Ennuste muuttuu vain, jos järjestäjä muuttaa pelaajia, pareja tai kenttiä kesken kierroksen.
    const MX_PREVIEW_TYPES = { parisarja: true, americano: true };
    function mxSeedHash(str) {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    }
    // Deterministinen satunnaisluku (mulberry32) tapahtuman koodista, luontiajasta ja kierroksen indeksistä
    function mxSeededRng(ev, r) {
      let a = mxSeedHash(`${(ev && ev.playerCode) || ''}|${(ev && ev.createdAt) || ''}|${r}`);
      return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    // Seuraava kierros ennakkoon: { round } tai null (ei tuettu muoto, ei kierroksia, päätetty tai virhe).
    // Tulos välimuistissa saman tapahtumaobjektin ajan (näkymät kutsuvat tätä usein).
    let mxPreviewCache = null;
    function mxNextPreview(ev, opts = {}) {
      if (!ev || !MX_PREVIEW_TYPES[mxEngineType(ev)] || !mxRounds(ev).length) return null;
      if (isEventClosed(ev, opts.now != null ? opts.now : Date.now())) return null;
      if (mxPreviewCache && mxPreviewCache.ev === ev && !opts.schedules) return mxPreviewCache.res;
      const r = mxNextRound(ev, { force: true, schedules: opts.schedules });
      const res = r.error ? null : { round: r.round };
      if (!opts.schedules) mxPreviewCache = { ev, res };
      return res;
    }
    // Pelaajan paikka ennakoidulla kierroksella: { c, partner: [nimet], opp: [nimet], series } tai { sit: true } tai null
    function mxNextSlot(preview, name) {
      if (!preview || !preview.round) return null;
      const rd = preview.round;
      for (let c = 0; c < rd.matches.length; c++) {
        const m = rd.matches[c];
        const mine = m.t1.includes(name) ? m.t1 : m.t2.includes(name) ? m.t2 : null;
        if (mine) return { c, partner: mine.filter(p => p !== name), opp: (mine === m.t1 ? m.t2 : m.t1).slice(), match: m };
      }
      return rd.sitOuts.includes(name) ? { sit: true } : null;
    }
    // Kentän pelaajien siirtymät seuraavalle kierrokselle: [{ team: [nimet], c, opp } | { name, sit: true }].
    // Saman joukkueen pelaajat, jotka pelaavat seuraavaksikin yhdessä, yhdistetään yhdelle riville.
    function mxNextMoves(preview, names) {
      if (!preview) return null;
      const out = [], done = new Set();
      names.forEach(p => {
        if (done.has(p)) return;
        const s = mxNextSlot(preview, p);
        if (!s) { done.add(p); out.push({ name: p, out: true }); return; }
        if (s.sit) { done.add(p); out.push({ name: p, sit: true }); return; }
        const team = [p].concat(s.partner.filter(q => names.includes(q) && !done.has(q)));
        team.forEach(q => done.add(q));
        out.push({ team, partner: s.partner.filter(q => !team.includes(q)), c: s.c, opp: s.opp, match: s.match });
      });
      return out;
    }
    // Seuraavaksi-listan rivit (5.31.0, Samuelin pyyntö 19.12.2026): kenttänumeron mukaan (K1, K2 …), tauolle menevät
    // viimeisenä. Rivi = koko seuraava joukkue (tämän kentän pelaajat ensin, sitten pari muualta) ja vastustajat.
    // fixed = joukkue on kiinteä pari (merkitään vain Parit + yksilöt -tilassa, jossa tilapäinen pari on yleinen).
    // -> [{ c, team, opp, fixed } | { sit: true, name }]
    function mxNextRows(preview, names, ev) {
      const mv = (mxNextMoves(preview, names) || []).filter(x => !x.out);
      const mix = !!(ev && pxMix(ev));
      const rows = mv.map(x => {
        if (x.sit) return { sit: true, name: x.name };
        const team = x.team.concat(x.partner);
        return { c: x.c, team, opp: x.opp.slice(), fixed: mix && team.length === 2 && !!pxFindPair(ev, team[0], team[1]) };
      });
      const idx = new Map(rows.map((r, i) => [r, i]));
      return rows.sort((a, b) => (a.sit ? 1e6 : a.c) - (b.sit ? 1e6 : b.c) || idx.get(a) - idx.get(b));
    }
    // Seuraava kierros backend.update-muodossa tapahtuman polkuun (events/{koodi}).
    // startedAt ja roundStartedAt (ms): kierroksen alkamisaika. Säännöt sallivat pelaajan laitteen luoda kierroksen vain,
    // jos roundStartedAt kasvaa samassa päivityksessä ja kierrosta ei vielä ole (automaattinen vaihto, 5.3.0).
    function mxNextRoundUpdate(ev, opts = {}) {
      const r = mxNextRound(ev, opts);
      if (r.error) return r;
      const t = nextRoundStartedAt(ev, opts.now != null ? opts.now : Date.now());
      return { update: { ['games/' + mxRounds(ev).length]: Object.assign({}, r.round, { startedAt: t }), engine: r.engine, roundStartedAt: t } };
    }

    // ---------- Järjestäjän Pelaajat-näkymä (5.6.0) ----------
    // Pelaajan paikka kierroksella: { c, team: 't1' | 't2', i } ottelussa, { sit: j } tauolla tai null.
    function mxSlotOf(round, name) {
      if (!round) return null;
      for (let c = 0; c < round.matches.length; c++) {
        const m = round.matches[c];
        for (const team of ['t1', 't2']) { const i = m[team].indexOf(name); if (i >= 0) return { c, team, i }; }
      }
      const j = round.sitOuts.indexOf(name);
      return j >= 0 ? { sit: j } : null;
    }
    // Voiko pelaajan paikkaa vaihtaa käynnissä olevalla kierroksella: { ok } tai { error }. Americanossa aikataulu
    // määrää parit (Samuelin päätös 8.12.2026), joten siellä ei vaihdeta. Ottelu lukittuu, kun sillä on tulos tai ohitus.
    function mxSwapCheck(ev, name) {
      if (mxEngineType(ev) === 'americano') return { error: 'Amerissa aikataulu määrää parit, joten paikkoja ei vaihdeta.' };
      if (isPxEvent(ev)) return { error: 'Parit-pelimuodossa parit ovat kiinteät, joten paikkoja ei vaihdeta.' };
      const rounds = mxRounds(ev), r = rounds.length - 1;
      const s = mxSlotOf(rounds[r], name);
      if (!s) return { error: `${name} ei pelaa tällä kierroksella.` };
      if (s.sit == null && (mxResultInfo(ev, r, s.c) || mxSkipped(ev, r, s.c))) return { error: `Kentän ${s.c + 1} tulos on jo kirjattu, joten sen pelaajia ei voi vaihtaa.` };
      return { ok: true, slot: s, round: r };
    }
    // Kahden pelaajan paikkojen vaihto käynnissä olevalla kierroksella (mexicano, kunkku): pari, vastustaja, kenttä tai
    // tauolla olevan kanssa. Palauttaa { update } (polut tapahtuman alle) tai { error }. Jo pelatut kierrokset eivät muutu;
    // seuraava kierros lasketaan tavalliseen tapaan (kunkussa nousut ja laskut uusista paikoista).
    function mxSwapUpdate(ev, a, b) {
      if (a === b) return { error: 'Valitse kaksi eri pelaajaa.' };
      const ca = mxSwapCheck(ev, a); if (ca.error) return ca;
      const cb = mxSwapCheck(ev, b); if (cb.error) return cb;
      if (ca.slot.sit != null && cb.slot.sit != null) return { error: 'Molemmat ovat tauolla.' };
      const r = ca.round;
      const path = (s) => s.sit != null ? `games/${r}/sitOuts/${s.sit}` : `games/${r}/matches/${s.c}/${s.team}/${s.i}`;
      return { update: { [path(ca.slot)]: b, [path(cb.slot)]: a } };
    }

    // Americanon raja (15 pelaajaa) ylittyy: pelaajat sijoituksen mukaan (pois peleistä merkityt pois), uudet perään.
    // Käytetään, kun tapahtuma jatkuu Kisana (uusi tapahtuma) tai mexicanona (sama tapahtuma).
    const MX_AMERICANO_MAX = 15;
    function mxContinueOrder(ev, extraNames = []) {
      const active = new Set(mxActiveNames(ev));
      const order = mxStandings(ev).map(x => x.name).filter(p => active.has(p));
      mxActiveNames(ev).forEach(p => { if (!order.includes(p)) order.push(p); });
      extraNames.forEach(p => { if (!order.includes(p)) order.push(p); });
      return order;
    }
    // Americano jatkuu mexicanona seuraavasta kierroksesta. activeCount = aktiivisten pelaajien määrä muutoksen jälkeen.
    // Kentät: nykyinen kenttämäärä (paikalla olevat kentät), enintään aktiivisten mukaan; järjestäjä voi muuttaa hallinnasta.
    // Palauttaa backend.update-polut (events/{koodi}), joihin kutsuja lisää oman muutoksensa (pelaaja lisätty / palautettu).
    function mxSwitchToMexicanoUpdate(ev, activeCount) {
      const courts = Math.max(1, Math.min(mxSettings(ev).courts, Math.floor(activeCount / 4)));
      return {
        'engine/switchedTo': 'mexicano', 'engine/switchedAt': mxRounds(ev).length,
        'settings/courts': courts, 'settings/pairingMode': '1+4'
      };
    }

    // Asetusten tarkistus luonnissa ja muutoksessa. null = kunnossa.
    function mxSettingsError(type, playerCount, settings, schedules) {
      if (!EVENT_TYPES.includes(type) || type === 'kisa') return 'Tuntematon pelimuoto.';
      const s = mxSettings({ settings });
      if (settings && settings.winningScore != null && settings.winningScore !== 0 && s.winningScore === 0) return `Pistemäärä 1–${MX_MAX_SCORE}.`;
      if (settings && (settings.pointsMode === 'total' || settings.pointsMode === 'to') && s.scoring === 'points' && !s.winningScore) return 'Anna pistemäärä.';
      if (type === 'kunkku' && s.scoring === 'points' && s.pointsMode === 'total') return 'Kingissä erällä pitää olla voittaja: valitse "Voittoon" tai "Vapaa".';
      if (type === 'americano') {
        const sch = schedules || (typeof AMERICANO_SCHEDULES !== 'undefined' ? AMERICANO_SCHEDULES : null);
        if (playerCount > MX_AMERICANO_MAX) return `Ameri on enintään ${MX_AMERICANO_MAX} pelaajalle (nyt ${playerCount}). Valitse 3-erää tai Mexi.`;
        if (!sch || !sch[playerCount]) return `Ameri on 4–15 pelaajalle (nyt ${playerCount}).`;
        return null;
      }
      if (type === 'parisarja') return null; // pelaajamäärän sijaan parit tarkistetaan (pxBuildError)
      if (type === 'kunkku' && s.courts < 2) return 'King tarvitsee vähintään 2 kenttää.';
      if (playerCount < s.courts * 4) return `${s.courts} kenttää tarvitsee vähintään ${s.courts * 4} pelaajaa (nyt ${playerCount}).`;
      return null;
    }

    // Uusi americano-, mexicano- tai kunkku-tapahtuma ensimmäisen kierroksen kanssa. opts: { type, playerCode, name,
    // playerNames, startLevels {nimi: luku}, useSeedPrior, settings, now (ms), rng, schedules }. Heittää virheen, jos asetukset eivät kelpaa.
    // Americanossa tasoa ei käytetä (Samuelin päätös 6.12.2026): aloitusjärjestys arvotaan.
    function buildMxEvent(opts) {
      const type = opts.type, names = opts.playerNames || [];
      const schedules = opts.schedules || (typeof AMERICANO_SCHEDULES !== 'undefined' ? AMERICANO_SCHEDULES : null);
      const err = mxSettingsError(type, names.length, opts.settings || {}, schedules);
      if (err) throw new Error(err);
      const s = mxSettings({ settings: opts.settings });
      const settings = { courts: s.courts, scoring: s.scoring, winningScore: s.winningScore };
      if (s.scoring === 'points' && s.winningScore) settings.pointsMode = s.pointsMode;
      if (type === 'americano') settings.courts = schedules[names.length][0].length;
      if (type === 'mexicano') settings.pairingMode = s.pairingMode;
      if (type === 'parisarja' && s.pxCross) settings.pxCross = true;
      if (type === 'parisarja' && s.pxMix) Object.assign(settings, { pxMix: true, pxTarget: s.pxTarget, pxChem: s.pxChem });
      const px = type === 'parisarja';
      const genders = {}, pairs = {};
      if (px) {
        const g = opts.genders || {}, pl = opts.pairs || [];
        const perr = pxBuildError(names, g, pl, { mix: s.pxMix });
        if (perr) throw new Error(perr);
        names.forEach(n => { if (g[n] === 'M' || g[n] === 'N') genders[n] = g[n]; });
        pl.forEach(([a, b], i) => { pairs['p' + (i + 1)] = { a, b, from: 0 }; });
      }
      const levels = {};
      if (type === 'mexicano' || type === 'kunkku' || type === 'parisarja') Object.keys(opts.startLevels || {}).forEach(k => { if (names.includes(k) && Number.isFinite(opts.startLevels[k])) levels[k] = opts.startLevels[k]; });
      const now = opts.now !== undefined ? opts.now : Date.now();
      const ev = {
        playerCode: opts.playerCode, name: opts.name, type, playerNames: names.slice(),
        ...(Object.keys(levels).length ? { startLevels: encodeMap(levels) } : {}),
        ...(px ? { genders: encodeMap(genders), pairs } : {}),
        useSeedPrior: (type === 'mexicano' || type === 'kunkku') && opts.useSeedPrior !== false, settings, games: [], results: {}, engine: {},
        status: 'active', createdAt: new Date(now).toISOString(), autoCloseAt: nextMidnightMs(now)
      };
      // Parisarja (5.12.0, Samuelin pyyntö 11.12.2026): ensimmäistä kierrosta ei luoda heti. Järjestäjä muodostaa ja
      // tarkistaa parit Pelaajat-näkymässä ja aloittaa ensimmäisen kierroksen itse (pxNotStarted).
      if (px) return ev;
      const first = mxNextRound(ev, { rng: opts.rng, schedules });
      if (first.error) throw new Error(first.error);
      ev.games = [first.round];
      ev.engine = first.engine;
      return ev;
    }

    // Pistetuloksen tarkistus: { error } (ei voi tallentaa), { warn } (kysy vahvistus) tai {}.
    function mxResultCheck(ev, a, b) {
      const s = mxSettings(ev), N = s.winningScore;
      if (![a, b].every(x => Number.isInteger(x) && x >= 0 && x <= MX_MAX_SCORE)) return { error: `Pisteet 0–${MX_MAX_SCORE}.` };
      if (a + b === 0) return { error: 'Kirjaa pisteet: 0–0 ei ole tulos.' };
      if (s.pointsMode === 'total' && a + b !== N) return { error: `Pisteitä pitää olla yhteensä ${N} (nyt ${a + b}).` };
      if (s.pointsMode === 'to') {
        if (a === b) return { error: `${N} pisteeseen pelatussa erässä ei ole tasapeliä.` };
        if (Math.max(a, b) < N) return { error: `Voittaja saa vähintään ${N} pistettä.` };
        if (Math.max(a, b) > N && Math.abs(a - b) !== 2) return { warn: `Yli ${N} pisteen erä päättyy yleensä kahden pisteen eroon (esim. ${N + 1}–${N - 1}). Tallennetaanko ${a}–${b}?` };
      }
      if (eventType(ev) === 'kunkku' && a === b) return { error: 'Kingissä erällä pitää olla voittaja (esim. ratkaiseva piste).' };
      return {};
    }
    // Tulos kirjattavaksi (results/{kierros}/{kenttä}). Pelkkä voittaja -tilassa winner 1 tai 2, 0 = tasapeli (ei kunkussa).
    // timestamp vaaditaan Firebase-säännöissä kuten Kisan tuloksissa. input.by = kirjaaja (nimi tai "Järjestäjä").
    function mxResultValue(ev, input) {
      const s = mxSettings(ev), ts = input.timestamp || new Date().toISOString();
      const by = typeof input.by === 'string' && input.by.trim() ? { by: input.by.trim().slice(0, 40) } : {};
      if (s.scoring === 'win') {
        const w = input.winner;
        if (![0, 1, 2].includes(w)) throw new Error('Valitse voittaja.');
        if (w === 0 && eventType(ev) === 'kunkku') throw new Error('Kingissä erällä pitää olla voittaja.');
        return Object.assign({ team1Score: w === 2 ? 0 : 1, team2Score: w === 1 ? 0 : 1, timestamp: ts }, by);
      }
      const a = Number(input.team1Score), b = Number(input.team2Score);
      const chk = mxResultCheck(ev, a, b);
      if (chk.error) throw new Error(chk.error);
      return Object.assign({ team1Score: a, team2Score: b, timestamp: ts }, by);
    }

    // Sijoitus (Samuelin päätös 6.12.2026, kuten Kisan alkuperäinen sijoitus): voittoprosentti (voitot / pelit,
    // tasapeli = puoli voittoa), sitten piste-eron keskiarvo per peli. Tasoa ei käytetä. Sijoitukseen pääsee, kun on
    // pelannut vähintään puolet eniten pelanneen pelimäärästä (MX_MIN_GAMES_SHARE); muut näytetään listan lopussa.
    // opts.maxRound: tilanne tämän kierroksen jälkeen.
    const MX_MIN_GAMES_SHARE = 0.5;
    function mxStandings(ev, opts = {}) {
      if (pxMix(ev)) return pxMixStandings(ev, opts);
      const games = mxGames(ev, opts);
      const names = Array.from(new Set(((ev && ev.playerNames) || []).concat(games.flatMap(g => g.t1.concat(g.t2)))));
      const st = gameStats(games, names);
      const ina = decodeMap(ev && ev.inactive);
      const rounds = mxRounds(ev), sit = {};
      rounds.forEach((r, i) => { if (opts.maxRound === undefined || i <= opts.maxRound) r.sitOuts.forEach(p => { sit[p] = (sit[p] || 0) + 1; }); });
      const rows = names.map(p => {
        const row = statsRow(p, st[p] || { wins: 0, ties: 0, losses: 0, played: 0, pf: 0, pa: 0 }, 0);
        delete row.rating;
        return Object.assign(row, { sitOuts: sit[p] || 0, inactive: !!ina[p] });
      });
      const maxPlayed = rows.reduce((m, r) => Math.max(m, r.played), 0);
      const minGames = Math.max(1, Math.ceil(maxPlayed * MX_MIN_GAMES_SHARE));
      rows.forEach(r => { r.ranked = r.played >= minGames; });
      const idx = {}; ((ev && ev.playerNames) || []).forEach((p, i) => { idx[p] = i; });
      const same = (a, b) => Math.abs(a.winRate - b.winRate) < 1e-9 && Math.abs(a.avgPointDiff - b.avgPointDiff) < 1e-9;
      rows.sort((a, b) => {
        if (a.ranked !== b.ranked) return a.ranked ? -1 : 1;
        if (Math.abs(b.winRate - a.winRate) > 1e-9) return b.winRate - a.winRate;
        if (Math.abs(b.avgPointDiff - a.avgPointDiff) > 1e-9) return b.avgPointDiff - a.avgPointDiff;
        if (b.played !== a.played) return b.played - a.played;
        return (idx[a.name] ?? 1e9) - (idx[b.name] ?? 1e9);
      });
      rows.forEach((r, i) => {
        r.place = !r.ranked ? null : (i > 0 && rows[i - 1].ranked && same(rows[i - 1], r) ? rows[i - 1].place : i + 1);
      });
      rows.minGames = minGames;
      return rows;
    }

    // Kirjoitusten seuranta: backendin set/update/remove-kutsut lasketaan, kunnes palvelin vahvistaa ne (tai ne
    // epäonnistuvat). Heikolla verkolla Firebase pitää kirjoitukset jonossa sivun ollessa auki, joten tästä nähdään,
    // onko lähettämättömiä tuloksia. onPending(cb) kutsuu cb(määrä) aina, kun määrä muuttuu.
    function trackPendingWrites(b) {
      let pending = 0;
      const subs = new Set();
      const emit = () => subs.forEach(f => { try { f(pending); } catch (e) {} });
      const wrap = (fn) => function (...args) {
        pending++; emit();
        let p;
        try { p = Promise.resolve(fn.apply(b, args)); } catch (e) { p = Promise.reject(e); }
        const done = () => { pending--; emit(); };
        p.then(done, done);
        return p;
      };
      return Object.assign(Object.create(b), {
        set: wrap(b.set), update: wrap(b.update), remove: wrap(b.remove),
        pendingWrites() { return pending; },
        onPending(cb) { subs.add(cb); return () => subs.delete(cb); }
      });
    }

    // Kaksi tietokantaa: verkko (Firebase tai testitilan paikallinen) ja tämä laite ("Vain tällä laitteella" -tapahtumat).
    // Sovellus käyttää aina backend-oliota; useDevice(true) ohjaa kaikki kutsut laitteen tietokantaan avatun
    // tapahtuman ajaksi. Yhteyden tila kerrotaan vain verkkotietokannasta (laitteella tallennus onnistuu aina).
    function createRoutedBackend(net, device) {
      let cur = net, netConn = true;
      const subs = new Set();
      const fwd = (name) => (...args) => cur[name](...args);
      return {
        get mode() { return cur === device ? 'device' : net.mode; },
        net, device,
        isDevice() { return cur === device; },
        useDevice(on) {
          const next = on ? device : net;
          if (next === cur) return;
          cur = next;
          subs.forEach(cb => { try { cb(on ? true : netConn); } catch (e) {} });
        },
        ensureAuth: fwd('ensureAuth'), reauth: fwd('reauth'), uid: fwd('uid'),
        get: fwd('get'), set: fwd('set'), update: fwd('update'), remove: fwd('remove'),
        listen: fwd('listen'), refresh: fwd('refresh'),
        onConnection(cb) {
          subs.add(cb);
          if (net.onConnection) net.onConnection((c) => { netConn = c; if (cur === net) cb(c); });
          if (cur === device) cb(true);
        }
      };
    }

    // Laitteen tapahtuman koodi: 6 merkkiä, jotta se ei voi sekoittua verkon 5-merkkisiin koodeihin
    // viimeisimpien tapahtumien listassa.
    function generateDeviceId() { return generateId() + ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)]; }

    // Tiedostoon vienti ja tuonti (varmuuskopio tai siirto toiselle laitteelle)
    const EXPORT_KIND = 'kisa-event';
    function eventExportData(ev, now = Date.now()) {
      const e = JSON.parse(JSON.stringify(ev || {}));
      delete e.upload;
      return { kind: EXPORT_KIND, version: 1, exportedAt: new Date(now).toISOString(), event: e };
    }
    function parseEventImport(text) {
      let o;
      try { o = JSON.parse(text); } catch (e) { throw new Error('Tiedosto ei ole tapahtuman vientitiedosto.'); }
      const ev = o && o.kind === EXPORT_KIND ? o.event : null;
      if (!ev || typeof ev !== 'object') throw new Error('Tiedosto ei ole tapahtuman vientitiedosto.');
      const names = Array.isArray(ev.playerNames) ? ev.playerNames : [];
      if (names.length < 4 || names.some(n => typeof n !== 'string' || playerNameError(n))) throw new Error('Tiedoston pelaajalista on virheellinen.');
      const type = ev.type || 'kisa';
      if (!EVENT_TYPES.includes(type)) throw new Error('Tuntematon pelimuoto: ' + type);
      if (type === 'kisa' ? !(ev.courts && ev.rounds) : !ev.games) throw new Error('Tiedostosta puuttuu tapahtuman kierrokset.');
      return ev;
    }
    // ---- Vientiruutu (5.26.0, Samuelin pyyntö 17.12.2026): koko tapahtuma, pohja uudelle tapahtumalle tai tulokset ----
    // Pohja (kind 'amexi-template') ei sisällä tuloksia: osallistujat luontilomakkeen tekstimuodossa (formatParticipants)
    // sekä valittaessa pelimuoto ja asetukset. Tuonti avaa Uusi tapahtuma -lomakkeen esitäytettynä.
    const TEMPLATE_KIND = 'amexi-template';
    // Tapahtuman osallistujat kaikissa pelimuodoissa: { names, genders, levels, pairs (voimassa olevat), inactive (Set) }
    function eventParticipants(ev) {
      const names = ((ev && ev.playerNames) || []).filter(n => typeof n === 'string');
      const lvRaw = decodeMap(ev && ev.startLevels), levels = {};
      names.forEach(n => { const v = Number(lvRaw[n]); if (lvRaw[n] != null && Number.isFinite(v)) levels[n] = v; });
      const px = eventType(ev) === 'parisarja';
      const genders = px ? pxGenders(ev) : {};
      const next = px ? mxRounds(ev).length : 0;
      const pairs = px ? pxPairs(ev).filter(p => p.to == null || p.to > next).map(p => [p.a, p.b]) : [];
      const ina = decodeMap(ev && ev.inactive);
      return { names, genders, levels, pairs, inactive: new Set(names.filter(n => ina[n])) };
    }
    // Tapahtuman asetukset luontilomakkeen tilan muodossa (createTypeState): pohjan tuonti esitäyttää ne
    function eventCreateSettings(ev) {
      const type = eventType(ev);
      if (type === 'kisa') return { seed: !!(ev && ev.useSeedPrior) };
      const s = mxSettings(ev);
      const out = { scoring: s.scoring, pointsMode: s.pointsMode, pairingMode: s.pairingMode, pxMode: s.pxMix ? 'mix' : s.pxCross ? 'all' : 'series' };
      if (s.pxMix) Object.assign(out, { pxTarget: s.pxTarget, pxChem: s.pxChem });
      if (type === 'mexicano' || type === 'kunkku') out.seed = !!(ev && ev.useSeedPrior);
      if (s.winningScore) out.target = { [s.pointsMode]: s.winningScore };
      if (type !== 'americano') out.courts = s.courts;
      return out;
    }
    // opts: { gender, level, pairs, inactive, settings, name } (true = mukaan)
    function eventTemplateData(ev, opts = {}, now = Date.now()) {
      const P = eventParticipants(ev);
      const names = P.names.filter(n => opts.inactive || !P.inactive.has(n));
      const inSet = new Set(names);
      const useG = !!opts.gender && names.some(n => P.genders[n]);
      const useL = !!opts.level && names.some(n => P.levels[n] != null);
      const pairs = opts.pairs ? P.pairs.filter(([a, b]) => inSet.has(a) && inSet.has(b)) : [];
      const players = names.map(n => Object.assign({ name: n }, useG && P.genders[n] ? { gender: P.genders[n] } : {}, useL && P.levels[n] != null ? { level: P.levels[n] } : {}));
      const text = formatParticipants({ names, genders: P.genders, levels: P.levels, pairs }, { gender: useG, level: useL, pairs: pairs.length > 0 });
      const out = { kind: TEMPLATE_KIND, version: 1, exportedAt: new Date(now).toISOString() };
      if (opts.settings) { out.type = eventType(ev); out.settings = eventCreateSettings(ev); }
      if (opts.name && ev && ev.name) out.name = String(ev.name).slice(0, 60);
      out.players = players;
      if (pairs.length) out.pairs = pairs;
      out.text = text;
      return out;
    }
    // Pohjan luonti-tila: { type (tai null = oletus), name, names (teksti), settings (createTypeState-kentät) }
    function parseTemplateImport(o) {
      const bad = () => new Error('Tiedosto ei ole tapahtuman vientitiedosto.');
      if (!o || o.kind !== TEMPLATE_KIND) throw bad();
      let text = typeof o.text === 'string' ? o.text : '';
      if (!text.trim() && Array.isArray(o.players)) text = o.players.map(p => p && typeof p.name === 'string' ? p.name : '').filter(Boolean).join('\n');
      text = text.replace(/\r\n?/g, '\n').trim();
      if (!text || text.length > 20000) throw new Error('Tiedoston pelaajalista on virheellinen.');
      const type = o.type == null ? null : o.type;
      if (type !== null && !EVENT_TYPES.includes(type)) throw new Error('Tuntematon pelimuoto: ' + type);
      const settings = {};
      const s = type && o.settings && typeof o.settings === 'object' ? o.settings : {};
      if (typeof s.seed === 'boolean') settings.seed = s.seed;
      if (s.scoring === 'win' || s.scoring === 'points') settings.scoring = s.scoring;
      if (MX_POINTS_MODES.includes(s.pointsMode)) settings.pointsMode = s.pointsMode;
      if (s.pairingMode === '1+3' || s.pairingMode === '1+4') settings.pairingMode = s.pairingMode;
      if (s.pxMode === 'all' || s.pxMode === 'series' || s.pxMode === 'mix') settings.pxMode = s.pxMode;
      if (PX_TARGETS.includes(Number(s.pxTarget))) settings.pxTarget = Number(s.pxTarget);
      if (s.pxChem in PX_CHEM) settings.pxChem = s.pxChem;
      const c = Math.floor(Number(s.courts));
      if (c >= 1 && c <= 50) settings.courts = c;
      if (s.target && typeof s.target === 'object') {
        const t = {};
        Object.keys(s.target).forEach(k => { const v = Math.floor(Number(s.target[k])); if (MX_POINTS_MODES.includes(k) && v >= 1 && v <= 99) t[k] = v; });
        if (Object.keys(t).length) settings.target = t;
      }
      return { type, name: typeof o.name === 'string' ? o.name.slice(0, 60) : '', names: text, settings };
    }
    // Etusivun tuonti: { kind: 'event', event } tai { kind: 'template', template }
    function parseImportFile(text) {
      let o;
      try { o = JSON.parse(text); } catch (e) { throw new Error('Tiedosto ei ole tapahtuman vientitiedosto.'); }
      if (o && o.kind === TEMPLATE_KIND) return { kind: 'template', template: parseTemplateImport(o) };
      return { kind: 'event', event: parseEventImport(text) };
    }
    // Tulokset CSV:nä (puolipiste-erotin, Excel suomeksi): perustiedot, sijoitus ja ottelut. Ei tuoda takaisin.
    function csvCell(v) {
      const s = v == null ? '' : String(v);
      return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    function eventResultsCsv(ev) {
      const rows = [], row = (...c) => rows.push(c.map(csvCell).join(';'));
      const type = eventType(ev), px = type === 'parisarja';
      row('Tapahtuma', (ev && ev.name) || '');
      row('Pelimuoto', EVENT_TYPE_LABELS[type] || type);
      row('Päivä', ev && ev.createdAt && !isNaN(Date.parse(ev.createdAt)) ? new Date(ev.createdAt).toLocaleDateString('fi-FI', { timeZone: EVENT_TZ }) : '');
      row('Pelaajia', ((ev && ev.playerNames) || []).length);
      const statCols = (x) => [x.played, x.wins, x.ties, x.losses, x.pointsFor, x.pointsAgainst, x.pointsFor - x.pointsAgainst];
      const statHead = ['Pelit', 'Voitot', 'Tasapelit', 'Tappiot', 'Pisteet', 'Vastustajien pisteet', 'Piste-ero'];
      rows.push('');
      if (px) {
        const st = pxStandings(ev);
        Object.keys(st).forEach(sr => {
          row('Parisijoitus: ' + (PX_SERIES_LABELS[sr] || sr));
          row('Sija', 'Pari', ...statHead);
          st[sr].forEach(x => row(x.place == null ? '' : x.place, x.name, ...statCols(x)));
          rows.push('');
        });
        row('Pelaajien tilastot');
        row('Pelaaja', ...statHead);
        mxStandings(ev).forEach(x => row(x.name, ...statCols(x)));
      } else {
        row('Sijoitus');
        row('Sija', 'Pelaaja', ...statHead);
        if (type === 'kisa') computeOverallStandings(ev).forEach((x, i) => row(i + 1, x.name, ...statCols(x)));
        else mxStandings(ev).forEach(x => row(x.place == null ? '' : x.place, x.name, ...statCols(x)));
      }
      rows.push('');
      row('Ottelut');
      const team = (t) => (t || []).join(' + ');
      if (type === 'kisa') {
        row('Kierros', 'Erä', 'Kenttä', 'Joukkue 1', 'Joukkue 2', 'Pisteet 1', 'Pisteet 2');
        const cycles = ((ev && ev.previousCycles) || []).concat([{ courts: ev && ev.courts, rounds: ev && ev.rounds }]);
        cycles.forEach((cy, ci) => (cy.rounds || []).forEach((rd, ri) => (cy.courts || []).forEach(court => {
          const res = rd && rd.results && rd.results[court.courtIndex], p = getRoundPairing(court, ri);
          if (!res || !p) return;
          row(ci + 1, ri + 1, court.courtNumber, team(p.team1), team(p.team2), Number(res.team1Score), Number(res.team2Score));
        })));
      } else {
        row('Kierros', 'Kenttä', 'Joukkue 1', 'Joukkue 2', 'Pisteet 1', 'Pisteet 2', 'Tauolla');
        mxRounds(ev).forEach((rd, r) => {
          rd.matches.forEach((m, c) => {
            const res = mxResult(ev, r, c);
            row(r + 1, c + 1, team(m.t1), team(m.t2), res ? res.a : (mxSkipped(ev, r, c) ? 'ohitettu' : ''), res ? res.b : '', c === 0 ? rd.sitOuts.join(', ') : '');
          });
        });
      }
      return rows.join('\r\n') + '\r\n';
    }
    // ---------- Kierroksen vaihto ja kierrosilmoitus (5.3.0) ----------
    // Seuraava kierros alkaa automaattisesti, kun kierroksen kaikki tulokset on kirjattu: sen aloittaa laite, joka
    // tallensi viimeisen tuloksen (varalla mikä tahansa auki oleva laite). roundStartedAt (ms) kasvaa jokaisessa
    // vaihdossa, ja tietokannan säännöt hylkäävät toisen laitteen yrityksen luoda sama kierros uudelleen.
    const RESULT_FIX_MS = 3 * 60000;       // pelaaja voi korjata edellisen kierroksen tulosta 3 min vaihdon jälkeen
    const AUTO_ADVANCE_FALLBACK_MS = 6000; // varalaitteet odottavat 6–12 s ennen kuin aloittavat kierroksen itse
    function nextRoundStartedAt(ev, now) {
      const prev = Number(ev && ev.roundStartedAt) || 0;
      return Math.max(Math.round(Number(now) || 0), prev + 1);
    }
    // Käynnissä oleva kierros: index (0 = ensimmäinen), complete (kaikki tulokset kirjattu), startedAt (ms tai null)
    function roundState(ev) {
      if (!ev) return { index: 0, complete: false, startedAt: null };
      if (isMxEvent(ev)) {
        const r = mxRounds(ev).length - 1;
        const g = r >= 0 ? mxList(ev.games)[r] : null;
        const t = Number(g && g.startedAt);
        return { index: Math.max(0, r), complete: r >= 0 && mxRoundComplete(ev, r), startedAt: t > 0 ? t : null };
      }
      const cycles = ev.previousCycles || [];
      const last = cycles[cycles.length - 1];
      const t = last && last.completedAt ? Date.parse(last.completedAt) : NaN;
      return { index: cycles.length, complete: isCycleComplete(ev), startedAt: t > 0 ? t : null };
    }
    // Kisa: seuraava kierros backend.update-muodossa (events/{koodi}). Päättynyt kierros lisätään historiaan omaan
    // polkuunsa, jotta säännöt voivat tarkistaa, ettei sitä ole jo lisätty.
    function kisaNextCycleUpdate(ev, now) {
      if (!isCycleComplete(ev)) return { error: 'Kierros ei ole vielä valmis.' };
      const t = nextRoundStartedAt(ev, now);
      const standings = computeStandings(ev);
      const { courts, restCounts, lastRestCycle } = computeNextCycle(ev);
      const n = (ev.previousCycles || []).length;
      return {
        update: {
          ['previousCycles/' + n]: { courts: ev.courts, rounds: ev.rounds, standings, completedAt: new Date(t).toISOString() },
          courts, rounds: [0, 1, 2].map(i => ({ roundIndex: i, results: {} })),
          restCounts: encodeMap(restCounts), lastRestCycle: encodeMap(lastRestCycle), roundStartedAt: t
        }
      };
    }
    function nextRoundUpdate(ev, now) {
      if (!ev || isEventClosed(ev, now)) return { error: 'Tapahtuma on päätetty.' };
      return isMxEvent(ev) ? mxNextRoundUpdate(ev, { now }) : kisaNextCycleUpdate(ev, now);
    }
    // Uudet pelimuodot: pelaaja voi kirjata käynnissä olevan kierroksen ja korjata edellisen kierroksen tulosta
    // RESULT_FIX_MS ajan uuden kierroksen alusta (jo arvotut parit eivät muutu, sijoitus päivittyy).
    function mxPlayerCanEdit(ev, r, now) {
      if (!ev || isEventClosed(ev, now)) return false;
      const cur = mxRounds(ev).length - 1;
      if (r === cur) return true;
      if (r !== cur - 1) return false;
      const st = roundState(ev).startedAt;
      return st != null && now - st < RESULT_FIX_MS;
    }
    const rpTeam = (t, me) => { const o = t.filter(p => p !== me); return o.length ? o.join(' + ') : ''; };
    // Kierrosilmoituksen sisältö. name = tämän laitteen pelaaja (tai null: yleisnäkymä kaikista kentistä).
    // { title, subtitle, personal: { last, move, headline, lines } | null, overview: [{ label, text }], sitOuts }
    // Kierroksen yhteenveto pelaajalle (käytettiin kierrosilmoituksessa, joka poistettiin 5.10.0:ssa; säilytetty testattuna logiikkana).
    function roundPopupInfo(ev, name) {
      return isMxEvent(ev) ? mxRoundPopupInfo(ev, name) : kisaRoundPopupInfo(ev, name);
    }
    function mxRoundPopupInfo(ev, name) {
      const rounds = mxRounds(ev), r = rounds.length - 1, round = rounds[r] || { matches: [], sitOuts: [] }, prev = rounds[r - 1];
      const win = mxSettings(ev).scoring === 'win', kunkku = eventType(ev) === 'kunkku';
      const out = {
        title: `Kierros ${r} päättyi`, subtitle: `Kierros ${r + 1} alkaa`, personal: null,
        overview: round.matches.map((m, c) => ({ label: `Kenttä ${c + 1}`, text: (m.series ? pxMatchLabel(ev, m) + ': ' : '') + `${m.t1.join(' + ')} – ${m.t2.join(' + ')}` })),
        sitOuts: round.sitOuts.slice()
      };
      if (!name) return out;
      const p = { last: null, move: null, headline: '', lines: [] };
      const pc = prev ? prev.matches.findIndex(m => m.t1.includes(name) || m.t2.includes(name)) : -1;
      if (prev && pc >= 0) {
        const m = prev.matches[pc], inT1 = m.t1.includes(name), res = mxResult(ev, r - 1, pc);
        if (!res) p.last = { text: mxSkipped(ev, r - 1, pc) ? 'Peliä ei pelattu' : 'Ei tulosta', tone: 'stay', played: true };
        else {
          const my = inT1 ? res.a : res.b, op = inT1 ? res.b : res.a;
          const w = my > op ? 'Voitto' : my < op ? 'Tappio' : 'Tasapeli';
          p.last = { text: win ? w : `${w} ${my}–${op}`, tone: my > op ? 'up' : my < op ? 'down' : 'stay', played: true };
        }
      } else if (prev && prev.sitOuts.includes(name)) p.last = { text: 'Olit tauolla', tone: 'stay' };
      const c = round.matches.findIndex(m => m.t1.includes(name) || m.t2.includes(name));
      if (c >= 0) {
        const m = round.matches[c], mine = m.t1.includes(name) ? m.t1 : m.t2, opp = mine === m.t1 ? m.t2 : m.t1;
        p.headline = `Kenttä ${c + 1}${m.series ? ' · ' + pxMatchLabel(ev, m) : ''}`;
        const partner = rpTeam(mine, name);
        if (partner) p.lines.push(`Parisi: ${partner}`);
        p.lines.push(`Vastassa: ${opp.join(' + ')}`);
        if (kunkku && pc >= 0) p.move = c < pc ? { text: `▲ Nousit kentälle ${c + 1}`, tone: 'up' } : c > pc ? { text: `▼ Siirryt kentälle ${c + 1}`, tone: 'down' } : { text: `Pysyt kentällä ${c + 1}`, tone: 'stay' };
      } else if (round.sitOuts.includes(name)) { p.headline = 'Tauko'; p.lines.push('Olet tauolla tällä kierroksella.'); }
      else { p.headline = 'Et pelaa'; p.lines.push('Et ole mukana tällä kierroksella.'); }
      out.personal = p;
      return out;
    }
    function kisaRoundPopupInfo(ev, name) {
      const cycles = ev.previousCycles || [], n = cycles.length, last = cycles[n - 1] || null;
      const courts = ev.courts || [];
      const out = {
        title: `Kierros ${n} päättyi`, subtitle: `Kierros ${n + 1} alkaa`, personal: null,
        overview: courts.map(c => ({ label: `Kenttä ${c.courtNumber}`, text: (c.players || []).join(', ') })),
        sitOuts: []
      };
      if (!name) return out;
      const p = { last: null, move: null, headline: '', lines: [] };
      const oc = last ? (last.courts || []).find(c => (c.players || []).includes(name)) : null;
      if (oc) {
        let w = 0, t = 0, l = 0;
        for (let r = 0; r < 3; r++) {
          const pair = getRoundPairing(oc, r), res = last.rounds && last.rounds[r] && last.rounds[r].results && last.rounds[r].results[oc.courtIndex];
          if (!pair || !res || pair.resting === name) continue;
          const inT1 = (pair.team1 || []).includes(name);
          const my = inT1 ? res.team1Score : res.team2Score, op = inT1 ? res.team2Score : res.team1Score;
          if (my > op) w++; else if (my < op) l++; else t++;
        }
        p.last = { text: `Kenttä ${oc.courtNumber}, ${w}–${t}–${l} (V–T–H)`, tone: w > l ? 'up' : w < l ? 'down' : 'stay' };
      }
      const nc = courts.find(c => (c.players || []).includes(name));
      if (nc) {
        p.headline = `Kenttä ${nc.courtNumber}`;
        if (oc) p.move = nc.courtNumber < oc.courtNumber ? { text: `▲ Nousit kentälle ${nc.courtNumber}`, tone: 'up' }
          : nc.courtNumber > oc.courtNumber ? { text: `▼ Siirryt kentälle ${nc.courtNumber}`, tone: 'down' } : { text: `Pysyt kentällä ${nc.courtNumber}`, tone: 'stay' };
        const others = nc.players.filter(x => x !== name);
        p.lines.push(`Kentällä myös: ${others.join(', ')}`);
        const pair = getRoundPairing(nc, 0);
        if (pair) {
          if (pair.resting === name) p.lines.push('Erä 1: lepäät');
          else {
            const mine = (pair.team1 || []).includes(name) ? pair.team1 : pair.team2, opp = mine === pair.team1 ? pair.team2 : pair.team1;
            p.lines.push(`Erä 1: sinä + ${rpTeam(mine, name)} vs. ${(opp || []).join(' + ')}`);
          }
        }
      } else { p.headline = 'Et pelaa'; p.lines.push('Et ole mukana tällä kierroksella.'); }
      out.personal = p;
      return out;
    }

    // ---------- Luonnin oletusarvot (5.13.0, pääkäyttäjäsivu) ----------
    // Pääkäyttäjä tallentaa oletukset polkuun config/createDefaults; luontilomake täyttää niillä valintansa. Puuttuva tai
    // virheellinen arvo korvataan sovelluksen omalla oletuksella, joten vanha tai osittainen tallennus ei riko luontia.
    const CREATE_DEFAULTS_BASE = {
      type: 'kisa', device: false,
      kisa: { seed: true },
      americano: { scoring: 'points', pointsMode: 'total', total: 24, to: 21 },
      mexicano: { scoring: 'points', pointsMode: 'total', total: 24, to: 21, pairingMode: '1+4', courts: 0 },
      kunkku: { scoring: 'points', pointsMode: 'to', to: 21, courts: 0 },
      parisarja: { scoring: 'points', pointsMode: 'total', total: 24, to: 21, pxMode: 'all', courts: 0 }
    };
    const CREATE_MAX_COURTS = 20;
    function createPointModesFor(type) { return type === 'kunkku' ? ['to', 'free'] : MX_POINTS_MODES.slice(); }
    function normalizeCreateDefaults(raw) {
      const r = raw && typeof raw === 'object' ? raw : {};
      const B = CREATE_DEFAULTS_BASE;
      const int = (v, lo, hi, d) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
      const out = { type: EVENT_TYPES.includes(r.type) ? r.type : B.type, device: r.device === true };
      const k = r.kisa && typeof r.kisa === 'object' ? r.kisa : {};
      out.kisa = { seed: typeof k.seed === 'boolean' ? k.seed : B.kisa.seed };
      EVENT_TYPES.filter(t => t !== 'kisa').forEach(t => {
        const b = B[t], v = r[t] && typeof r[t] === 'object' ? r[t] : {};
        const o = { scoring: v.scoring === 'win' || v.scoring === 'points' ? v.scoring : b.scoring };
        o.pointsMode = createPointModesFor(t).includes(v.pointsMode) ? v.pointsMode : b.pointsMode;
        if ('total' in b) o.total = int(v.total, 1, MX_MAX_SCORE, b.total);
        o.to = int(v.to, 1, MX_MAX_SCORE, b.to);
        if ('pairingMode' in b) o.pairingMode = v.pairingMode === '1+3' || v.pairingMode === '1+4' ? v.pairingMode : b.pairingMode;
        if ('pxMode' in b) o.pxMode = v.pxMode === 'all' || v.pxMode === 'series' || v.pxMode === 'mix' ? v.pxMode : b.pxMode;
        if ('courts' in b) o.courts = int(v.courts, 0, CREATE_MAX_COURTS, b.courts);
        out[t] = o;
      });
      return out;
    }
    // Luontilomakkeen pelimuotokohtaiset valinnat oletuksista (index.html: createState). courts null = automaattinen.
    function createTypeState(defaults, type) {
      const d = normalizeCreateDefaults(defaults);
      if (!EVENT_TYPES.includes(type) || type === 'kisa') return { seed: d.kisa.seed, scoring: 'points', pointsMode: null, target: {}, pairingMode: '1+4', pxMode: 'series', courts: null };
      const t = d[type];
      const target = { to: t.to };
      if (t.total != null) target.total = t.total;
      return { seed: true, scoring: t.scoring, pointsMode: t.pointsMode, target, pairingMode: t.pairingMode || '1+4', pxMode: t.pxMode || 'series', courts: t.courts || null };
    }
    // ==== PURE-LOGIC-END

    // ---------- Firebase-tietokanta (ladataan vain tuotantotilassa) ----------
    function createFirebaseBackend() {
      let M = null;
      async function load() {
        if (M) return M;
        const [appM, dbM, authM] = await Promise.all([
          import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js"),
          import("https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js"),
          import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js")
        ]);
        const app = appM.initializeApp(firebaseConfig);
        M = { dbM, authM, db: dbM.getDatabase(app), auth: authM.getAuth(app) };
        return M;
      }
      const refOf = (m, path) => path ? m.dbM.ref(m.db, path) : m.dbM.ref(m.db);
      return {
        mode: 'firebase',
        async ensureAuth() {
          const m = await load();
          if (m.auth.currentUser) return m.auth.currentUser.uid;
          return new Promise((resolve, reject) => {
            let resolved = false;
            const unsub = m.authM.onAuthStateChanged(m.auth, (user) => { if (user && !resolved) { resolved = true; unsub(); resolve(user.uid); } });
            m.authM.signInAnonymously(m.auth).catch((error) => { if (!resolved) { resolved = true; unsub(); reject(error); } });
          });
        },
        async reauth() {
          const m = await load();
          if (m.auth.currentUser) { try { await m.auth.currentUser.getIdToken(true); return; } catch (_) {} }
          await m.authM.signInAnonymously(m.auth);
        },
        uid() { return M && M.auth.currentUser ? M.auth.currentUser.uid : null; },
        async get(path) { const m = await load(); const s = await m.dbM.get(refOf(m, path)); return s.exists() ? s.val() : null; },
        async set(path, val) { const m = await load(); return m.dbM.set(refOf(m, path), val); },
        async update(path, obj) { const m = await load(); return m.dbM.update(refOf(m, path), obj); },
        async remove(path) { const m = await load(); return m.dbM.remove(refOf(m, path)); },
        // Päivitä: yhteys katkaistaan ja avataan uudelleen, sitten tila haetaan palvelimelta. Jonossa olevat
        // kirjoitukset säilyvät (ne lähetetään, kun yhteys palaa), toisin kuin sivun uudelleenlatauksessa.
        async refresh(path) {
          const m = await load();
          m.dbM.goOffline(m.db);
          m.dbM.goOnline(m.db);
          const s = await m.dbM.get(refOf(m, path));
          return s.exists() ? s.val() : null;
        },
        onConnection(cb) {
          load().then(m => m.dbM.onValue(m.dbM.ref(m.db, '.info/connected'), (s) => cb(!!s.val()))).catch(() => {});
        },
        listen(path, cb, errCb) {
          let unsub = null, cancelled = false;
          load().then(m => {
            if (cancelled) return;
            unsub = m.dbM.onValue(refOf(m, path), (s) => cb(s.exists() ? s.val() : null), (e) => { if (errCb) errCb(e); });
          }).catch(e => { if (errCb) errCb(e); });
          return () => { cancelled = true; if (unsub) unsub(); };
        }
      };
    }

    const backend = trackPendingWrites(createRoutedBackend(
      LOCAL_MODE ? createLocalBackend() : createFirebaseBackend(),
      createLocalBackend('APPL_devicedb', { noLatency: true, mode: 'device' })));

    // ---------- Verkko-operaatiot: aikakatkaisu ja uudelleenyritys ----------
    function isPermissionError(e) {
      if (!e) return false;
      const code = String(e.code || '').toUpperCase();
      const msg = String(e.message || '').toLowerCase();
      return code.includes('PERMISSION') || msg.includes('permission_denied') || msg.includes('permission denied');
    }
    function isTimeoutError(e) { return !!(e && e.message && e.message.indexOf('Aikakatkaisu') === 0); }

    function withTimeout(promise, timeoutMs = OP_TIMEOUT_MS, isWrite = false) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new Error(isWrite
              ? 'Aikakatkaisu – tallennus voi silti onnistua, kun yhteys palaa. Tarkista tilanne ennen kuin yrität uudelleen.'
              : 'Aikakatkaisu – yhteys ei vastaa. Tarkista verkkoyhteys ja yritä uudelleen.'));
          }
        }, timeoutMs);
        Promise.resolve(promise).then(
          (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } },
          (e) => { if (!settled) { settled = true; clearTimeout(timer); reject(e); } }
        );
      });
    }

    // Luku: yritetään uudelleen oikeusvirheellä ja aikakatkaisulla.
    // Kirjoitus: vain oikeusvirheellä (aikakatkaisun jälkeen kirjoitus voi olla jonossa -> ei tuplakirjoitusta).
    async function withAuthRetry(fn, opts = {}) {
      const { write = false, timeoutMs = OP_TIMEOUT_MS } = opts;
      try {
        return await withTimeout(Promise.resolve().then(fn), timeoutMs, write);
      } catch (e) {
        if (isPermissionError(e) || (!write && isTimeoutError(e))) {
          try { await backend.reauth(); } catch (_) {}
          return await withTimeout(Promise.resolve().then(fn), timeoutMs, write);
        }
        throw e;
      }
    }

// ---------- "Vain tällä laitteella" -tapahtumat: luonti, tuonti ja Lähetä verkkoon ----------
// Uusi tapahtuma laitteen tietokantaan samoilla poluilla kuin verkossa (järjestäjäkoodi mukana, jotta
// hallinta ja poisto toimivat samalla koodilla). Palauttaa { playerCode, organizerCode }.
async function writeDeviceEvent(ev) {
  const dev = backend.device;
  let playerCode = null, organizerCode = null;
  for (let i = 0; i < 20 && !(playerCode && organizerCode); i++) {
    const c = generateDeviceId();
    if (c === playerCode || await dev.get('events/' + c) || await dev.get('organizerCodes/' + c)) continue;
    if (!playerCode) playerCode = c; else organizerCode = c;
  }
  if (!playerCode || !organizerCode) throw new Error('Koodin luonti epäonnistui.');
  const uid = await dev.ensureAuth();
  await dev.update('', {
    ['events/' + playerCode]: Object.assign({}, ev, { playerCode }),
    ['organizerCodes/' + organizerCode]: playerCode,
    ['organizerSecret/' + playerCode]: organizerCode,
    [`organizerClaims/${playerCode}/${uid}`]: organizerCode
  });
  return { playerCode, organizerCode };
}

// Lähetä verkkoon: laitteen tapahtuma kopioidaan verkkoon tavallisena tapahtumana uusilla koodeilla.
// Koodit tallennetaan ensin laitteen tapahtumaan (upload), jotta keskeytynyt lähetys jatkuu samoilla koodeilla
// eikä tapahtuma päädy verkkoon kahdesti. Laitteen kopio poistetaan vasta, kun palvelin on vahvistanut tallennuksen.
async function uploadDeviceEvent(deviceCode) {
  const dev = backend.device, net = backend.net;
  const ev = await dev.get('events/' + deviceCode);
  if (!ev) throw new Error('Tapahtumaa ei löytynyt tältä laitteelta.');
  const T = 20000;
  const uid = await withTimeout(net.ensureAuth(), T);
  let codes = ev.upload && ev.upload.playerCode && ev.upload.organizerCode ? ev.upload : null;
  let done = false;
  if (codes) {
    const [onNet, sec] = await Promise.all([
      withTimeout(net.get('events/' + codes.playerCode), T),
      withTimeout(net.get('organizerCodes/' + codes.organizerCode), T)
    ]);
    if (onNet && sec === codes.playerCode) done = true;        // edellinen lähetys ehti perille
    else if (onNet || sec) codes = null;                        // koodit ehti käyttää joku muu
  }
  if (!codes) {
    const fresh = [];
    for (let i = 0; i < 20 && fresh.length < 2; i++) {
      const c = generateId();
      if (fresh.includes(c)) continue;
      const [a, b] = await Promise.all([withTimeout(net.get('events/' + c), T), withTimeout(net.get('organizerCodes/' + c), T)]);
      if (!a && !b) fresh.push(c);
    }
    if (fresh.length < 2) throw new Error('Koodin luonti epäonnistui.');
    codes = { playerCode: fresh[0], organizerCode: fresh[1] };
    await dev.set(`events/${deviceCode}/upload`, codes);
  }
  if (!done) {
    const data = JSON.parse(JSON.stringify(ev));
    delete data.upload;
    data.playerCode = codes.playerCode;
    data.uploadedAt = new Date().toISOString();
    await withTimeout(net.update('', {
      ['events/' + codes.playerCode]: data,
      ['organizerCodes/' + codes.organizerCode]: codes.playerCode,
      ['organizerSecret/' + codes.playerCode]: codes.organizerCode,
      [`organizerClaims/${codes.playerCode}/${uid}`]: codes.organizerCode
    }), T, true);
  }
  const devOrg = await dev.get('organizerSecret/' + deviceCode);
  const duid = await dev.ensureAuth();
  await dev.update('', {
    ['events/' + deviceCode]: null, ['organizerSecret/' + deviceCode]: null, [`organizerClaims/${deviceCode}/${duid}`]: null,
    ...(devOrg ? { ['organizerCodes/' + devOrg]: null } : {})
  });
  return { playerCode: codes.playerCode, organizerCode: codes.organizerCode };
}

// Tiedoston lataus selaimeen
function downloadFile(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// Koko tapahtuman vientitiedosto
function downloadEventFile(ev) {
  const safe = String(ev.name || ev.playerCode || 'tapahtuma').replace(/[^\wåäöÅÄÖ-]+/g, '_').slice(0, 40);
  downloadFile(`${safe}_${(ev.createdAt || new Date().toISOString()).slice(0, 10)}.json`, JSON.stringify(eventExportData(ev), null, 2), 'application/json');
}

// ---------- Automaattinen kierroksen vaihto (5.3.0) ----------
// Kun kierroksen viimeinen tulos tallentuu, sen tallentanut laite aloittaa seuraavan kierroksen heti (afterWrite).
// Varalla jokainen auki oleva laite, jolla on yhteys, aloittaa sen 6–12 s kuluttua, jos kukaan ei ehtinyt
// (esim. viimeisen tuloksen kirjaajan yhteys katkesi). Tietokannan säännöt päästävät läpi vain ensimmäisen.
// Kierrosilmoitus (30 s popup) poistettiin 5.10.0:ssa Samuelin pyynnöstä: uusi kierros näkyy suoraan näkymässä.
// opts: { code(), canAuto() (yhteys kunnossa) }
function createRoundFlow(opts) {
  let timer = null, busy = false;
  async function start() {
    const code = opts.code();
    if (busy || !code) return false;
    busy = true;
    try {
      const fresh = await withTimeout(backend.get('events/' + code));
      if (!fresh || !roundState(fresh).complete) return false;
      const u = nextRoundUpdate(fresh, Date.now());
      if (u.error) return false;
      await withTimeout(backend.update('events/' + code, u.update), OP_TIMEOUT_MS, true);
      return true;
    } catch (e) {
      // Toinen laite ehti ensin (säännöt hylkäävät saman kierroksen) tai säännöt eivät vielä salli pelaajalle
      console.warn('Seuraavaa kierrosta ei aloitettu tältä laitteelta:', (e && e.message) || e);
      return false;
    } finally { busy = false; }
  }
  return {
    afterWrite() { clearTimeout(timer); timer = null; return start(); },
    onData(ev) {
      clearTimeout(timer); timer = null;
      if (!ev) return;
      const st = roundState(ev);
      if (st.complete && !isEventClosed(ev, Date.now()) && opts.canAuto()) {
        timer = setTimeout(() => { timer = null; if (opts.canAuto()) start(); }, AUTO_ADVANCE_FALLBACK_MS * (1 + Math.random()));
      }
    },
    reset() { clearTimeout(timer); timer = null; }
  };
}

// ---------- TV-näkymän runko (5.4.0), yhteinen Kisalle ja peli.html:lle ----------
// Matala ylätunniste (nimi, tila, QR), alla kaksi saraketta: vasemmalla kentät, oikealla sijoitus. Sarakkeiden
// välistä jakoa voi vetää ja kumman tahansa voi piilottaa; valinnat muistetaan tällä laitteella (localStorage).
// Kummankin sarakkeen sisältö skaalataan suurimpaan fonttiin, jolla kaikki mahtuu näkyviin (fitPane).
const TV_LAYOUT_KEY = 'APP_tvLayout';
const TV_SPLIT_MIN = 0.15, TV_SPLIT_MAX = 0.85, TV_SPLIT_DEFAULT = 0.45;

function tvLoadLayout() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(TV_LAYOUT_KEY) || '{}') || {}; } catch (e) { c = {}; }
  const split = Number(c.split);
  return {
    split: split >= TV_SPLIT_MIN && split <= TV_SPLIT_MAX ? split : TV_SPLIT_DEFAULT,
    hideLeft: c.hideLeft === true && c.hideRight !== true,
    hideRight: c.hideRight === true
  };
}

function tvInjectStyle() {
  if (document.getElementById('tvxStyle')) return;
  const st = document.createElement('style');
  st.id = 'tvxStyle';
  st.textContent = `
    .tvx { position: fixed; inset: 0; display: flex; flex-direction: column; gap: 1vh; padding: 1vh 1.2vw 1.2vh; background: #0a0a0f; color: #fff; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; --qr: clamp(84px, min(12vh, 24vw), 180px); }
    .tvx-top { flex: 0 0 auto; display: flex; align-items: center; gap: 1.2vw; min-height: calc(var(--qr) * 0.6); padding-bottom: 0.8vh; border-bottom: 2px solid #2a2a3a; }
    .tvx-qr { flex: 0 0 auto; display: flex; align-items: center; gap: 0.8vw; }
    .tvx-qr:empty { display: none; }
    .tvx-qr img { display: block; width: var(--qr); height: var(--qr); background: #fff; padding: calc(var(--qr) * 0.04); border-radius: 6px; object-fit: contain; image-rendering: pixelated; box-sizing: border-box; }
    .tvx-qr:not(:empty) { cursor: zoom-in; }
    .tvx-qrbig { position: absolute; inset: 0; z-index: 50; background: #000; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 2.5vh; cursor: zoom-out; }
    .tvx-qrbig.show { display: flex; }
    .tvx-qrbig img { display: block; width: min(78vh, 92vw); height: min(78vh, 92vw); background: #fff; padding: min(3.5vh, 4vw); border-radius: 1.2vh; box-sizing: border-box; object-fit: contain; image-rendering: pixelated; }
    .tvx-qrbig .tvx-join { font-size: min(3.4vh, 4vw); text-align: center; }
    .tvx-qrbig .tvx-join b { font-size: 2em; letter-spacing: 0.2em; }
    .tvx-qrbig .hint { font-size: min(1.8vh, 3vw); color: #6b7280; }
    .tvx-join { font-size: calc(var(--qr) * 0.15); color: #aab1c2; line-height: 1.25; white-space: nowrap; }
    .tvx-join b { display: block; color: #fff; font-size: 1.45em; letter-spacing: 0.08em; }
    .tvx-info { flex: 1; min-width: 0; }
    .tvx-title { margin: 0; font-size: calc(var(--qr) * 0.34); font-weight: 800; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #fff; }
    .tvx-status { font-size: calc(var(--qr) * 0.2); color: #aab1c2; margin-top: 0.2em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tvx-status strong { color: #9aa6ff; }
    .tvx-ctl { position: absolute; top: 1vh; right: 1vw; display: flex; gap: 0.6vh; z-index: 6; transition: opacity .2s; }
    .tvx-ctl button { margin: 0; min-height: 36px; min-width: 36px; padding: 0.6vh 1.2vh; font: inherit; font-size: clamp(13px, 1.8vh, 24px); font-weight: 700; background: #1f232e; color: #fff; border: 1px solid #3a4050; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.5em; }
    .tvx-ctl button:hover { background: #2c3242; }
    .tvx-ctl button.off { color: #7d8496; text-decoration: line-through; background: #14171f; }
    .tvx-ctl button .ic { width: 1.2em; height: 1.2em; }
    body.tv-idle .tvx-ctl { opacity: 0; pointer-events: none; }
    body.tv-idle .tvx { cursor: none; }
    .tvx-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, var(--l, 1fr)) auto minmax(0, var(--r, 1fr)); }
    .tvx-body.only-left, .tvx-body.only-right { grid-template-columns: minmax(0, 1fr); }
    .tvx-body.only-left .tvx-split, .tvx-body.only-left .tvx-pane.right,
    .tvx-body.only-right .tvx-split, .tvx-body.only-right .tvx-pane.left { display: none; }
    .tvx-split { width: clamp(12px, 1.6vh, 26px); cursor: col-resize; touch-action: none; display: flex; align-items: center; justify-content: center; }
    .tvx-split i { display: block; width: 3px; height: 100%; border-radius: 3px; background: #22283a; transition: background .2s, width .2s; }
    .tvx-split:hover i, .tvx-split.drag i { background: #7d8bff; width: 5px; }
    body:not(.tv-idle) .tvx-split i { background: #2f3854; }
    .tvx-pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 0.6vh; }
    .tvx-ph { flex: 0 0 auto; display: flex; justify-content: space-between; gap: 1em; font-size: clamp(12px, 1.9vh, 28px); font-weight: 800; color: #9aa6ff; text-transform: uppercase; letter-spacing: 0.08em; white-space: nowrap; overflow: hidden; }
    .tvx-ph span:last-child { color: #aab1c2; }
    .tvx-pc { flex: 1; min-height: 0; overflow: hidden; line-height: 1.25; }
    .tvx-flash { position: absolute; left: 50%; bottom: 3vh; transform: translate(-50%, 20px); background: #4a5df9; color: #fff; font-size: 3vh; font-weight: 800; padding: 1.4vh 2.4vw; border-radius: 1.6vh; box-shadow: 0 1vh 4vh rgba(0,0,0,0.6); opacity: 0; transition: opacity 0.3s, transform 0.3s; z-index: 7; max-width: 90vw; text-align: center; pointer-events: none; }
    .tvx-flash.show { opacity: 1; transform: translate(-50%, 0); }
    /* Sisältö: kaikki mitat em-yksiköissä, jotta fitPane voi skaalata koko sarakkeen yhdellä fonttikoolla */
    .tvx-grid { display: grid; gap: 0.45em; grid-template-columns: repeat(var(--c, 1), minmax(0, 1fr)); align-content: start; align-items: start; }
    .tvk { background: #171a22; border-radius: 0.45em; padding: 0.3em 0.5em 0.35em; border-left: 0.28em solid #7d8bff; min-width: 0; }
    .tvk.done { border-left-color: #3aa564; }
    .tvk.rest { border-left-color: #fbd38d; }
    .tvk-h { font-size: 0.72em; font-weight: 800; color: #aab1c2; text-transform: uppercase; letter-spacing: 0.06em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tvk-t { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5em; font-weight: 700; }
    .tvk-t .fx { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tvk-t b { flex: 0 0 auto; font-variant-numeric: tabular-nums; }
    .tvk-t.w { color: #7ee2a0; }
    .tvk-r { margin-top: 0.25em; padding: 0.15em 0.35em; border-radius: 0.35em; background: #1f232e; }
    .tvk-r.done { background: #16351f; }
    .tvk-r.pending { background: #2a2410; box-shadow: inset 0 0 0 0.1em #ffd27a; }
    .tvk-r .tvk-t { font-weight: 600; }
    .tvk-r .tvk-t.w { font-weight: 800; }
    .tvk-rl { font-size: 0.66em; color: #aab1c2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tvk-n { display: flex; align-items: center; gap: 0.45em; font-size: 0.72em; font-weight: 700; color: #e6e9f5; margin-top: 0.25em; }
    .tvk-n .fx { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tvk-n .nb-c { flex: 0 0 auto; min-width: 1.9em; padding: 0.05em 0.25em; border-radius: 0.3em; background: #7d8bff; color: #0d0f15; font-weight: 800; text-align: center; font-variant-numeric: tabular-nums; }
    .tvk-n .nb-c.sit { background: transparent; color: #ffc864; box-shadow: inset 0 0 0 0.1em #ffc864; }
    .tvk-n .nb-o { color: #8e96ab; font-weight: 600; }
    .tvk-n .nb-vs { font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.05em; }
    .tvk-n .nb-fx { width: 0.9em; height: 0.9em; vertical-align: -0.1em; color: #9aa6ff; }
    .tvk-n.sit .nb-o { color: #ffc864; }
    .tvk-sit .tvk-n { color: #ffe2a8; }
    .tvk-sit { grid-column: 1 / -1; background: #33270e; color: #ffc864; border-radius: 0.45em; padding: 0.3em 0.6em; font-weight: 700; }
    .tvs-col { background: #171a22; border-radius: 0.4em; padding: 0.15em 0.4em; min-width: 0; }
    .tvx-t { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 1em; }
    .tvx-t th { text-align: left; color: #aab1c2; padding: 0.15em 0.3em; font-variant-numeric: normal; border-bottom: 1px solid #2a2f3c; font-size: 0.66em; font-weight: 700; text-transform: uppercase; white-space: nowrap; overflow: hidden; }
    .tvx-t td { text-align: left; font-size: 1em; padding: 0.1em 0.3em; border-bottom: 1px solid #232836; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tvx-t .n { text-align: right; font-variant-numeric: tabular-nums; }
    .tvx-t .m { text-align: center; }
    .tvx-crown { font-weight: 800; color: #ffd27a; margin-bottom: 0.3em; grid-column: 1 / -1; }`;
  document.head.appendChild(st);
}

// Etsii suurimman fonttikoon (px), jolla sisältö mahtuu elementtiin: korkeus ei ylity eikä yksikään .fx-solu
// (nimet) katkea. layouts = sarakemäärävaihtoehdot; build(cols) palauttaa HTML:n. Paras = suurin fontti, tasan
// pienempi sarakemäärä. Palauttaa { cols, font }.
function tvFitPane(pc, build, layouts, o = {}) {
  const H = pc.clientHeight, W = pc.clientWidth;
  if (H < 20 || W < 20) { pc.innerHTML = build(layouts[0]); return { cols: layouts[0], font: 0 }; }
  const minF = o.min || 9;
  const maxF = Math.max(minF, Math.min(o.max || Infinity, H / 2.2, window.innerHeight * 0.1));
  const fits = () => {
    if (pc.scrollHeight > H + 1 || pc.scrollWidth > W + 1) return false;
    const fx = pc.querySelectorAll('.fx');
    for (let i = 0; i < fx.length; i++) if (fx[i].scrollWidth > fx[i].clientWidth + 1) return false;
    return true;
  };
  let best = null;
  for (const cols of layouts) {
    pc.innerHTML = build(cols);
    let lo = minF, hi = maxF;
    pc.style.fontSize = lo + 'px';
    if (!fits()) { if (!best) best = { cols, font: minF }; continue; }
    for (let k = 0; k < 9 && hi - lo > 0.5; k++) {
      const mid = (lo + hi) / 2;
      pc.style.fontSize = mid + 'px';
      if (fits()) lo = mid; else hi = mid;
    }
    if (!best || lo > best.font * 1.04) best = { cols, font: lo };
  }
  pc.innerHTML = build(best.cols);
  pc.style.fontSize = Math.floor(best.font * 10) / 10 + 'px';
  return best;
}

// host = tyhjä elementti. opts: { leftName, rightName, onClose }. Palauttaa ohjausolion.
function createTVShell(host, opts = {}) {
  tvInjectStyle();
  const cfg = tvLoadLayout();
  const ic = (p) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const leftName = opts.leftName || 'Kentät', rightName = opts.rightName || 'Sijoitus';
  host.innerHTML = `<div class="tvx">
    <div class="tvx-top"><div class="tvx-qr"></div><div class="tvx-info"><h1 class="tvx-title"></h1><div class="tvx-status"></div></div></div>
    <div class="tvx-ctl">
      <button type="button" data-a="left" title="Näytä tai piilota ${leftName.toLowerCase()}">${ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M3 4h9v16H3z" fill="currentColor" opacity=".35"/>')}${esc(leftName)}</button>
      <button type="button" data-a="right" title="Näytä tai piilota ${rightName.toLowerCase()}">${ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M12 4h9v16h-9z" fill="currentColor" opacity=".35"/>')}${esc(rightName)}</button>
      <button type="button" data-a="fs" title="Koko näyttö (F)">${ic('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}Kokonäyttö</button>
      <button type="button" data-a="close" title="Sulje TV-näkymä" aria-label="Sulje TV-näkymä">${ic('<path d="M6 6l12 12M18 6L6 18"/>')}</button>
    </div>
    <div class="tvx-body">
      <section class="tvx-pane left"><div class="tvx-ph"><span class="pt"></span><span class="pi"></span></div><div class="tvx-pc"></div></section>
      <div class="tvx-split" role="separator" aria-orientation="vertical" title="Vedä: sarakkeiden leveys · tuplaklikkaus: palauta"><i></i></div>
      <section class="tvx-pane right"><div class="tvx-ph"><span class="pt"></span><span class="pi"></span></div><div class="tvx-pc"></div></section>
    </div>
    <div class="tvx-flash" role="status"></div>
    <div class="tvx-qrbig" role="dialog" aria-label="QR-koodi isona"></div>
  </div>`;
  const q = (s) => host.querySelector(s);
  const body = q('.tvx-body'), split = q('.tvx-split');
  const panes = {};
  ['left', 'right'].forEach(side => {
    const p = q('.tvx-pane.' + side);
    panes[side] = { el: p, pt: p.querySelector('.pt'), pi: p.querySelector('.pi'), pc: p.querySelector('.tvx-pc'), spec: null };
  });
  const save = () => { try { localStorage.setItem(TV_LAYOUT_KEY, JSON.stringify(cfg)); } catch (e) {} };
  function applyLayout() {
    body.classList.toggle('only-left', cfg.hideRight);
    body.classList.toggle('only-right', cfg.hideLeft);
    body.style.setProperty('--l', cfg.split + 'fr');
    body.style.setProperty('--r', (1 - cfg.split) + 'fr');
    q('[data-a="left"]').classList.toggle('off', cfg.hideLeft);
    q('[data-a="right"]').classList.toggle('off', cfg.hideRight);
  }
  function fitSide(side) {
    const p = panes[side];
    if (!p.spec || (side === 'left' ? cfg.hideLeft : cfg.hideRight)) return;
    tvFitPane(p.pc, p.spec.build, p.spec.layouts || [1], p.spec);
  }
  function fitAll() { fitSide('left'); fitSide('right'); }
  // Piilotus: toinen sarake jää aina näkyviin (piilotetun painike palauttaa sen)
  function toggle(side) {
    if (side === 'left') { if (!cfg.hideLeft && cfg.hideRight) cfg.hideRight = false; cfg.hideLeft = !cfg.hideLeft; }
    else { if (!cfg.hideRight && cfg.hideLeft) cfg.hideLeft = false; cfg.hideRight = !cfg.hideRight; }
    applyLayout(); save(); fitAll();
  }
  q('[data-a="left"]').onclick = () => toggle('left');
  q('[data-a="right"]').onclick = () => toggle('right');
  q('[data-a="fs"]').onclick = () => {
    if (document.fullscreenElement) { if (document.exitFullscreen) document.exitFullscreen().catch(() => {}); }
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  };
  q('[data-a="close"]').onclick = () => { if (opts.onClose) opts.onClose(); };
  // QR-koodin napautus avaa sen koko ruudun kokoisena mustalla pohjalla; napautus tai Esc sulkee.
  const qrBig = q('.tvx-qrbig');
  const fillQrBig = () => { qrBig.innerHTML = q('.tvx-qr').innerHTML + '<div class="hint">Napauta sulkeaksesi</div>'; };
  const closeQrBig = () => { qrBig.classList.remove('show'); qrBig.innerHTML = ''; };
  q('.tvx-qr').onclick = () => { if (!q('.tvx-qr').innerHTML) return; fillQrBig(); qrBig.classList.add('show'); };
  qrBig.onclick = closeQrBig;
  // Jaon vetäminen (hiiri ja kosketus)
  let drag = null, raf = 0;
  split.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    drag = { id: e.pointerId };
    split.classList.add('drag');
    try { split.setPointerCapture(e.pointerId); } catch (_) {}
  });
  split.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = body.getBoundingClientRect();
    cfg.split = Math.min(TV_SPLIT_MAX, Math.max(TV_SPLIT_MIN, (e.clientX - r.left) / Math.max(1, r.width)));
    applyLayout();
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; fitAll(); });
  });
  const end = () => { if (!drag) return; drag = null; split.classList.remove('drag'); save(); fitAll(); };
  split.addEventListener('pointerup', end);
  split.addEventListener('pointercancel', end);
  split.addEventListener('dblclick', () => { cfg.split = TV_SPLIT_DEFAULT; applyLayout(); save(); fitAll(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && qrBig.classList.contains('show')) closeQrBig(); });
  document.addEventListener('keydown', (e) => { if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) q('[data-a="fs"]').click(); });
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(fitAll, 120); });
  applyLayout();
  let flashT = null;
  return {
    header({ title, status, qr }) {
      q('.tvx-title').textContent = title || '';
      q('.tvx-status').innerHTML = status || '';
      if (qr !== undefined && q('.tvx-qr').innerHTML !== qr) {
        q('.tvx-qr').innerHTML = qr;
        if (qrBig.classList.contains('show')) { if (qr) fillQrBig(); else closeQrBig(); }
      }
    },
    // spec: { title, info, build(cols) => html, layouts: [1, 2, ...], max?: px }
    pane(side, spec) {
      const p = panes[side];
      p.pt.textContent = spec.title || '';
      p.pi.textContent = spec.info || '';
      p.spec = spec;
      fitSide(side);
    },
    fit: fitAll,
    flash(html, ms = 8000) {
      const el = q('.tvx-flash');
      el.innerHTML = html; el.classList.add('show');
      clearTimeout(flashT); flashT = setTimeout(() => el.classList.remove('show'), ms);
    },
    layout: () => Object.assign({}, cfg)
  };
}

// QR-koodi ja liittymiskoodi TV:n ylätunnisteeseen. Tyhjä merkkijono, jos QR ei ole käytettävissä.
function tvQrHtml(url, code) {
  if (typeof qrcode !== 'function' || !url) return '';
  try {
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    return qr.createImgTag(6, 0) + (code ? `<div class="tvx-join">Liity<b>${esc(code)}</b></div>` : '');
  } catch (e) { return ''; }
}

// Sijoitustaulukon palstat: rivit jaetaan tasaisesti cols palstaan, jokaisessa oma otsikkorivi.
function tvStandCols(rows, cols, head, rowHtml, before = '') {
  const per = Math.max(1, Math.ceil(rows.length / cols));
  let h = `<div class="tvx-grid" style="--c:${cols};gap:0.3em 0.8em">${before}`;
  for (let c = 0; c < cols; c++) {
    const part = rows.slice(c * per, (c + 1) * per);
    if (!part.length && c > 0) break;
    h += `<div class="tvs-col"><table class="tvx-t">${head}<tbody>${part.map((r, k) => rowHtml(r, c * per + k, k)).join('')}</tbody></table></div>`;
  }
  return h + '</div>';
}
