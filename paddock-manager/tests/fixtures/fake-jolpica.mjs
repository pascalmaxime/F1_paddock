// Faux serveur Jolpica (même format JSON qu'Ergast) pour tester le script de données
// et le jeu sans accès à l'API réelle. Données synthétiques, jamais livrées dans le jeu.
import http from 'node:http';

const POINTS = (y) => (y >= 2010 ? [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] : y >= 2003 ? [10, 8, 6, 5, 4, 3, 2, 1] : [10, 6, 4, 3, 2, 1]);
const CIRCUITS = [
  ['albert_park', 'Albert Park Grand Prix Circuit', 'Melbourne', 'Australia', -37.8497, 144.968],
  ['bahrain', 'Bahrain International Circuit', 'Sakhir', 'Bahrain', 26.0325, 50.5106],
  ['shanghai', 'Shanghai International Circuit', 'Shanghai', 'China', 31.3389, 121.22],
  ['monaco', 'Circuit de Monaco', 'Monte-Carlo', 'Monaco', 43.7347, 7.42056],
  ['catalunya', 'Circuit de Barcelona-Catalunya', 'Montmeló', 'Spain', 41.57, 2.26111],
  ['silverstone', 'Silverstone Circuit', 'Silverstone', 'UK', 52.0786, -1.01694],
  ['spa', 'Circuit de Spa-Francorchamps', 'Spa', 'Belgium', 50.4372, 5.97139],
  ['monza', 'Autodromo Nazionale di Monza', 'Monza', 'Italy', 45.6156, 9.28111],
  ['marina_bay', 'Marina Bay Street Circuit', 'Marina Bay', 'Singapore', 1.2914, 103.864],
  ['suzuka', 'Suzuka Circuit', 'Suzuka', 'Japan', 34.8431, 136.541],
  ['interlagos', 'Autódromo José Carlos Pace', 'São Paulo', 'Brazil', -23.7036, -46.6997],
  ['yas_marina', 'Yas Marina Circuit', 'Abu Dhabi', 'UAE', 24.4672, 54.6031]
];
const OLD = [
  ['magny_cours', 'Circuit de Nevers Magny-Cours', 'Magny Cours', 'France', 46.8642, 3.16361],
  ['ricard', 'Circuit Paul Ricard', 'Le Castellet', 'France', 43.2506, 5.79167],
  ['sepang', 'Sepang International Circuit', 'Kuala Lumpur', 'Malaysia', 2.76083, 101.738],
  ['istanbul', 'Istanbul Park', 'Istanbul', 'Turkey', 40.9517, 29.405],
  ['pescara', 'Pescara Circuit', 'Pescara', 'Italy', 42.475, 14.1508],
  ['reims', 'Reims-Gueux', 'Reims', 'France', 49.2542, 3.93083]
];
const TEAMS = {
  2013: [['red_bull', 'Red Bull'], ['ferrari', 'Ferrari'], ['mercedes', 'Mercedes'], ['lotus_f1', 'Lotus F1'], ['mclaren', 'McLaren'], ['force_india', 'Force India'], ['sauber', 'Sauber'], ['toro_rosso', 'Toro Rosso'], ['williams', 'Williams'], ['marussia', 'Marussia'], ['caterham', 'Caterham']],
  2021: [['mercedes', 'Mercedes'], ['red_bull', 'Red Bull'], ['ferrari', 'Ferrari'], ['mclaren', 'McLaren'], ['alpine', 'Alpine F1 Team'], ['alphatauri', 'AlphaTauri'], ['aston_martin', 'Aston Martin'], ['williams', 'Williams'], ['alfa', 'Alfa Romeo'], ['haas', 'Haas F1 Team']],
  2026: [['mercedes', 'Mercedes'], ['mclaren', 'McLaren'], ['red_bull', 'Red Bull'], ['ferrari', 'Ferrari'], ['williams', 'Williams'], ['rb', 'RB F1 Team'], ['aston_martin', 'Aston Martin'], ['haas', 'Haas F1 Team'], ['audi', 'Audi'], ['alpine', 'Alpine F1 Team'], ['cadillac', 'Cadillac F1 Team']]
};
const FIRST = ['Lewis', 'Max', 'Charles', 'Lando', 'Carlos', 'George', 'Oscar', 'Fernando', 'Pierre', 'Esteban', 'Alex', 'Yuki', 'Nico', 'Kevin', 'Valtteri', 'Sergio', 'Lance', 'Daniel', 'Oliver', 'Kimi', 'Gabriel', 'Isack'];
const LAST = ['Hamilton', 'Verstappen', 'Leclerc', 'Norris', 'Sainz', 'Russell', 'Piastri', 'Alonso', 'Gasly', 'Ocon', 'Albon', 'Tsunoda', 'Hulkenberg', 'Magnussen', 'Bottas', 'Perez', 'Stroll', 'Ricciardo', 'Bearman', 'Antonelli', 'Bortoleto', 'Hadjar'];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildYear(year, doneRounds) {
  const teamsDef = TEAMS[year] ?? TEAMS[2021];
  const r = rng(year);
  const teams = teamsDef.map(([id, name], i) => ({ constructorId: id, name, nationality: 'British', strength: 100 - i * 4 + r() * 3 }));
  const drivers = [];
  teams.forEach((t, i) => {
    for (let k = 0; k < 2; k++) {
      const idx = (i * 2 + k) % FIRST.length;
      const last = LAST[idx];
      drivers.push({ driverId: last.toLowerCase(), code: last.slice(0, 3).toUpperCase(), givenName: FIRST[idx], familyName: last, nationality: 'British', dateOfBirth: `${1985 + idx}-03-0${(idx % 9) + 1}`, permanentNumber: String(idx + 2), team: t, skill: 80 + r() * 15 });
    }
  });
  const nRaces = CIRCUITS.length;
  const races = CIRCUITS.map((c, i) => ({
    season: String(year), round: String(i + 1), raceName: `${c[3]} Grand Prix`,
    Circuit: { circuitId: c[0], circuitName: c[1], Location: { lat: String(c[4]), long: String(c[5]), locality: c[2], country: c[3] } },
    date: `${year}-${String(3 + Math.floor(i * 0.75)).padStart(2, '0')}-${String(5 + (i % 3) * 7).padStart(2, '0')}`,
    ...(year >= 2021 && i % 4 === 1 ? { Sprint: { date: `${year}-04-01` } } : {})
  }));
  const pts = POINTS(year);
  const results = [];
  for (let i = 0; i < Math.min(doneRounds, nRaces); i++) {
    const order = drivers
      .map((d) => ({ d, score: d.team.strength * 0.7 + d.skill * 0.3 + r() * 12 }))
      .sort((a, b) => b.score - a.score);
    const grid = [...order].sort(() => r() - 0.5).slice(0, 4);
    results.push({
      ...races[i],
      Results: order.map((o, p) => {
        const dnf = r() < 0.08;
        return {
          number: o.d.permanentNumber, position: String(p + 1), positionText: dnf ? 'R' : String(p + 1),
          points: String(dnf ? 0 : pts[p] ?? 0),
          Driver: { driverId: o.d.driverId, permanentNumber: o.d.permanentNumber, code: o.d.code, givenName: o.d.givenName, familyName: o.d.familyName, dateOfBirth: o.d.dateOfBirth, nationality: o.d.nationality },
          Constructor: { constructorId: o.d.team.constructorId, name: o.d.team.name, nationality: o.d.team.nationality },
          grid: String(grid.includes(o) ? p + 3 : p + 1), laps: String(dnf ? 20 : 57), status: dnf ? 'Engine' : p < 15 ? 'Finished' : '+1 Lap'
        };
      })
    });
  }
  // classement constructeurs
  const tp = {};
  for (const race of results) for (const res of race.Results) tp[res.Constructor.constructorId] = (tp[res.Constructor.constructorId] ?? 0) + Number(res.points);
  const standings = teams
    .map((t) => ({ Constructor: { constructorId: t.constructorId, name: t.name, nationality: t.nationality }, points: String(tp[t.constructorId] ?? 0) }))
    .sort((a, b) => Number(b.points) - Number(a.points))
    .map((s, i) => ({ position: String(i + 1), ...s }));
  return { races, results, standings };
}

const YEARS = { 2013: 12, 2021: 12, 2026: 10 };

function page(list, limit, offset) {
  return list.slice(offset, offset + limit);
}

export function handle(url) {
  const u = new URL(url, 'http://x');
  const limit = Math.min(100, Number(u.searchParams.get('limit') ?? 30));
  const offset = Number(u.searchParams.get('offset') ?? 0);
  const p = u.pathname.replace(/^\/ergast\/f1/, '').replace(/^\//, '');
  let m;
  const wrap = (total, body) => ({ MRData: { xmlns: '', series: 'f1', url: '', limit: String(limit), offset: String(offset), total: String(total), ...body } });
  if ((m = p.match(/^(\d{4})\.json$/))) {
    const y = Number(m[1]);
    if (!YEARS[y]) return wrap(0, { RaceTable: { season: m[1], Races: [] } });
    const { races } = buildYear(y, YEARS[y]);
    return wrap(races.length, { RaceTable: { season: m[1], Races: page(races, limit, offset) } });
  }
  if ((m = p.match(/^(\d{4})\/results\.json$/))) {
    const y = Number(m[1]);
    if (!YEARS[y]) return wrap(0, { RaceTable: { Races: [] } });
    const { results } = buildYear(y, YEARS[y]);
    // pagination par ligne de résultat, comme Ergast/Jolpica
    const flat = results.flatMap((race) => race.Results.map((res) => ({ race, res })));
    const slice = page(flat, limit, offset);
    const grouped = [];
    for (const { race, res } of slice) {
      let g = grouped.find((x) => x.round === race.round);
      if (!g) grouped.push((g = { ...race, Results: [] }));
      g.Results.push(res);
    }
    return wrap(flat.length, { RaceTable: { season: m[1], Races: grouped } });
  }
  if ((m = p.match(/^(\d{4})\/constructorStandings\.json$/))) {
    const y = Number(m[1]);
    if (!YEARS[y]) return wrap(0, { StandingsTable: { StandingsLists: [] } });
    const { standings } = buildYear(y, YEARS[y]);
    return wrap(standings.length, { StandingsTable: { season: m[1], StandingsLists: [{ season: m[1], round: '1', ConstructorStandings: standings }] } });
  }
  if (p === 'circuits.json') {
    const all = [...CIRCUITS, ...OLD].map((c) => ({ circuitId: c[0], url: '', circuitName: c[1], Location: { lat: String(c[4]), long: String(c[5]), locality: c[2], country: c[3] } }));
    return wrap(all.length, { CircuitTable: { Circuits: page(all, limit, offset) } });
  }
  return null;
}

export function startServer(port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const body = handle(req.url);
      if (!body) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    server.listen(port, () => resolve(server));
  });
}

if (process.argv[1] && process.argv[1].endsWith('fake-jolpica.mjs')) {
  startServer(Number(process.argv[2] || 8788)).then((s) => console.log('fake jolpica on', s.address().port));
}
