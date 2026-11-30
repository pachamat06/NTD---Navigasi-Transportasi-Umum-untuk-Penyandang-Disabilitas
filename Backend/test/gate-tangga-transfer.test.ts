// Pindah antarstasiun hub lewat gate/pintu yang hanya bertangga (mis. hub Manggarai: Gerbang Timur KRL -> JPO LRT Jakarta):
// lift di dalam stasiun tidak boleh membuat pindahnya dianggap ramah kursi roda.

import { accessWarnings, pickOptions, stairOnlyTransferWarnings, summarize, withTransferAccess } from "../src/ai/NavigationAgent";
import type { HubGate, Route, Station, StationDetail } from "../src/domain/models";
import { gateMeans, gateNeedStatus, gateStairOnly } from "../src/domain/stationLinks";

const gate = (id: string, stationId: string, facilities: HubGate["facilities"], accessible = false): HubGate => ({ id, stationId, name: id, connectsTo: [], facilities, accessible });
const detail = (id: string): StationDetail => ({ id, name: id, amenities: { lift: "available", eskalator: "available", ramp: "unknown" }, amenityDetails: [], platforms: [] }) as unknown as StationDetail;
const details = new Map([["krl", detail("krl")], ["lrt", detail("lrt")]]);
const byId = new Map<string, Station>([["krl", { id: "krl", name: "Manggarai" } as Station], ["lrt", { id: "lrt", name: "Manggarai LRT" } as Station]]);

const route = (from?: HubGate, to?: HubGate): Route => ({
  legs: [
    { type: "RIDE", lineId: "a", stops: ["t", "krl"], distanceM: 1, minutes: 1, fare: 0 },
    { type: "TRANSFER", stops: ["krl", "lrt"], distanceM: 530, minutes: null, fare: 0, ...(from ? { fromGate: from } : {}), ...(to ? { toGate: to } : {}) },
    { type: "RIDE", lineId: "b", stops: ["lrt", "v"], distanceM: 1, minutes: 1, fare: 0 },
  ],
  totalDistanceM: 532, totalMinutes: null, timeComplete: false, totalFare: 0, transfers: 1,
});

describe("gate hub bertangga pada pindah antarstasiun", () => {
  const stairs = route(gate("Gerbang Timur", "krl", ["tangga"]), gate("JPO Terminal", "lrt", ["tangga"]));

  it("akses gate: hanya tangga = tidak memenuhi lift/ramp/eskalator; kosong = belum diketahui; aksesibel = datar", () => {
    expect(gateMeans(gate("g", "krl", ["tangga"]))).toEqual(["tangga"]);
    expect(gateStairOnly(gate("g", "krl", ["tangga"]))).toBe(true);
    expect(gateNeedStatus(gate("g", "krl", ["tangga"]), "lift").status).toBe("absent");
    expect(gateNeedStatus(gate("g", "krl", ["tangga"]), "ramp").status).toBe("absent");
    expect(gateNeedStatus(gate("g", "krl", []), "lift").status).toBe("unknown");
    expect(gateStairOnly(gate("g", "krl", []))).toBe(false);
    expect(gateNeedStatus(gate("g", "krl", [], true), "lift").status).toBe("available");
    expect(gateStairOnly(gate("g", "krl", ["tangga", "lift"]))).toBe(false);
    expect(gateNeedStatus(gate("g", "krl", ["tangga", "lift"]), "eskalator")).toEqual({ status: "available", substitute: "lift" });
  });

  it("kebutuhan lift: gate bertangga mengalahkan lift stasiun, diperingatkan, dan skor turun", () => {
    const out = withTransferAccess(stairs, ["lift"], details);
    const acc = out.legs[1].access ?? [];
    expect(acc.filter((a) => a.status === "absent").map((a) => a.stationId).sort()).toEqual(["krl", "lrt"]);
    expect(acc.find((a) => a.stationId === "krl")).toMatchObject({ need: "lift", status: "absent", gate: { name: "Gerbang Timur", means: ["tangga"] } });
    const warns = accessWarnings(out, byId);
    expect(warns.some((w) => w.startsWith("Gerbang Timur di Manggarai hanya dapat dilalui lewat tangga; lift tidak tercatat"))).toBe(true);

    const good = withTransferAccess(route(gate("Pintu Lift", "krl", ["lift"]), gate("Pintu Datar", "lrt", [], true)), ["lift"], details);
    expect((good.legs[1].access ?? []).every((a) => a.status === "available")).toBe(true);
    expect(accessWarnings(good, byId)).toEqual([]);
    const sBad = summarize(out, [], []);
    const sGood = summarize(good, [], []);
    expect(sBad.unmetCertain).toBe(2);
    expect(sGood.unmetCertain).toBe(0);
    expect(sBad.rankScore).toBeLessThan(sGood.rankScore);
  });

  it("gate tanpa fasilitas tercatat tidak dianggap bertangga (belum diketahui)", () => {
    const out = withTransferAccess(route(gate("A", "krl", []), gate("B", "lrt", [])), ["lift"], details);
    expect((out.legs[1].access ?? []).every((a) => a.status === "available")).toBe(true);
    expect(stairOnlyTransferWarnings(route(gate("A", "krl", []), gate("B", "lrt", [])), byId)).toEqual([]);
  });

  it("tanpa kebutuhan terpilih: tetap diperingatkan dan jadi kendala skor, tanpa dihitung ganda saat kebutuhan dipilih", () => {
    const warns = stairOnlyTransferWarnings(stairs, byId);
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain("Gerbang Timur (Manggarai) dan JPO Terminal (Manggarai LRT)");
    const none = summarize(stairs, [], []);
    const flat = summarize(route(gate("Pintu Lift", "krl", ["lift"]), gate("Pintu Datar", "lrt", [], true)), [], []);
    expect(flat.rankScore - none.rankScore).toBe(4);
    // Dengan kebutuhan lift: kegagalannya sudah dihitung sebagai fasilitas tidak ada (12 per gate), bukan kendala jalur lagi.
    const withNeed = summarize(withTransferAccess(stairs, ["lift"], details), [], []);
    expect(flat.rankScore - withNeed.rankScore).toBe(24);
  });

  it("stasiun KRL dan LRT sama-sama bernama Manggarai: operator ditambahkan di teks peringatan", () => {
    const same = new Map<string, Station>([
      ["krl", { id: "krl", name: "Manggarai", operator: "Commuter Line" } as Station],
      ["lrt", { id: "lrt", name: "Manggarai", operator: "LRT Jakarta" } as Station],
    ]);
    const warn = stairOnlyTransferWarnings(stairs, same)[0];
    expect(warn).toContain("Pindah dari Manggarai (Commuter Line) ke Manggarai (LRT Jakarta)");
    expect(warn).toContain("JPO Terminal (Manggarai (LRT Jakarta))");
    const acc = accessWarnings(withTransferAccess(stairs, ["lift"], details), same);
    expect(acc.some((w) => w.startsWith("Gerbang Timur di Manggarai (Commuter Line) hanya dapat dilalui lewat tangga"))).toBe(true);
  });

  it("label 'aksesibel' tidak diberikan bila rute terbaik pun pasti tidak memenuhi kebutuhan, tetapi tetap di urutan pertama", () => {
    const mk = (r: Route, needs: Parameters<typeof withTransferAccess>[1]) => {
      const x = withTransferAccess(r, needs, details);
      return { route: x, summary: summarize(x, [], []) };
    };
    const bad = mk(stairs, ["lift"]);
    const worse = mk(route(gate("Gerbang Timur", "krl", ["tangga"]), gate("JPO Terminal", "lrt", ["tangga"])), ["lift", "eskalator"]);
    const picked = pickOptions([bad, worse]);
    expect(picked[0].e).toBe(bad);
    expect(picked.flatMap((p) => p.kinds)).not.toContain("aksesibel");
    expect(picked.flatMap((p) => p.kinds)).toContain("tercepat");
    // Ada rute yang memenuhi kebutuhan: label tetap diberikan padanya.
    const good = mk(route(gate("Pintu Lift", "krl", ["lift"]), gate("Pintu Datar", "lrt", [], true)), ["lift"]);
    const picked2 = pickOptions([bad, good]);
    expect(picked2.find((p) => p.e === good)?.kinds).toContain("aksesibel");
  });
});
