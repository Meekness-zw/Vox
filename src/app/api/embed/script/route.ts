import { getEmbedByKey, signEmbedProof } from "@/lib/assistant/embed";
import { widgetDomainAllowed } from "@/lib/widget-auth";

/**
 * The one line a client pastes into their own admin dashboard:
 *   <script src="https://…/api/embed/script?key=drop_…" async></script>
 * Optional seamless sign-in: add data-pass="…" made by their server.
 * Only works on the websites they approved, and only while switched on.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? "";
  const embed = await getEmbedByKey(key);
  const js = (body: string, status = 200) =>
    new Response(body, { status, headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "private, no-store", vary: "Referer" } });
  if (!embed || !embed.enabled) return js("/* Auvryx: this AI drop is switched off. */", 404);

  let host = "";
  try { host = new URL(req.headers.get("referer") ?? "").hostname; } catch {}
  if (!host || !embed.domains.length || !widgetDomainAllowed(host, embed.domains)) {
    return js(`/* Auvryx: ${host || "this website"} is not on the approved list for this AI drop. */`, 403);
  }

  const frame = `${url.origin}/embed/drop?key=${encodeURIComponent(key)}&proof=${encodeURIComponent(signEmbedProof(key, host))}`;
  const script = `(()=>{if(document.getElementById("auvryx-drop"))return;
var me=document.currentScript,pass=me&&me.getAttribute("data-pass"),f=document.createElement("iframe");
f.id="auvryx-drop";f.title="Auvryx AI";f.src=${JSON.stringify(frame)}+(pass?"#pass="+encodeURIComponent(pass):"");
f.allow="microphone; autoplay; clipboard-write";f.setAttribute("allowtransparency","true");
f.style.cssText="position:fixed;bottom:0;right:0;width:120px;height:120px;max-width:100vw;max-height:100vh;border:0;background:transparent;color-scheme:normal;z-index:2147483646";
addEventListener("message",function(e){if(e.origin!==${JSON.stringify(url.origin)}||!e.data||e.data.type!=="auvryx-drop-size")return;
f.style.width=Math.min(+e.data.width||120,innerWidth)+"px";f.style.height=Math.min(+e.data.height||120,innerHeight)+"px";
if(e.data.side==="left"){f.style.left="0";f.style.right="auto"}else{f.style.right="0";f.style.left="auto"}});
(document.body||document.documentElement).appendChild(f)})();`;
  return js(script);
}
