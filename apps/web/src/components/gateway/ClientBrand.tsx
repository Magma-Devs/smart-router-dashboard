import type { Branding } from "@/lib/branding";

/** Whether the crumb, and the chevron after it, stay on a narrow bar. */
export const hasNarrowBrand = (branding?: Branding | null): boolean => !!(branding?.icon || branding?.name);

/**
 * The top bar's first crumb: the client's logo, else its name, else the
 * product's. A theme with no logo of its own shows the name: a logo drawn for
 * the other theme may not be readable there. On a narrow bar the
 * icon stays, else the client's name; the product's name is dropped there.
 */
export function ClientBrand({ branding }: { branding?: Branding | null }) {
  const name = branding?.name ?? "Smart Router";
  const wide = (theme: "light" | "dark", src: string | null | undefined) => (
    <span className={`gw-brand__${theme}`} title={name}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img className="gw-brand__logo" src={src} alt={name} /> : name}
    </span>
  );
  return (
    <span className={`gw-brand${hasNarrowBrand(branding) ? " gw-brand--kept" : ""}`}>
      {wide("light", branding?.logoLight)}
      {wide("dark", branding?.logoDark)}
      {branding?.icon && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="gw-brand__icon" src={branding.icon} alt={name} title={name} />
      )}
      {!branding?.icon && branding?.name && <span className="gw-brand__text" title={name}>{name}</span>}
    </span>
  );
}
