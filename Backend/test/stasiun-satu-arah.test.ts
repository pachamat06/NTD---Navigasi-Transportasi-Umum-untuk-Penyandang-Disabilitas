// Pasar Senen (Lin Cikarang) dan Jakarta International Stadium / JIS (Lin Tanjung Priok) hanya dilayani kereta yang
// menuju Kampung Bandan: kereta arah sebaliknya melewati keduanya tanpa berhenti. Perencana rute tidak boleh
// menawarkan naik atau turun di kedua stasiun itu pada arah yang tidak dilayani.

import { newContext } from "../src/context";
import { CommuteApiClient } from "../src/data/commute/CommuteApiClient";
import type { CommuteSource, UpFare, UpLine, UpStation, UpStopRef } from "../src/data/commute/types";
import { TjGtfs } from "../src/data/gtfs/TjGtfs";
import type { RoutePattern } from "../src/domain/content";
import { applyOneWayStops, checkRideStops, skippedInOrder, withoutSkipped } from "../src/domain/oneWayStops";
import { applyPatternsToSequences, defaultsFromSequences } from "../src/domain/routePatterns";
import { findRides, RoutePlannerService } from "../src/domain/RoutePlannerService";
import { createMemoryStore } from "../src/store/memory";

const kci = (code: string): UpStopRef => ({ operator: "KCI", code });
const gtfs = new TjGtfs();

// Urutan lin seperti /lines/KCI/C dan /lines/KCI/TP (kode yang dipakai NTD: kci:<kode>).
const LOOP = ["kci:jng", "kci:pok", "kci:kmt", "kci:gst", "kci:pse", "kci:kmo", "kci:rjw", "kci:kpb", "kci:ak", "kci:mtr", "kci:jng"];
const TRUNK = ["kci:ckr", "kci:bks", "kci:jng"];
const TP = ["kci:jakk", "kci:kpb", "kci:ac", "kci:jis", "kci:tpk"];
const pse = "kci:pse";
const jis = "kci:jis";

const cikarang = { lineId: "kci:c", sequences: [TRUNK, LOOP] };
const tanjungPriok = { lineId: "kci:tp", sequences: [TP] };
const ridesOf = (from: string, to: string, lines = applyOneWayStops([cikarang, tanjungPriok])) => findRides(from, to, lines, [], new Map())!;
const shape = (rides: { lineId: string; stops: string[] }[]) => rides.map((r) => r.stops.join(">"));

describe("stasiun satu arah: aturan dasar", () => {
  it("Pasar Senen dan JIS dilewati bila urutan dibaca menjauhi Kampung Bandan", () => {
    expect(skippedInOrder(LOOP)).toEqual(new Set()); // arah ke Kampung Bandan: Pasar Senen dilayani
    expect(skippedInOrder([...LOOP].reverse())).toEqual(new Set([pse]));
    expect(skippedInOrder(TP)).toEqual(new Set([jis])); // Jakarta Kota > Kampung Bandan > JIS: arah menjauh
    expect(skippedInOrder([...TP].reverse())).toEqual(new Set());
    expect(withoutSkipped([...LOOP].reverse())).not.toContain(pse);
    expect(withoutSkipped(["kci:x", "kci:y"])).toEqual(["kci:x", "kci:y"]);
  });

  it("urutan dua arah dipecah menjadi maju dan mundur; lini lain tidak berubah", () => {
    const other = { lineId: "kci:b", sequences: [["kci:bgr", "kci:jakk"]] };
    const out = applyOneWayStops([cikarang, other]);
    expect(out[1]).toBe(other);
    expect(out[0].directed).toBe(true);
    // Arah mundur melewati Pasar Senen; arah maju memuatnya.
    expect(out[0].sequences.filter((s) => s.includes(pse))).toHaveLength(1);
    expect(out[0].sequences.some((s) => s.includes("kci:kmo") && !s.includes(pse))).toBe(true);
  });

  it("pemberhentian ruas naik: dibuang bila hanya dilewati, ditolak bila naik atau turun di arah yang tidak dilayani", () => {
    const seqs = [LOOP];
    // Kemayoran > Pasar Senen > Gang Sentiong (arah menjauhi Kampung Bandan): Pasar Senen hanya dilewati.
    expect(checkRideStops(["kci:kmo", pse, "kci:gst"], seqs)).toEqual({ stops: ["kci:kmo", "kci:gst"], violated: null });
    // Gang Sentiong > Pasar Senen > Kemayoran: Pasar Senen dilayani.
    expect(checkRideStops(["kci:gst", pse, "kci:kmo"], seqs)).toEqual({ stops: ["kci:gst", pse, "kci:kmo"], violated: null });
    // Naik di Pasar Senen menuju Gang Sentiong, atau turun di Pasar Senen dari Kemayoran: arah tidak dilayani.
    expect(checkRideStops([pse, "kci:gst", "kci:kmt"], seqs).violated).toBe(pse);
    expect(checkRideStops(["kci:kmo", "kci:rjw", pse], seqs).violated).toBe(pse);
    // Maju lalu mundur dalam satu ruas (Pasar Senen > Kemayoran > Gang Sentiong dari /fares) = tidak mungkin satu kereta.
    expect(checkRideStops([pse, "kci:kmo", "kci:gst"], seqs).violated).toBe(pse);
    // JIS: turun dari Tanjung Priok dilayani, naik ke Tanjung Priok tidak.
    expect(checkRideStops(["kci:tpk", jis, "kci:ac"], [TP]).violated).toBeNull();
    expect(checkRideStops([jis, "kci:tpk"], [TP]).violated).toBe(jis);
    expect(checkRideStops(["kci:ac", jis], [TP]).violated).toBe(jis);
    // Rute tanpa stasiun satu arah tidak disentuh.
    expect(checkRideStops(["kci:kmo", "kci:rjw"], seqs)).toEqual({ stops: ["kci:kmo", "kci:rjw"], violated: null });
  });

  it("rute bawaan hasil sinkron: arah sebaliknya tidak memuat Pasar Senen dan JIS", () => {
    const c = defaultsFromSequences({ lineId: "kci:c", sequences: [LOOP.slice(0, -1)] });
    expect(c.patterns[0].stops.map((s) => s.stationId)).toContain(pse);
    expect(c.patterns[1].stops.map((s) => s.stationId)).not.toContain(pse);
    const t = defaultsFromSequences(tanjungPriok);
    expect(t.patterns[0].stops.map((s) => s.stationId)).not.toContain(jis);
    expect(t.patterns[1].stops.map((s) => s.stationId)).toContain(jis);
  });
});

describe("stasiun satu arah: pencarian rute", () => {
  it("naik dari Pasar Senen hanya ke arah Kampung Bandan", () => {
    expect(shape(ridesOf(pse, "kci:kpb"))).toEqual(["kci:pse>kci:kmo>kci:rjw>kci:kpb"]);
    expect(shape(ridesOf(pse, "kci:kmo"))).toEqual(["kci:pse>kci:kmo"]);
  });

  it("Pasar Senen > Gang Sentiong: naik satu stasiun, lalu pindah ke kereta arah sebaliknya di Kemayoran", () => {
    expect(shape(ridesOf(pse, "kci:gst"))).toEqual(["kci:pse>kci:kmo", "kci:kmo>kci:gst"]);
  });

  it("turun di Pasar Senen hanya dari arah Gang Sentiong (arah Kampung Bandan)", () => {
    expect(shape(ridesOf("kci:gst", pse))).toEqual(["kci:gst>kci:pse"]);
    expect(shape(ridesOf("kci:jng", pse))).toEqual(["kci:jng>kci:pok>kci:kmt>kci:gst>kci:pse"]);
    expect(shape(ridesOf("kci:kmo", pse))).toEqual(["kci:kmo>kci:gst", "kci:gst>kci:pse"]);
  });

  it("dari Cikarang sampai Pasar Senen tanpa pindah (lintas batang dan lingkar searah)", () => {
    expect(shape(ridesOf("kci:ckr", pse))).toEqual(["kci:ckr>kci:bks>kci:jng>kci:pok>kci:kmt>kci:gst>kci:pse"]);
  });

  it("JIS: hanya dari Tanjung Priok ke arah Kampung Bandan", () => {
    expect(shape(ridesOf("kci:tpk", jis))).toEqual(["kci:tpk>kci:jis"]);
    expect(shape(ridesOf(jis, "kci:kpb"))).toEqual(["kci:jis>kci:ac>kci:kpb"]);
    // JIS > Tanjung Priok: naik satu stasiun ke Ancol, pindah ke kereta arah Tanjung Priok.
    expect(shape(ridesOf(jis, "kci:tpk"))).toEqual(["kci:jis>kci:ac", "kci:ac>kci:tpk"]);
    // Kampung Bandan > JIS: kereta arah Tanjung Priok tidak berhenti di JIS; naik sampai Tanjung Priok lalu kembali.
    expect(shape(ridesOf("kci:kpb", jis))).toEqual(["kci:kpb>kci:ac>kci:tpk", "kci:tpk>kci:jis"]);
    expect(shape(ridesOf("kci:ac", jis))).toEqual(["kci:ac>kci:tpk", "kci:tpk>kci:jis"]);
  });

  it("pengaturan rute admin dua arah (sudah tersimpan sebelum aturan ini) tetap disaring", () => {
    const pattern = (lineId: string, direction: 0 | 1, ids: string[]): RoutePattern => ({
      id: `${lineId}-${direction}`,
      lineId,
      direction,
      stops: ids.map((stationId) => ({ stationId, minutes: null })),
      source: "commute",
    });
    const trunk = [...TRUNK.slice(0, -1), ...LOOP.slice(0, -1)];
    const admin = applyPatternsToSequences([cikarang, tanjungPriok], [
      pattern("kci:c", 0, trunk),
      pattern("kci:c", 1, [...trunk].reverse()), // arah 1 lama masih memuat Pasar Senen
      pattern("kci:tp", 0, TP),
      pattern("kci:tp", 1, [...TP].reverse()),
    ]);
    const lines = applyOneWayStops(admin);
    expect(shape(findRides(pse, "kci:gst", lines, [], new Map())!)).toEqual(["kci:pse>kci:kmo", "kci:kmo>kci:gst"]);
    expect(shape(findRides("kci:kpb", jis, lines, [], new Map())!)).toEqual(["kci:kpb>kci:ac>kci:tpk", "kci:tpk>kci:jis"]);
    expect(shape(findRides("kci:ckr", pse, lines, [], new Map())!)).toEqual(["kci:ckr>kci:bks>kci:jng>kci:pok>kci:kmt>kci:gst>kci:pse"]);
  });
});

// Rute dataset (/fares) tidak tahu stasiun satu arah: Pasar Senen > Gang Sentiong dilaporkan satu kereta lewat Kemayoran.
describe("stasiun satu arah: rute dari dataset", () => {
  const coords: Record<string, [number, number]> = {
    GST: [-6.1856, 106.8567],
    PSE: [-6.1752, 106.8453],
    KMO: [-6.1636, 106.8452],
    RJW: [-6.1536, 106.8371],
    KPB: [-6.1385, 106.8348],
    POK: [-6.203, 106.869],
    KMT: [-6.1917, 106.8613],
    JNG: [-6.215, 106.87],
  };
  const faresStops: Record<string, string[]> = {
    "PSE>GST": ["PSE", "KMO", "GST"],
    "KMO>GST": ["KMO", "PSE", "GST"],
    "GST>KMO": ["GST", "PSE", "KMO"],
    "PSE>KPB": ["PSE", "KMO", "RJW", "KPB"],
  };

  class Source implements CommuteSource {
    readonly name = "satu-arah";
    private codes = ["JNG", "POK", "KMT", "GST", "PSE", "KMO", "RJW", "KPB"];
    async getStations(): Promise<UpStation[]> {
      return this.codes.map((code) => ({ operator: "KCI", code, name: code, lines: ["C"], amenities: [], lat: coords[code][0], lng: coords[code][1] }));
    }
    async getStation() {
      return null;
    }
    async getOperators() {
      return [{ code: "KCI", name: "Commuter Line", mode: "RAIL" as const }];
    }
    async getLines(): Promise<UpLine[]> {
      return [{ operator: "KCI", code: "C", name: "Lin Cikarang", mode: "RAIL", stations: this.codes.map(kci), segments: [{ stations: this.codes.map(kci) }] }];
    }
    async getLine() {
      return null;
    }
    async getHubs() {
      return [];
    }
    async getFare(from: UpStopRef, to: UpStopRef): Promise<UpFare> {
      const stops = (faresStops[`${from.code}>${to.code}`] ?? [from.code, to.code]).map(kci);
      return { from, to, totalFare: 3000, totalDistanceM: 4000, legs: [{ type: "RIDE", operator: "KCI", line: "C", stops, distanceM: 4000, fare: 3000 }] };
    }
  }

  const planner = () => new RoutePlannerService(new CommuteApiClient(new Source(), createMemoryStore().cache, gtfs), gtfs);
  const stopsOf = (r: { legs: { type: string; stops: string[]; turnaround?: boolean }[] }) => r.legs.map((l) => `${l.type}:${l.stops.join(">")}${l.turnaround ? "!" : ""}`);

  it("rute dataset yang berbalik arah di tengah ruas diganti rute searah dengan pindah di Kemayoran", async () => {
    const route = await planner().getRoute("kci:pse", "kci:gst", newContext());
    expect(stopsOf(route!)).toEqual(["RIDE:kci:pse>kci:kmo", "TRANSFER:kci:kmo>kci:kmo!", "RIDE:kci:kmo>kci:gst"]);
  });

  it("Pemberhentian yang hanya dilewati dibuang dari ruas naik; arah yang dilayani tetap utuh", async () => {
    const p = planner();
    expect(stopsOf((await p.getRoute("kci:kmo", "kci:gst", newContext()))!)).toEqual(["RIDE:kci:kmo>kci:gst"]);
    expect(stopsOf((await p.getRoute("kci:gst", "kci:kmo", newContext()))!)).toEqual(["RIDE:kci:gst>kci:pse>kci:kmo"]);
    expect(stopsOf((await p.getRoute("kci:pse", "kci:kpb", newContext()))!)).toEqual(["RIDE:kci:pse>kci:kmo>kci:rjw>kci:kpb"]);
  });
});
