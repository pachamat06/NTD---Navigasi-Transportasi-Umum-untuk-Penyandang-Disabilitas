// Stasiun KRL yang hanya dilayani satu arah. Di Pasar Senen (Lin Cikarang) dan Jakarta International Stadium / JIS
// (Lin Tanjung Priok) hanya kereta yang menuju Kampung Bandan yang berhenti; kereta arah sebaliknya melewati stasiun
// itu tanpa berhenti (jadwal keberangkatan Commute Data API di kedua stasiun hanya berisi satu arah). Urutan stasiun
// lini dari dataset dua arah, jadi tanpa aturan ini perencana rute menawarkan naik atau turun di kedua stasiun itu
// pada arah yang tidak dilayani (mis. Pasar Senen → Gang Sentiong atau Kampung Bandan → JIS).

export interface OneWayStop {
  /** Stasiun yang hanya dilayani satu arah. */
  stationId: string;
  /** Arah yang dilayani: kereta yang menuju stasiun ini berhenti di `stationId`, arah sebaliknya tidak. */
  towards: string;
}

export const ONE_WAY_STOPS: readonly OneWayStop[] = [
  { stationId: "kci:pse", towards: "kci:kpb" }, // Pasar Senen: hanya arah Kampung Bandan
  { stationId: "kci:jis", towards: "kci:kpb" }, // Jakarta International Stadium: hanya arah Kampung Bandan
];

/** +1 bila `b` setelah `a` pada urutan pertama yang memuat keduanya, -1 bila sebelumnya, 0 bila tidak ada urutan itu. */
function order(seqs: readonly (readonly string[])[], a: string, b: string): number {
  for (const seq of seqs) {
    const i = seq.indexOf(a);
    const j = seq.indexOf(b);
    if (i >= 0 && j >= 0 && i !== j) return Math.sign(j - i);
  }
  return 0;
}

/** Stasiun satu arah yang dilewati tanpa berhenti bila `seq` dibaca dari awal ke akhir. */
export function skippedInOrder(seq: readonly string[], rules: readonly OneWayStop[] = ONE_WAY_STOPS): Set<string> {
  const out = new Set<string>();
  for (const r of rules) {
    const i = seq.indexOf(r.stationId);
    const t = seq.indexOf(r.towards);
    if (i >= 0 && t >= 0 && t < i) out.add(r.stationId);
  }
  return out;
}

/** `seq` dibaca dari awal ke akhir tanpa stasiun satu arah yang tidak berhenti di arah itu. */
export function withoutSkipped(seq: readonly string[], rules: readonly OneWayStop[] = ONE_WAY_STOPS): string[] {
  const skip = skippedInOrder(seq, rules);
  return skip.size ? seq.filter((id) => !skip.has(id)) : [...seq];
}

/** "f" bila stasiun satu arah pada `seq` lebih dulu daripada stasiun yang dilayani, "r" bila sesudahnya, "" bila tidak memuat keduanya. */
function directionOf(seq: readonly string[], rules: readonly OneWayStop[]): string {
  for (const r of rules) {
    const i = seq.indexOf(r.stationId);
    const t = seq.indexOf(r.towards);
    if (i >= 0 && t >= 0) return i < t ? "f" : "r";
  }
  return "";
}

/** Urutan stasiun satu lini (lihat LineSequences di routePatterns.ts); diulang di sini agar modul ini berdiri sendiri. */
export interface SequencesOfLine {
  lineId: string;
  sequences: string[][];
  directed?: boolean;
  dirs?: string[];
}

/**
 * Ubah urutan lini menjadi urutan searah yang hanya memuat stasiun satu arah pada arah yang dilayani. Lini yang
 * tidak memuat stasiun satu arah (beserta stasiun `towards`-nya) tidak berubah. Lini dua arah dipecah menjadi urutan
 * maju dan mundur; lini yang sudah searah (pengaturan dua arah dari admin) hanya disaring.
 */
export function applyOneWayStops<T extends SequencesOfLine>(lines: T[], rules: readonly OneWayStop[] = ONE_WAY_STOPS): T[] {
  return lines.map((l) => {
    const touched = l.sequences.some((s) => rules.some((r) => s.includes(r.stationId) && s.includes(r.towards)));
    if (!touched) return l;
    // Arah tiap urutan: urutan dua arah dipecah menjadi maju ("f") dan mundur ("r"). Urutan searah dari admin dibedakan
    // menurut letak stasiun satu arah terhadap stasiun yang dilayani; urutan tanpa stasiun itu tidak dibedakan ("").
    const items: { seq: string[]; dir: string }[] = l.directed
      ? l.sequences.map((seq) => ({ seq, dir: l.dirs?.[l.sequences.indexOf(seq)] ?? directionOf(seq, rules) }))
      : l.sequences.flatMap((seq) => [
          { seq, dir: "f" },
          { seq: [...seq].reverse(), dir: "r" },
        ]);
    const kept = items.map((x) => ({ ...x, seq: withoutSkipped(x.seq, rules) })).filter((x) => x.seq.length >= 2);
    const sequences = kept.map((x) => x.seq);
    const dirs = kept.map((x) => x.dir);
    return { ...l, sequences, directed: true, dirs };
  });
}

/**
 * Periksa urutan pemberhentian satu ruas naik terhadap stasiun satu arah. Stasiun yang hanya dilewati (di tengah
 * ruas, pada arah yang tidak dilayani) dibuang dari daftar pemberhentian. `violated` = ruas naik atau turun di stasiun
 * satu arah pada arah yang tidak dilayani. `seqs` = urutan stasiun lini (dua arah, sebelum disaring).
 */
export function checkRideStops(
  stops: readonly string[],
  seqs: readonly (readonly string[])[],
  rules: readonly OneWayStop[] = ONE_WAY_STOPS,
): { stops: string[]; violated: string | null } {
  let violated: string | null = null;
  // Rute dataset memakai urutan lini dua arah, jadi bisa maju lalu mundur di tengah ruas (mis. Pasar Senen > Kemayoran >
  // Gang Sentiong): satu kereta tidak berbalik arah di tengah jalan.
  const signs = stops.slice(1).map((id, i) => order(seqs, stops[i], id));
  if (stops.some((id) => rules.some((r) => r.stationId === id)) && signs.includes(1) && signs.includes(-1)) violated = stops.find((id) => rules.some((r) => r.stationId === id)) ?? null;
  const kept = stops.filter((id, i) => {
    const r = rules.find((x) => x.stationId === id);
    if (!r) return true;
    const served = order(seqs, id, r.towards);
    if (!served) return true;
    // Arah perjalanan di stasiun ini: menuju pemberhentian berikutnya, atau dari pemberhentian sebelumnya di ujung akhir.
    const travel = i < stops.length - 1 ? order(seqs, id, stops[i + 1]) : order(seqs, stops[i - 1], id);
    if (!travel || travel === served) return true;
    if (i === 0 || i === stops.length - 1) violated ??= id;
    return false;
  });
  return { stops: kept, violated };
}
