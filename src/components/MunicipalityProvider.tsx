import { createContext, useContext, useMemo, useState, useEffect, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { MUNICIPALITIES, municipalityFromSearch, scopeMunicipalityClient, type MunicipalityId } from "@/lib/municipality";

const MunicipalityContext = createContext<MunicipalityId>("alfas-del-pi");
export const useMunicipality = () => useContext(MunicipalityContext);
export function useMunicipalityClient() {
  const municipio = useMunicipality();
  return useMemo(() => scopeMunicipalityClient(supabase, municipio), [municipio]);
}
export default function MunicipalityProvider({ children }: { children: ReactNode }) {
  const search = useRouterState({ select: state => state.location.searchStr });
  const [municipio, setMunicipio] = useState(() => municipalityFromSearch(search));
  useEffect(() => {
    if (new URLSearchParams(search).has("municipio")) setMunicipio(municipalityFromSearch(search));
    else {
      const url = new URL(window.location.href);
      url.searchParams.set("municipio", municipio);
      window.history.replaceState(window.history.state, "", url);
    }
  }, [search, municipio]);
  return <MunicipalityContext.Provider value={municipio}>
    <div className="relative z-[2147483600] flex items-center justify-center gap-3 border-b border-border bg-background px-4 py-2 text-sm">
      <label htmlFor="municipality-selector" className="font-bold text-primary">Pueblo</label>
      <select id="municipality-selector" value={municipio} className="rounded-xl border border-input bg-background px-3 py-1 text-foreground" onChange={event => {
        const url = new URL(window.location.href);
        url.searchParams.set("municipio", event.target.value);
        window.location.assign(url.toString());
      }}>
        {MUNICIPALITIES.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </div>
    <div key={municipio}>{children}</div>
  </MunicipalityContext.Provider>;
}