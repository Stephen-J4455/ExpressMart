// Isolated map document shared by the customer app, Admin and storefront.
// Keep checkout credentials, account records and API keys out of this frame.
export const mapPage = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<meta name="referrer" content="no-referrer">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.1/dist/maplibre-gl.css">
<style>
html,body,#map{width:100%;height:100%;margin:0;background:#eef2ef;font:14px system-ui;color:#253e3a}
#status{position:absolute;top:42%;left:10%;right:10%;text-align:center;padding:12px;background:#fffffff5;border-radius:14px;pointer-events:none}
.dot{width:34px;height:34px;display:grid;place-items:center;padding:0;cursor:pointer;border-radius:50%;border:2px solid white;box-shadow:0 2px 6px #152d4655}
.dot.photo{width:42px;height:42px}
.dot img{position:absolute;inset:2px;width:calc(100% - 4px);height:calc(100% - 4px);border-radius:50%;background:white;object-fit:cover;pointer-events:none}
.dot.active{width:50px;height:50px;z-index:3;outline:4px solid #f0445840}
.dot svg{width:18px;height:18px;fill:none;stroke:white;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.maplibregl-ctrl-top-right{top:clamp(80px, min(32%, calc(100% - var(--bottom,0px) - 306px)), 45%);right:4px}
.maplibregl-ctrl-bottom-right,.maplibregl-ctrl-bottom-left{bottom:var(--bottom,0px)}
.maplibregl-ctrl-group button{width:38px;height:38px}
@media(max-height:430px){.maplibregl-ctrl-top-right{top:clamp(52px, 25%, 90px)}}
.maplibregl-ctrl-group{border-radius:12px;overflow:hidden}
.maplibregl-popup-content{font:600 13px system-ui;border-radius:12px;padding:10px 14px}
@media(max-height:280px){.maplibregl-ctrl-top-right{top:52px}.maplibregl-ctrl-group button{height:32px}}
#night svg{display:block;margin:auto}
#night .sun,#map.night #night .moon{display:none}
#map.night #night .sun{display:block}
#views{display:flex;flex-direction:column}
#views[hidden]{display:none}
#views button{color:#203448;font:700 14px system-ui}
#views button[aria-pressed=true]{background:#163c48;color:white}
#views button:focus-visible{outline:3px solid #fc6b7f;outline-offset:-3px}
#map.night .maplibregl-canvas{filter:invert(1) hue-rotate(180deg) brightness(1.25)}
#map.night,#map.night .maplibregl-ctrl-group,#map.night .maplibregl-popup-content,#map.night + #status{background:#101928;color:#f1f5f9}
#map.night .maplibregl-ctrl-icon{filter:invert(1)}
#map.night .maplibregl-ctrl-group button+button{border-color:#334155}
#map.night #views button{color:#f1f5f9}
#map.night #views button[aria-pressed=true]{background:#99f6e4;color:#102d35}
</style></head><body><div id="map"></div><div id="status">Loading map…</div>
<div id="views" class="maplibregl-ctrl maplibregl-ctrl-group" role="group" aria-label="Map view" hidden>
<button id="flat" aria-pressed="true" title="Flat map">2D</button>
<button id="city" aria-pressed="false" title="Tilt and show buildings">3D</button>
<button id="night" type="button" aria-label="Dark map" aria-pressed="false" title="Switch to dark map">
<svg class="moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z"/></svg>
<svg class="sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>
</button>
</div>
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.1/dist/maplibre-gl.js"></script>
<script>
const statusBox=document.querySelector('#status');
const failed=()=>{statusBox.hidden=false;statusBox.textContent='Map unavailable. Check your connection or use the location controls.'};
const send=data=>window.ReactNativeWebView?window.ReactNativeWebView.postMessage(JSON.stringify(data)):parent.postMessage(data,'*');
const coordinate=ll=>({latitude:ll.lat,longitude:ll.wrap().lng});
const timeout=setTimeout(failed,15000);
try{
 const map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/positron',center:[-0.187,5.604],zoom:11,maxZoom:19,attributionControl:false});
 map.addControl(new maplibregl.AttributionControl({compact:true,customAttribution:'<a href="https://openfreemap.org/" target="_blank">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>'}));
 const views=document.querySelector('#views');
 map.addControl({onAdd:()=>views,onRemove:()=>views.remove()},'top-right');
 map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
 const flat=document.querySelector('#flat'),city=document.querySelector('#city');
 let tilted=false,previousZoom;
 const buildingId='tagit-buildings';
 map.once('load',()=>{
  clearTimeout(timeout);
  statusBox.hidden=true;
  const layers=map.getStyle().layers;
  const buildings=layers.find(l=>l['source-layer']==='building');
  const labels=layers.find(l=>l.type==='symbol'&&l.layout?.['text-field']);
  if(!buildings)map.addSource('tagit-planet',{type:'vector',url:'https://tiles.openfreemap.org/planet'});
  map.addLayer({
   id:buildingId,type:'fill-extrusion',source:buildings?.source||'tagit-planet','source-layer':'building',
   minzoom:14,layout:{visibility:'none'},filter:['!=',['get','hide_3d'],true],
   paint:{
    'fill-extrusion-height':['to-number',['get','render_height'],6],
    'fill-extrusion-base':['to-number',['get','render_min_height'],0],
    'fill-extrusion-color':['interpolate',['linear'],['to-number',['get','render_height'],6],0,'#e1e6ec',30,'#99b3c9',100,'#577694'],
    'fill-extrusion-opacity':0.88
   }
  },labels?.id);
  views.hidden=false;
 });
 function view(is3D){
  map.stop();
  const current=map.getZoom();
  if(is3D&&!tilted)previousZoom=current;
  const zoom=is3D?Math.max(16,current):tilted&&current===16?previousZoom:current;
  tilted=is3D;
  flat.setAttribute('aria-pressed',String(!tilted));
  city.setAttribute('aria-pressed',String(tilted));
  map.setLayoutProperty(buildingId,'visibility',tilted?'visible':'none');
  map.easeTo({zoom,pitch:tilted?55:0,bearing:tilted?-20:0,duration:550});
 }
 flat.onclick=()=>view(false);
 city.onclick=()=>view(true);
 const night=document.querySelector('#night');
 let appDark,mapDark=false;
 function applyTheme(dark){
  mapDark=dark;
  document.querySelector('#map').classList.toggle('night',dark);
  night.setAttribute('aria-pressed',String(dark));
  night.title=dark?'Switch to light map':'Switch to dark map';
 }
 night.onclick=()=>applyTheme(!mapDark);
 let markers=[],last,lastZoom,lastFocus,editable=false,popup;
 map.on('click',e=>{if(editable)send({type:'pick',...coordinate(e.lngLat)})});
 map.on('moveend',()=>send({type:'move',...coordinate(map.getCenter())}));
 window.updateMap=data=>{
  // Keep the manual choice across pin and camera updates until the app theme changes.
  const dark=data.dark===true;
  if(appDark!==dark){
   appDark=dark;
   applyTheme(dark);
  }
  editable=data.editable;
  if(data.bottom!==undefined)document.documentElement.style.setProperty('--bottom',data.bottom+'px');
  const next=JSON.stringify(data.center);
  if(last!==next||lastZoom!==data.zoom||lastFocus!==data.recenter){
    const reset=lastZoom!==data.zoom||lastFocus!==data.recenter;
    if(reset&&tilted)previousZoom=data.zoom;
    const zoom=reset?(tilted?Math.max(16,data.zoom):data.zoom):map.getZoom();
    map.jumpTo({center:data.center,zoom});last=next;lastZoom=data.zoom;lastFocus=data.recenter;
  }
  popup?.remove();
  markers.forEach(m=>m.remove());markers=[];
  if(data.pin){
   const pin=new maplibregl.Marker({color:'#f04458',draggable:editable}).setLngLat(data.pin).addTo(map);
   pin.on('dragend',()=>send({type:'pick',...coordinate(pin.getLngLat())}));
   markers.push(pin);
  }
  for(const p of data.places||[]){
   const el=document.createElement('button');
   el.className=p.active?'dot active':'dot';
   el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+(p.service?'M4 7h16v13H4z M9 7V4h6v3 M4 12h16 M12 11v3':'M3 10l2-6h14l2 6 M5 11v9h14v-9 M10 20v-6h4v6 M3 10q2 4 6 0q3 4 6 0q4 4 6 0')+'"/></svg>';
   el.title=p.title;el.setAttribute('aria-label',p.title);el.style.background=p.color;
   if(p.image){
    const img=document.createElement('img');
    img.alt='';img.draggable=false;img.loading='lazy';
    if(!p.service)img.style.objectFit='contain';
    img.onload=()=>{el.classList.add('photo');img.style.opacity='1'};
    img.onerror=()=>img.remove();
    img.style.opacity='0';el.appendChild(img);img.src=p.image;
   }
   const marker=new maplibregl.Marker({element:el}).setLngLat(p.pos).addTo(map);
   el.onclick=e=>{
    e.stopPropagation();
    popup?.remove();popup=new maplibregl.Popup({closeButton:false,offset:14}).setLngLat(p.pos).setText(p.title).addTo(map);
    send({type:'select',id:p.id});
   };
   markers.push(marker)
  }
 };
 window.addEventListener('message',e=>{if(e.source===parent&&e.data?.type==='render')window.updateMap(e.data)});
 send({type:'ready'});
}catch{clearTimeout(timeout);failed()}
</script></body></html>`;
