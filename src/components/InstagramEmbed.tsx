import { useEffect, useRef } from "react";

export default function InstagramEmbed({ url, title }: { url: string; title: string }) {
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://www.instagram.com/embed.js"]');
    const process = () => {
      const instagram = (window as Window & { instgrm?: { Embeds?: { process: () => void } } }).instgrm;
      instagram?.Embeds?.process();
    };
    if (existing) {
      process();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://www.instagram.com/embed.js";
    script.async = true;
    script.onload = process;
    document.body.appendChild(script);
    return () => { script.onload = null; };
  }, [url]);
  const permalink = url.split("?")[0].replace(/\/$/, "") + "/";
  return (
    <div ref={root} className="mx-auto w-full max-w-[540px] overflow-hidden rounded-xl bg-white text-black">
      <blockquote className="instagram-media" data-instgrm-permalink={permalink} data-instgrm-version="14" style={{ background: "#fff", border: 0, margin: "0 auto", maxWidth: "540px", width: "100%" }}>
        <a href={permalink} target="_blank" rel="noreferrer">Ver esta publicación en Instagram</a>
      </blockquote>
      <a href={permalink} target="_blank" rel="noreferrer" className="block px-4 py-3 text-center text-sm font-bold text-primary underline">Abrir vídeo en Instagram ↗</a>
    </div>
  );
}
