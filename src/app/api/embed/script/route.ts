import { getEmbedByKey, signEmbedProof } from "@/lib/assistant/embed";
import { widgetDomainAllowed } from "@/lib/widget-auth";

/**
 * The one line a client pastes into their own admin dashboard:
 *   <script src="https://…/api/embed/script?key=drop_…" async></script>
 * Optional seamless sign-in: add data-pass="…" made by their server.
 * The AI can see the page it sits on (its address, title and visible text,
 * never what's typed into fields) and open other pages of the same site.
 * data-see="off" turns that off.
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
var me=document.currentScript,pass=me&&me.getAttribute("data-pass"),see=!(me&&me.getAttribute("data-see")==="off"),O=${JSON.stringify(url.origin)},f=document.createElement("iframe");
function page(){var b=document.body;if(!b)return null;return{url:location.href.slice(0,500),title:(document.title||"").slice(0,200),text:(b.innerText||"").replace(/[ \\t]+\\n/g,"\\n").replace(/\\n{3,}/g,"\\n\\n").slice(0,12000)}}
f.id="auvryx-drop";f.title="Auvryx AI";f.src=${JSON.stringify(frame)}+(pass?"#pass="+encodeURIComponent(pass):"");
f.allow="microphone; autoplay; clipboard-write";f.setAttribute("allowtransparency","true");
f.style.cssText="position:fixed;bottom:0;right:0;width:120px;height:120px;max-width:100vw;max-height:100vh;border:0;background:transparent;color-scheme:normal;z-index:2147483646";
addEventListener("message",function(e){if(e.origin!==O||e.source!==f.contentWindow||!e.data)return;var d=e.data;
if(d.type==="auvryx-page-read"){f.contentWindow.postMessage({type:"auvryx-page",id:d.id,page:see?page():null},O);return}
if(d.type==="auvryx-page-open"){if(!see)return;try{var u=new URL(String(d.href),location.href);if(u.origin===location.origin)location.assign(u.href)}catch(x){}return}
if(d.type!=="auvryx-drop-size")return;
f.style.width=Math.min(+d.width||120,innerWidth)+"px";f.style.height=Math.min(+d.height||120,innerHeight)+"px";
if(d.side==="left"){f.style.left="0";f.style.right="auto"}else{f.style.right="0";f.style.left="auto"}});
(document.body||document.documentElement).appendChild(f)})();`;
  return js(script);
}
