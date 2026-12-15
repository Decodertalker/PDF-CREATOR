(()=>{
const $=s=>document.querySelector(s);
const {PDFDocument,StandardFonts,degrees,rgb,BlendMode,LineCapStyle}=window.PDFLib||{};
const NS='http://www.w3.org/2000/svg';
const stage=$('#stage'),wrap=$('#wrap'),view=$('#view'),layer=$('#layer');
let sources=[],pages=[],cur=0,sel=null,tool='select',zoom=1,undo=[],redo=[],uid=1,dirty=false,docName='documento',downloads=null;

const msg=t=>{$('#msg').textContent=t};
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
const svg=(t,a={})=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);return e};
async function busy(text){$('#busyText').textContent=text;$('#busy').hidden=false;await new Promise(r=>setTimeout(r,60))}
const done=()=>{$('#busy').hidden=true};
setTimeout(()=>{$('#splash').classList.add('out');setTimeout(()=>$('#splash').remove(),300)},1100);

/* ---------- estado ----------
   Cada página apunta a una página de un PDF de origen y guarda sus objetos en
   puntos, medidos sobre la página tal como se ve (x,y arriba a la izquierda). */
const snap=()=>({pages:pages.map(p=>({...p,objs:p.objs.map(o=>({...o}))})),cur,sel});
function commit(prev=snap()){undo.push(prev);if(undo.length>60)undo.shift();redo=[];dirty=true}
function edit(fn){commit();fn();refresh()}
function restore(s){pages=s.pages;cur=Math.min(s.cur,pages.length-1);sel=s.sel;refresh()}
$('#bUndo').onclick=()=>{if(undo.length){redo.push(snap());restore(undo.pop())}};
$('#bRedo').onclick=()=>{if(redo.length){undo.push(snap());restore(redo.pop())}};
const page=()=>pages[cur];
const obj=()=>page()?.objs.find(o=>o.id===sel);
const totalRot=p=>(p.base+p.rot)%360;
const pageSize=p=>p.rot%180?{w:p.h,h:p.w}:{w:p.w,h:p.h};

/* ---------- abrir ---------- */
async function addSource(bytes){
  let proxy;
  try{proxy=await pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false}).promise}
  catch(e){throw new Error(e.name==='PasswordException'?'Este PDF tiene contraseña. Quítala antes de abrirlo.':'El archivo no es un PDF válido.')}
  try{await PDFDocument.load(bytes)}catch(e){throw new Error(/encrypt/i.test(e.message)?'Este PDF está protegido y no se puede modificar.':'No se pudo leer la estructura del PDF.')}
  const src={bytes,proxy},list=[];
  for(let i=0;i<proxy.numPages;i++){
    const pg=await proxy.getPage(i+1),v=pg.getViewport({scale:1});
    list.push({key:uid++,src,i,base:pg.rotate,rot:0,w:v.width,h:v.height,objs:[]});
  }
  sources.push(src);return list;
}
async function imageToPng(file,max=2600){
  const b=await createImageBitmap(file),k=Math.min(1,max/Math.max(b.width,b.height));
  const c=el('canvas',{width:Math.round(b.width*k),height:Math.round(b.height*k)});c.getContext('2d').drawImage(b,0,0,c.width,c.height);
  return{url:c.toDataURL(file.type==='image/jpeg'?'image/jpeg':'image/png',.9),w:c.width,h:c.height};
}
async function imagePdf(file){
  const im=await imageToPng(file),d=await PDFDocument.create();
  const pic=await(im.url.startsWith('data:image/jpeg')?d.embedJpg(im.url):d.embedPng(im.url));
  const k=Math.min(1,842/Math.max(im.w,im.h)),p=d.addPage([im.w*k,im.h*k]);p.drawImage(pic,{x:0,y:0,width:im.w*k,height:im.h*k});
  return new Uint8Array(await d.save());
}
const isPdf=f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name);
async function openFiles(files,append){
  if(!files.length)return;
  if(!window.pdfjsLib||!PDFDocument)return msg('No se cargaron las librerías. Revisa tu conexión y recarga la página.');
  await busy('Abriendo…');
  try{
    const added=[];
    for(const f of files)added.push(...await addSource(isPdf(f)?new Uint8Array(await f.arrayBuffer()):await imagePdf(f)));
    if(append&&pages.length){commit();pages.splice(cur+1,0,...added);cur++;sel=null;refresh();msg(`Se agregaron ${added.length} páginas.`)}
    else{pages=added;cur=0;sel=null;undo=[];redo=[];dirty=false;docName=files[0].name.replace(/\.[^.]+$/,'');fit();refresh();msg(`Abierto: ${pages.length} ${pages.length===1?'página':'páginas'}.`)}
  }catch(e){msg('No se pudo abrir. '+e.message)}finally{done()}
}
const pick=(input,fn)=>{input.onchange=()=>{const f=[...input.files];input.value='';fn(f)};input.click()};
const guard=fn=>dirty?dialog('Hay cambios sin exportar',[],fn,'Descartar cambios'):fn();
$('#bOpen').onclick=()=>guard(()=>pick($('#fDoc'),f=>openFiles(f,false)));
$('#bMerge').onclick=()=>pick($('#fDoc'),f=>openFiles(f,true));
addEventListener('dragover',e=>{e.preventDefault();document.body.classList.add('drag')});
addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag')});
addEventListener('drop',e=>{e.preventDefault();document.body.classList.remove('drag');openFiles([...e.dataTransfer.files],true)});

/* ---------- vista ---------- */
let renderId=0,task=null,shownKey='';
async function renderPage(){
  const p=page();if(!p)return;
  const s=pageSize(p),dpr=Math.min(2,devicePixelRatio||1);
  wrap.style.width=s.w*zoom+'px';wrap.style.height=s.h*zoom+'px';
  layer.setAttribute('viewBox',`0 0 ${s.w} ${s.h}`);
  $('#dim').textContent=`Página ${cur+1} de ${pages.length} · ${Math.round(zoom*100)}%`;
  const key=[p.key,p.src&&p.i,p.rot,zoom].join();if(key===shownKey)return;
  const id=++renderId;task?.cancel();
  const pg=await p.src.proxy.getPage(p.i+1),v=pg.getViewport({scale:zoom*dpr,rotation:totalRot(p)});
  if(id!==renderId)return;
  const c=el('canvas',{width:Math.ceil(v.width),height:Math.ceil(v.height)});
  task=pg.render({canvasContext:c.getContext('2d',{willReadFrequently:true}),viewport:v});
  try{await task.promise}catch(e){return}
  if(id!==renderId)return;
  view.width=c.width;view.height=c.height;view.getContext('2d',{willReadFrequently:true}).drawImage(c,0,0);
  shownKey=key;
  if(tool==='edit')drawObjects();
}
function fit(){const p=page();if(!p)return;const s=pageSize(p);zoom=Math.max(.2,Math.min(1.6,(stage.clientWidth-48)/s.w))}
const setZoom=z=>{zoom=Math.max(.2,Math.min(4,z));renderPage()};
$('#bZi').onclick=()=>setZoom(zoom*1.2);$('#bZo').onclick=()=>setZoom(zoom/1.2);$('#bFit').onclick=()=>{fit();renderPage()};

/* ---------- objetos en pantalla ---------- */
const CSSFONT={Helvetica:'Arial, Helvetica, sans-serif',Times:'"Times New Roman", Times, serif',Courier:'"Courier New", Courier, monospace'};
const measure=el('canvas').getContext('2d');
function textSize(o){
  measure.font=`${o.italic?'italic ':''}${o.bold?700:400} 100px ${CSSFONT[o.font]}`;
  const lines=o.text.split('\n'),w=Math.max(4,...lines.map(l=>measure.measureText(l).width*o.size/100));
  return{lines,w,h:lines.length*o.size*1.2};
}
function shape(o){
  const g=svg('g',{transform:`translate(${o.x} ${o.y}) rotate(${o.ang})`});
  if(o.type==='text'){
    const m=textSize(o);g.append(svg('rect',{width:m.w,height:m.h,fill:'transparent'}));
    m.lines.forEach((l,i)=>{const t=svg('text',{x:0,y:o.size*(.9+i*1.2),'font-family':CSSFONT[o.font],'font-size':o.size,'font-weight':o.bold?700:400,'font-style':o.italic?'italic':'normal',fill:o.color,'xml:space':'preserve'});t.style.whiteSpace='pre';t.textContent=l;g.append(t)});
    o.w=m.w;o.h=m.h;
  }else if(o.type==='rect'){const r=svg('rect',{width:o.w,height:o.h,fill:o.color,'fill-opacity':o.hl?.4:1});if(o.hl)r.style.mixBlendMode='multiply';g.append(r)}
  else if(o.type==='image')g.append(svg('image',{href:o.url,width:o.w,height:o.h,preserveAspectRatio:'none'}));
  else if(o.type==='ink'){const d=o.pts.map((q,i)=>(i?'L':'M')+q[0]+' '+q[1]).join('');g.append(svg('path',{d,fill:'none',stroke:'transparent','stroke-width':o.width+10}),svg('path',{d,fill:'none',stroke:o.color,'stroke-width':o.width,'stroke-linecap':'round','stroke-linejoin':'round'}))}
  return g;
}
function drawObjects(){
  layer.textContent='';const p=page();if(!p)return;
  for(const o of p.objs){
    const g=shape(o);if(o.lock)g.style.pointerEvents='none';else{g.dataset.id=o.id;g.style.cursor=tool==='select'?'move':''}
    layer.append(g);
    if(o.id===sel){const box=svg('rect',{x:-2,y:-2,width:o.w+4,height:o.h+4,fill:'none',stroke:'#e14016','stroke-width':1.5/zoom,'stroke-dasharray':`${5/zoom}`});g.append(box);
      if(o.type!=='ink')g.append(Object.assign(svg('circle',{cx:o.w,cy:o.h,r:7/zoom,fill:'#fff',stroke:'#e14016','stroke-width':2/zoom}),{id:'grip'}))}
  }
  if(tool==='edit')drawTextTargets();
}

/* ---------- corregir texto existente ---------- */
const textCache=new Map();
async function textLines(p){
  const key=p.key+':'+p.rot;if(textCache.has(key))return textCache.get(key);
  const pg=await p.src.proxy.getPage(p.i+1),v=pg.getViewport({scale:1,rotation:totalRot(p)});
  const tc=await pg.getTextContent();await pg.getOperatorList();
  const out=[];
  for(const it of tc.items){
    if(!it.str||!it.str.trim())continue;
    const t=pdfjsLib.Util.transform(v.transform,it.transform),size=Math.hypot(t[2],t[3]),ang=Math.atan2(t[1],t[0])*180/Math.PI;
    let name='';try{name=pg.commonObjs.get(it.fontName).name||''}catch(e){}
    const fam=tc.styles[it.fontName]?.fontFamily||'';
    const n={str:it.str,x:t[4],y:t[5],w:it.width,size,ang,name,font:/courier|mono/i.test(name+fam)?'Courier':/times|georgia|roman|(?<!sans-)serif/i.test(name+' '+fam)?'Times':'Helvetica',bold:/bold|black|heavy/i.test(name),italic:/italic|oblique/i.test(name)};
    const a=out[out.length-1];
    if(a&&Math.abs(a.ang-ang)<1&&Math.abs(a.size-size)<.5&&a.name===name){
      const r=a.ang*Math.PI/180,dx=n.x-a.x,dy=n.y-a.y,along=dx*Math.cos(r)+dy*Math.sin(r),off=-dx*Math.sin(r)+dy*Math.cos(r),gap=along-a.w;
      if(Math.abs(off)<size*.2&&gap>-size*.3&&gap<size*.6){a.str+=(gap>size*.15&&!/\s$/.test(a.str)?' ':'')+n.str;a.w=along+n.w;continue}
    }
    out.push(n);
  }
  textCache.set(key,out);return out;
}
const local=(x,y,ang,dx,dy)=>{const r=ang*Math.PI/180;return{x:x+dx*Math.cos(r)-dy*Math.sin(r),y:y+dx*Math.sin(r)+dy*Math.cos(r)}};
async function drawTextTargets(){
  const p=page(),key=p.key+':'+p.rot,lines=await textLines(p);
  if(tool!=='edit'||page()!==p||key!==p.key+':'+p.rot)return;
  layer.querySelectorAll('.tg').forEach(n=>n.remove());
  for(const l of lines){
    if(p.objs.some(o=>o.from===l.x+','+l.y))continue;
    const q=local(l.x,l.y,l.ang,0,-l.size*.9);
    const r=svg('rect',{class:'tg',width:l.w,height:l.size*1.15,transform:`translate(${q.x} ${q.y}) rotate(${l.ang})`,fill:'#e1401614',stroke:'#e14016','stroke-width':1/zoom});
    r.style.cursor='text';r.line=l;layer.append(r);
  }
  if(!lines.length)msg('Esta página no tiene texto editable. Puede ser un escaneo: usa «Tapar» y «Texto».');
}
/* color de fondo: el más común en el borde; color de letra: el más distinto dentro */
function sampleColors(x,y,w,h){
  const k=view.width/pageSize(page()).w,ctx=view.getContext('2d');
  const d=ctx.getImageData(Math.max(0,x*k),Math.max(0,y*k),Math.max(1,w*k),Math.max(1,h*k)),W=d.width,H=d.height,count=new Map();
  const at=(i,j)=>{const n=(j*W+i)*4;return[d.data[n],d.data[n+1],d.data[n+2]]};
  for(let i=0;i<W;i++)for(const j of[0,H-1]){const c=at(i,j).join();count.set(c,(count.get(c)||0)+1)}
  const bg=[...count].sort((a,b)=>b[1]-a[1])[0][0].split(',').map(Number);
  let fg=bg,best=0;for(let j=0;j<H;j++)for(let i=0;i<W;i++){const c=at(i,j),dist=Math.abs(c[0]-bg[0])+Math.abs(c[1]-bg[1])+Math.abs(c[2]-bg[2]);if(dist>best){best=dist;fg=c}}
  const hex=c=>'#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');
  return{bg:hex(bg),fg:best>40?hex(fg):'#000000'};
}
function replaceLine(l){
  const top=local(l.x,l.y,l.ang,-1,-l.size*.93),w=l.w+2,h=l.size*1.2;
  const ends=[[0,0],[w,0],[w,h],[0,h]].map(([a,b])=>local(top.x,top.y,l.ang,a,b)),xs=ends.map(q=>q.x),ys=ends.map(q=>q.y);
  const c=sampleColors(Math.min(...xs),Math.min(...ys),Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
  const at=local(l.x,l.y,l.ang,0,-l.size*.9);
  edit(()=>{
    const t={id:uid++,type:'text',x:at.x,y:at.y,ang:l.ang,text:l.str,size:Math.round(l.size*10)/10,font:l.font,bold:l.bold,italic:l.italic,color:c.fg,from:l.x+','+l.y};
    page().objs.push({id:uid++,type:'rect',x:top.x,y:top.y,ang:l.ang,w,h,color:c.bg,lock:true},t);sel=t.id;
  });
  setTool('select');msg('Escribe el texto nuevo en «Contenido».');$('#props textarea')?.focus();
}

/* ---------- puntero ---------- */
const pt=e=>{const r=wrap.getBoundingClientRect();return{x:(e.clientX-r.left)/zoom,y:(e.clientY-r.top)/zoom}};
let drag=null;
layer.onpointerdown=e=>{
  const p=page();if(!p)return;const q=pt(e);
  if(tool==='edit'){if(e.target.line)replaceLine(e.target.line);return}
  if(tool==='text'){
    const o={id:uid++,type:'text',x:q.x,y:q.y-9,ang:0,text:'Texto nuevo',size:14,font:'Helvetica',bold:false,italic:false,color:'#000000'};
    edit(()=>{p.objs.push(o);sel=o.id});setTool('select');const ta=$('#props textarea');ta?.focus();ta?.select();e.preventDefault();return;
  }
  layer.setPointerCapture(e.pointerId);
  if(tool==='select'){
    if(e.target.id==='grip'){const o=obj();drag={type:'size',o,q,w:o.w,h:o.h,size:o.size,prev:snap()};return}
    const g=e.target.closest('g[data-id]');sel=g?+g.dataset.id:null;drawObjects();props();
    const o=obj();if(o)drag={type:'move',o,q,x:o.x,y:o.y,prev:snap()};
    return;
  }
  const prev=snap();let o;
  if(tool==='pen')o={id:uid++,type:'ink',x:0,y:0,ang:0,pts:[[q.x,q.y]],color:$('#penColor').value,width:2,w:0,h:0};
  else o={id:uid++,type:'rect',x:q.x,y:q.y,ang:0,w:0,h:0,color:tool==='hl'?'#ffe34d':'#ffffff',hl:tool==='hl'};
  p.objs.push(o);drag={type:tool==='pen'?'ink':'box',o,q,prev};
};
layer.onpointermove=e=>{
  if(!drag)return;const q=pt(e),o=drag.o,dx=q.x-drag.q.x,dy=q.y-drag.q.y;drag.moved=true;
  if(drag.type==='move'){o.x=drag.x+dx;o.y=drag.y+dy}
  else if(drag.type==='box'){o.x=Math.min(q.x,drag.q.x);o.y=Math.min(q.y,drag.q.y);o.w=Math.abs(dx);o.h=Math.abs(dy)}
  else if(drag.type==='ink')o.pts.push([Math.round(q.x*10)/10,Math.round(q.y*10)/10]);
  else{const r=-o.ang*Math.PI/180,w=drag.w+dx*Math.cos(r)-dy*Math.sin(r),h=drag.h+dx*Math.sin(r)+dy*Math.cos(r);
    if(o.type==='text')o.size=Math.max(4,Math.round(drag.size*Math.max(.1,w/drag.w)*10)/10);
    else if(o.type==='image'){const k=Math.max(.05,w/drag.w);o.w=drag.w*k;o.h=drag.h*k}
    else{o.w=Math.max(4,w);o.h=Math.max(4,h)}}
  drawObjects();
};
layer.onpointerup=layer.onpointercancel=()=>{
  if(!drag)return;const{o,type,prev,moved}=drag;drag=null;
  if(type==='box'&&(o.w<3||o.h<3)){page().objs.pop();return drawObjects()}
  if(type==='ink'){const xs=o.pts.map(q=>q[0]),ys=o.pts.map(q=>q[1]),x=Math.min(...xs),y=Math.min(...ys);if(o.pts.length<2)o.pts.push([o.pts[0][0]+.5,o.pts[0][1]]);
    o.pts=o.pts.map(q=>[q[0]-x,q[1]-y]);o.x=x;o.y=y;o.w=Math.max(...xs)-x;o.h=Math.max(...ys)-y}
  if(moved||type==='ink'){commit(prev);refresh()}
};

/* ---------- herramientas ---------- */
const HELP={select:'',text:'Toca la página donde quieres escribir.',edit:'Toca el texto que quieres corregir.',hl:'Arrastra sobre lo que quieres resaltar.',cover:'Arrastra para tapar. Tapar no borra la información del archivo.',pen:'Dibuja sobre la página.'};
function setTool(t){tool=t;if(t!=='select')sel=null;document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===t));layer.style.touchAction=t==='select'?'pan-x pan-y':'none';msg(HELP[t]);drawObjects();props()}
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
function insertImage(url,w,h){
  if(!page())return;const s=pageSize(page()),k=Math.min(1,s.w*.45/w,s.h*.45/h);
  edit(()=>{const o={id:uid++,type:'image',url,w:w*k,h:h*k,x:(s.w-w*k)/2,y:(s.h-h*k)/2,ang:0};page().objs.push(o);sel=o.id});setTool('select');sel=page().objs.at(-1).id;drawObjects();props();
}
$('#bImg').onclick=()=>pick($('#fImg'),async([f])=>{if(!f)return;try{const im=await imageToPng(f,1600);insertImage(im.url,im.w,im.h)}catch(e){msg('No se pudo leer esa imagen.')}});
$('#bSign').onclick=()=>{
  const c=el('canvas',{width:600,height:240,className:'pad'}),x=c.getContext('2d');let on=false,used=false;
  x.lineWidth=5;x.lineCap=x.lineJoin='round';x.strokeStyle='#10204a';
  const at=e=>{const r=c.getBoundingClientRect();return[(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]};
  c.onpointerdown=e=>{on=true;c.setPointerCapture(e.pointerId);x.beginPath();x.moveTo(...at(e))};
  c.onpointermove=e=>{if(on){used=true;x.lineTo(...at(e));x.stroke()}};c.onpointerup=()=>on=false;
  dialog('Dibuja tu firma',[],()=>used&&insertImage(c.toDataURL('image/png'),300,120),'Insertar',c);
};

/* ---------- paneles ---------- */
const thumbs=new Map();let thumbChain=Promise.resolve();
function thumb(p){
  const key=p.key+':'+p.src.bytes.length+':'+p.rot;let c=thumbs.get(key);
  if(!c){c=el('canvas',{width:1,height:1});thumbs.set(key,c);
    thumbChain=thumbChain.then(async()=>{const pg=await p.src.proxy.getPage(p.i+1),s=pageSize(p),v=pg.getViewport({scale:120/Math.max(s.w,s.h),rotation:totalRot(p)});c.width=v.width;c.height=v.height;await pg.render({canvasContext:c.getContext('2d'),viewport:v}).promise}).catch(()=>{})}
  return c;
}
function pageList(){
  const ul=$('#layers'),top=ul.scrollTop;ul.textContent='';
  pages.forEach((p,i)=>{
    const li=el('li',{className:i===cur?'sel':'',tabIndex:0},thumb(p),el('span',{className:'nm',textContent:`Página ${i+1}`+(p.objs.length?' · editada':'')}));
    li.onclick=()=>{cur=i;sel=null;refresh()};li.onkeydown=e=>{if(e.key==='Enter')li.click()};ul.append(li);
  });
  ul.scrollTop=top;
}
function field(label,input){return el('label',{className:'f'},label,input)}
function select(opts,value){const s=el('select');for(const[v,t]of opts)s.append(el('option',{value:v,textContent:t}));s.value=value;return s}
function live(input,apply){let prev=null;input.oninput=()=>{prev??=snap();apply(input.value);drawObjects()};input.onchange=()=>{if(prev){commit(prev);prev=null;$('#bUndo').disabled=false;pageList()}}}
function props(){
  const box=$('#props');box.textContent='';const o=obj();
  if(!o){box.append(el('h2',{textContent:'Propiedades'}),el('p',{className:'hint',textContent:'Elige una herramienta, o toca algo que hayas agregado para cambiarlo.'}));return}
  box.append(el('h2',{textContent:{text:'Texto',rect:o.hl?'Resaltado':'Tapado',image:'Imagen',ink:'Dibujo'}[o.type]}));
  if(o.type==='text'){
    const ta=el('textarea',{value:o.text,rows:3});live(ta,v=>o.text=v);
    const s=el('input',{type:'number',value:o.size,min:4,max:300,step:.5});live(s,v=>{if(+v>=4)o.size=Math.min(300,+v)});
    const f=select([['Helvetica','Helvetica / Arial'],['Times','Times'],['Courier','Courier']],o.font);f.onchange=()=>edit(()=>o.font=f.value);
    const tog=(k,l)=>{const b=el('button',{textContent:l,className:o[k]?'on':''});b.onclick=()=>edit(()=>obj()[k]=!obj()[k]);return b};
    box.append(field('Contenido',ta),el('div',{className:'row'},field('Fuente',f),field('Tamaño',s)),el('div',{className:'row'},tog('bold','Negrita'),tog('italic','Cursiva')));
  }
  if(o.color){const c=el('input',{type:'color',value:o.color});live(c,v=>o.color=v);box.append(field('Color',c))}
  if(o.type==='ink'){const w=el('input',{type:'range',min:.5,max:12,step:.5,value:o.width});live(w,v=>o.width=+v);box.append(field('Grosor',w))}
  const del=el('button',{textContent:'Eliminar'});del.onclick=removeObj;box.append(el('div',{className:'row'},del));
}
const removeObj=()=>obj()&&edit(()=>{page().objs=page().objs.filter(o=>o.id!==sel);sel=null});
function refresh(){
  if(!pages[cur])return;
  pageList();props();renderPage();drawObjects();
  $('#bUndo').disabled=!undo.length;$('#bRedo').disabled=!redo.length;
  $('#bUp').disabled=cur===0;$('#bDown').disabled=cur===pages.length-1;$('#bDel').disabled=pages.length<2;
}

/* ---------- páginas ---------- */
const move=d=>edit(()=>{[pages[cur],pages[cur+d]]=[pages[cur+d],pages[cur]];cur+=d});
$('#bUp').onclick=()=>move(-1);$('#bDown').onclick=()=>move(1);
$('#bDel').onclick=()=>pages.length>1&&edit(()=>{pages.splice(cur,1);cur=Math.min(cur,pages.length-1);sel=null});
$('#bDup').onclick=()=>edit(()=>{const p=page();pages.splice(cur+1,0,{...p,key:uid++,objs:p.objs.map(o=>({...o,id:uid++}))});cur++;sel=null});
$('#bRot').onclick=()=>edit(()=>{const p=page(),H=pageSize(p).h;for(const o of p.objs){const{x,y}=o;o.x=H-y;o.y=x;o.ang=(o.ang+90)%360;delete o.from}p.rot=(p.rot+90)%360;sel=null});
async function blankPdf(w,h){const d=await PDFDocument.create();d.addPage([w,h]);return new Uint8Array(await d.save())}
$('#bBlank').onclick=async()=>{const s=pageSize(page()),[n]=await addSource(await blankPdf(s.w,s.h));edit(()=>{pages.splice(cur+1,0,n);cur++;sel=null})};

/* ---------- generar el PDF ---------- */
const color=h=>rgb(...[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255));
const FONT={Helvetica:['Helvetica','HelveticaBold','HelveticaOblique','HelveticaBoldOblique'],Times:['TimesRoman','TimesRomanBold','TimesRomanItalic','TimesRomanBoldItalic'],Courier:['Courier','CourierBold','CourierOblique','CourierBoldOblique']};
async function buildPdf(list){
  const out=await PDFDocument.create(),libs=new Map(),fonts=new Map(),copied=new Map();
  for(const src of new Set(list.map(p=>p.src))){
    const lib=await PDFDocument.load(src.bytes);libs.set(src,lib);
    const idx=list.filter(p=>p.src===src).map(p=>p.i),pgs=await out.copyPages(lib,idx);
    copied.set(src,pgs);
  }
  const used=new Map();
  for(const p of list){
    const n=used.get(p.src)||0;used.set(p.src,n+1);
    const target=out.addPage(copied.get(p.src)[n]);target.setRotation(degrees(totalRot(p)));
    if(!p.objs.length)continue;
    const vp=(await p.src.proxy.getPage(p.i+1)).getViewport({scale:1,rotation:totalRot(p)});
    for(const o of p.objs){
      const at=(dx,dy)=>{const q=local(o.x,o.y,o.ang,dx,dy),[x,y]=vp.convertToPdfPoint(q.x,q.y);return{x,y}};
      const rotate=degrees(totalRot(p)-o.ang);
      if(o.type==='rect')target.drawRectangle({...at(0,o.h),width:o.w,height:o.h,rotate,color:color(o.color),...(o.hl?{opacity:.4,blendMode:BlendMode.Multiply}:{})});
      else if(o.type==='image')target.drawImage(await(o.url.startsWith('data:image/jpeg')?out.embedJpg(o.url):out.embedPng(o.url)),{...at(0,o.h),width:o.w,height:o.h,rotate});
      else if(o.type==='ink')for(let i=1;i<o.pts.length;i++)target.drawLine({start:at(...o.pts[i-1]),end:at(...o.pts[i]),thickness:o.width,color:color(o.color),lineCap:LineCapStyle.Round});
      else{
        const name=FONT[o.font][(o.bold?1:0)+(o.italic?2:0)];
        if(!fonts.has(name))fonts.set(name,await out.embedFont(StandardFonts[name]));
        const font=fonts.get(name),lines=o.text.replace(/\t/g,'    ').split('\n');
        for(let i=0;i<lines.length;i++){
          if(!lines[i])continue;
          try{target.drawText(lines[i],{...at(0,o.size*(.9+i*1.2)),size:o.size,font,color:color(o.color),rotate})}
          catch(e){ /* símbolos fuera de la fuente estándar: se insertan como imagen */
            const k=4,c=el('canvas'),x=c.getContext('2d'),css=`${o.italic?'italic ':''}${o.bold?700:400} ${o.size*k}px ${CSSFONT[o.font]}`;
            x.font=css;c.width=Math.ceil(x.measureText(lines[i]).width)+4;c.height=Math.ceil(o.size*k*1.3);x.font=css;x.fillStyle=o.color;x.fillText(lines[i],0,o.size*k);
            target.drawImage(await out.embedPng(c.toDataURL()),{...at(0,o.size*(.9+i*1.2)+o.size*.3),width:c.width/k,height:c.height/k,rotate});
          }
        }
      }
    }
  }
  return out.save();
}
async function save(filename,data){
  const blob=data instanceof Blob?data:new Blob([data]);
  if(window.claude){
    if(!downloads)return msg('Esta vista no permite descargar. Abre la página en claude.ai desde un navegador.');
    try{await downloads.save({filename,data:blob});dirty=false;msg('Guardado: '+filename)}
    catch(e){msg(e.code==='declined'?'Descarga cancelada.':'No se pudo guardar ('+(e.code||e.message)+').')}
  }else{const a=el('a',{href:URL.createObjectURL(blob),download:filename});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);dirty=false;msg('Descargado: '+filename)}
}
function parseRange(text){
  const out=[];
  for(const part of text.split(',')){const m=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!m)return null;const a=+m[1],b=+(m[2]||a);if(a<1||b<a||b>pages.length)return null;for(let i=a;i<=b;i++)out.push(pages[i-1])}
  return out;
}
async function zipOf(files){const z=new JSZip();for(const[n,d]of files)z.file(n,d);return z.generateAsync({type:'blob'})}
async function exportAs(v){
  const name=(v.name.trim()||'documento').replace(/[\\/:*?"<>|]/g,'-'),list=parseRange(v.range);
  if(!list)return msg(`Páginas no válidas. Usa algo como 1-3,5 (hay ${pages.length}).`);
  await busy('Preparando archivo…');
  try{
    let file,data;
    if(v.fmt==='pdf'){file=name+'.pdf';data=await buildPdf(list)}
    else if(v.fmt==='split'){const parts=[];for(let i=0;i<list.length;i++)parts.push([`${name}-${i+1}.pdf`,await buildPdf([list[i]])]);file=name+'.zip';data=await zipOf(parts)}
    else{
      const doc=await pdfjsLib.getDocument({data:await buildPdf(list),isEvalSupported:false}).promise,imgs=[];
      for(let i=1;i<=doc.numPages;i++){
        const pg=await doc.getPage(i),b=pg.getViewport({scale:1}),vp=pg.getViewport({scale:Math.min(2,4000/Math.max(b.width,b.height))}),c=el('canvas',{width:vp.width,height:vp.height});
        await pg.render({canvasContext:c.getContext('2d'),viewport:vp,background:'#fff'}).promise;
        imgs.push([`${name}-${i}.${v.fmt}`,await new Promise(r=>c.toBlob(r,v.fmt==='png'?'image/png':'image/jpeg',.92))]);
      }
      if(imgs.length===1)[file,data]=imgs[0];else{file=name+'.zip';data=await zipOf(imgs)}
    }
    await save(file,data);
  }catch(e){msg('No se pudo exportar. '+e.message)}finally{done()}
}
$('#bExport').onclick=()=>dialog('Exportar',[['name','Nombre del archivo','text',docName],['fmt','Formato','select','pdf',[['pdf','PDF'],['split','PDF separados, uno por página (ZIP)'],['png','Imágenes PNG'],['jpg','Imágenes JPG']]],['range','Páginas (por ejemplo 1-3,5)','text',pages.length>1?'1-'+pages.length:'1']],exportAs,'Exportar');

/* ---------- diálogo y teclado ---------- */
function dialog(title,fields,ok,okText,extra){
  const d=$('#dlg'),f=$('#dform'),inputs={};f.textContent='';f.append(el('h2',{textContent:title}));
  if(extra)f.append(extra);
  for(const[k,label,type,val,opts]of fields){const i=type==='select'?select(opts,val):el('input',{type,value:val});i.id='d_'+k;inputs[k]=i;f.append(field(label,i))}
  f.append(el('div',{className:'row'},el('button',{type:'submit',textContent:okText,className:'pri'}),el('button',{type:'button',textContent:'Cancelar',onclick:()=>d.close()})));
  f.onsubmit=e=>{e.preventDefault();const v={};for(const k in inputs)v[k]=inputs[k].value;d.close();ok(v)};
  d.showModal();
}
addEventListener('keydown',e=>{
  if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||$('#dlg').open)return;
  const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(mod&&k==='z'){e.preventDefault();$(e.shiftKey?'#bRedo':'#bUndo').click()}
  else if(mod&&k==='y'){e.preventDefault();$('#bRedo').click()}
  else if(k==='delete'||k==='backspace'){e.preventDefault();removeObj()}
  else if(k==='escape')setTool('select');
});
addEventListener('beforeunload',e=>{if(dirty)e.preventDefault()});

/* ---------- documento de ejemplo ---------- */
async function example(){
  if(!window.pdfjsLib||!PDFDocument)return msg('No se cargaron las librerías. Revisa tu conexión y recarga la página.');
  const d=await PDFDocument.create(),f=await d.embedFont(StandardFonts.Helvetica),b=await d.embedFont(StandardFonts.HelveticaBold);
  for(let n=1;n<=2;n++){const p=d.addPage([595,842]);
    p.drawRectangle({x:0,y:760,width:595,height:82,color:color('#e14016')});
    p.drawText(`Documento de ejemplo, página ${n}`,{x:48,y:793,size:22,font:b,color:rgb(1,1,1)});
    ['Usa «Corregir texto» y toca esta línea para cambiarla.','Con «Texto» puedes escribir en cualquier parte.','Con «Firma» puedes dibujar tu firma y colocarla.'].forEach((t,i)=>p.drawText(t,{x:48,y:700-i*28,size:14,font:f}));}
  pages=await addSource(new Uint8Array(await d.save()));docName='ejemplo';fit();refresh();
  msg('Este es un ejemplo. Abre tu PDF con «Abrir» o arrástralo aquí.');
}
setTool('select');example();
window.claude?.use('downloads').then(d=>downloads=d);
window.__app={build:()=>buildPdf(pages),open:openFiles,get pages(){return pages}};
})();
