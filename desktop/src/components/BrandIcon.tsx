// The logo of a service, or a sign embroidered for its name when it has none.
import React, { useEffect, useState } from "react";
import { api } from "../lib/api";
import { asPicture, offerNames, providerLogo, serverNames, serviceLogo, type Logos } from "../lib/brands";
import { loadState } from "../lib/storage";
import type { McpConfig, McpOffer } from "../lib/types";
import { useIskro } from "../state/IskroStore";
import { StitchSign } from "./Vyshyvanka";

let logos: Logos | null = null;
let coming: Promise<Logos> | null = null;
const load = () => (coming ??= import("virtual:brands").then((m) => (logos = m)));

/** Undefined until the logos are there. */
function useLogos(): Logos | null {
  const [known, setKnown] = useState(logos);
  useEffect(() => {
    if (!known) void load().then(setKnown, () => setKnown({ ai: {}, services: {} }));
  }, [known]);
  return known;
}

const Tile: React.FC<{ src: string; size: number }> = ({ src, size }) => (
  <span className="brand" style={{ width: size, height: size }}>
    <img src={src} alt="" draggable={false} />
  </span>
);

const Waiting: React.FC<{ size: number }> = ({ size }) => <span className="brand is-waiting" style={{ width: size, height: size }} />;

/** Pictures the core has fetched, by the id of their entry. Empty: has none. */
const fetched = new Map<string, Promise<string>>();

/** The picture of an entry of the registry, which the core looks up. */
function useFetched(id: string): string | undefined {
  const { workspaceId } = useIskro();
  const [picture, setPicture] = useState<{ id: string; data: string }>();
  useEffect(() => {
    if (!id || !workspaceId) return;
    let here = true;
    const asked = fetched.get(id) ?? api.mcpIcon(workspaceId, id).then((r) => r.data, () => "");
    fetched.set(id, asked);
    void asked.then((data) => here && setPicture({ id, data }));
    return () => {
      here = false;
    };
  }, [id, workspaceId]);
  return id ? (picture?.id === id ? picture.data : undefined) : "";
}

const Resolved: React.FC<{ svg?: string; id: string; name: string; size: number }> = ({ svg, id, name, size }) => {
  const own = useFetched(svg ? "" : id);
  if (svg) return <Tile src={asPicture(svg)} size={size} />;
  if (own === undefined) return <Waiting size={size} />;
  return own ? <Tile src={own} size={size} /> : <StitchSign name={name} size={size} />;
};

/** The icon of a server in the catalog. */
export const OfferIcon: React.FC<{ offer: McpOffer; size?: number }> = ({ offer, size = 36 }) => {
  const known = useLogos();
  if (!known) return <Waiting size={size} />;
  const names = offerNames(offer);
  // What the author gave their entry comes before the service it is named after.
  const svg = serviceLogo(known, names.owner) ?? (offer.has_icon ? undefined : serviceLogo(known, names.service));
  return <Resolved svg={svg} id={offer.id ?? ""} name={offer.id ?? offer.name} size={size} />;
};

/** The icon of a server that is connected. */
export const ServerIcon: React.FC<{ name: string; config?: McpConfig; size?: number }> = ({ name, config, size = 36 }) => {
  const known = useLogos();
  if (!known) return <Waiting size={size} />;
  const id = loadState().mcpOffers[name] ?? "";
  return <Resolved svg={serviceLogo(known, serverNames(name, config))} id={id} name={name} size={size} />;
};

export const ProviderIcon: React.FC<{ id: string; name?: string; url?: string; size?: number }> = ({ id, name, url, size = 32 }) => {
  const known = useLogos();
  if (!known) return <Waiting size={size} />;
  const svg = providerLogo(known, id, name, url);
  return svg ? <Tile src={asPicture(svg)} size={size} /> : <StitchSign name={id} size={size} />;
};
