export const MUNICIPALITIES = [
  { id: "alfas-del-pi", name: "l’Alfàs del Pi", center: [-0.103, 38.580] as [number, number], bounds: [[-0.132, 38.548], [-0.028, 38.626]] as [[number, number], [number, number]] },
  { id: "la-nucia", name: "La Nucía", center: [-0.123, 38.613] as [number, number], bounds: [[-0.17, 38.57], [-0.07, 38.66]] as [[number, number], [number, number]] },
] as const;
export type MunicipalityId = typeof MUNICIPALITIES[number]["id"];
export const ADMIN_EMAIL = "alexgomezanderson14@gmail.com";
export function municipalityFromSearch(search: string): MunicipalityId {
  const id = new URLSearchParams(search).get("municipio");
  return id === "la-nucia" ? id : "alfas-del-pi";
}
export function requireMunicipality(id: string): asserts id is MunicipalityId {
  if (!MUNICIPALITIES.some(m => m.id === id)) throw new Error("Municipio no válido.");
}
export function localCatalogue<T>(items: readonly T[], id: MunicipalityId): readonly T[] {
  return id === "alfas-del-pi" ? items : [];
}
export function visibleMunicipalAct(act: { origen?: string; municipio_id?: string | null }, id: MunicipalityId) {
  return act.origen === "oficial" ? act.municipio_id === id : !act.municipio_id;
}

// Centralises the existing client's fluent operations without changing auth,
// storage, common events or the account's global membership.
export function scopeMunicipalityClient<T extends { from: (...args: any[]) => any; rpc: (...args: any[]) => any }>(client: T, id: MunicipalityId): T {
  requireMunicipality(id);
  return new Proxy(client, {
    get(target, property) {
      if (property === "from") return (table: string) => {
        const municipalContent = table === "site_content";
        const realTable = municipalContent ? "municipio_content" : table;
        const builder = target.from(realTable);
        return new Proxy(builder, {
          get(query, operation) {
            const original = query[operation];
            if (typeof original !== "function") return original;
            return (...args: any[]) => {
              if (municipalContent && (operation === "insert" || operation === "upsert")) {
                const add = (row: Record<string, unknown>) => ({ ...row, municipio_id: id });
                args[0] = Array.isArray(args[0]) ? args[0].map(add) : add(args[0]);
                if (operation === "upsert") args[1] = { ...args[1], onConflict: "municipio_id,clave" };
              }
              if (table === "penyes" && operation === "insert") {
                const add = (row: Record<string, unknown>) => ({ ...row, municipio_id: id });
                args[0] = Array.isArray(args[0]) ? args[0].map(add) : add(args[0]);
              }
              const result = original.apply(query, args);
              if (operation === "select" || operation === "update" || operation === "delete") {
                if (municipalContent || table === "penyes") return result.eq("municipio_id", id);
                if (table === "actos") return result.or(`and(origen.eq.app,municipio_id.is.null),and(origen.eq.oficial,municipio_id.eq.${id})`);
              }
              return result;
            };
          },
        });
      };
      if (property === "rpc") return async (name: string, args: Record<string, unknown>, ...rest: any[]) => {
        let penyaId = args?.["p_penya_id"];
        if (args?.["p_miembro_id"]) {
          const member = await target.from("penya_miembros").select("penya_id").eq("id", args["p_miembro_id"]).maybeSingle();
          if (member.error) return member;
          penyaId = member.data?.penya_id;
        }
        if (penyaId) {
          const penya = await target.from("penyes").select("id").eq("id", penyaId).eq("municipio_id", id).maybeSingle();
          if (penya.error) return penya;
          if (!penya.data) return { data: null, error: { message: "La peña no pertenece al municipio seleccionado." } };
        }
        return target.rpc(name, args, ...rest);
      };
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}