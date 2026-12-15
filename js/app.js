(()=>{
const $=s=>document.querySelector(s);
const view=$('#view'),over=$('#over'),stage=$('#stage'),wrap=$('#wrap');
const FONTS={'Arial':'ArialMT','Helvetica':'Helvetica','Times New Roman':'TimesNewRomanPSMT','Georgia':'Georgia','Courier New':'CourierNewPSMT','Verdana':'Verdana','Impact':'Impact','Inter':'Inter-Regular','Space Grotesk':'SpaceGrotesk-Regular','Playfair Display':'PlayfairDisplay-Regular','Bebas Neue':'BebasNeue-Regular','Pacifico':'Pacifico-Regular'};
const BLEND={'normal':['Normal','source-over'],'multiply':['Multiplicar','multiply'],'screen':['Trama','screen'],'overlay':['Superponer','overlay'],'darken':['Oscurecer','darken'],'lighten':['Aclarar','lighten'],'color dodge':['Sobreexponer color','color-dodge'],'color burn':['Subexponer color','color-burn'],'hard light':['Luz fuerte','hard-light'],'soft light':['Luz suave','soft-light'],'difference':['Diferencia','difference'],'exclusion':['Exclusión','exclusion'],'hue':['Tono','hue'],'saturation':['Saturación','saturation'],'color':['Color','color'],'luminosity':['Luminosidad','luminosity'],'linear dodge':['Sobreexposición lineal','lighter']};
let doc,sel=null,tool='move',zoom=1,undo=[],redo=[],uid=1,dirty=false,crop=null,showOrig=false,downloads=null;

const msg=t=>{$('#msg').textContent=t};
/* indicador de tres puntos; espera un cuadro para que se pinte antes del trabajo pesado */
async function busy(text){$('#busyText').textContent=text;$('#busy').hidden=false;await new Promise(r=>setTimeout(r,60))}
const done=()=>{$('#busy').hidden=true};
setTimeout(()=>{$('#splash').classList.add('out');setTimeout(()=>$('#splash').remove(),300)},1100);
const mk=(w,h)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c};
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};

/* ---------- modelo ----------
   Cada capa guarda sus píxeles originales (canvas en l0,t0) y una transformación
   centrada en (ox,oy) que termina en (cx,cy). Nada se degrada hasta exportar. */
function node(o){
  const n=Object.assign({id:uid++,name:'Capa',hidden:false,opacity:1,blend:'normal',clip:false,children:null,canvas:null,mask:null,l0:0,t0:0,sx:1,sy:1,rot:0,text:null,src:null,open:true},o);
  const w=n.canvas?n.canvas.width:0,h=n.canvas?n.canvas.height:0;
  if(n.ox==null){n.ox=n.l0+w/2;n.oy=n.t0+h/2;n.cx=n.ox;n.cy=n.oy}
  if(n.blend==='pass through'&&!n.children)n.blend='normal';
  return n;
}
const matrix=n=>new DOMMatrix().translate(n.cx,n.cy).rotate(n.rot).scale(n.sx,n.sy).translate(-n.ox,-n.oy);
const isPlain=n=>n.rot===0&&n.sx===1&&n.sy===1;
function leaves(n,out=[]){if(n.children)n.children.forEach(c=>leaves(c,out));else out.push(n);return out}
const allLeaves=()=>doc.layers.flatMap(n=>leaves(n));
function find(id,list=doc.layers){for(let i=0;i<list.length;i++){const n=list[i];if(n.id===id)return{n,list,i};if(n.children){const r=find(id,n.children);if(r)return r}}return null}
const cur=()=>sel&&find(sel)?.n;
const cloneNode=n=>({...n,text:n.text&&{...n.text},children:n.children&&n.children.map(cloneNode)});
const snap=()=>({w:doc.w,h:doc.h,layers:doc.layers.map(cloneNode),sel});
function commit(prev=snap()){undo.push(prev);if(undo.length>40)undo.shift();redo=[];dirty=true}
function edit(fn){commit();fn();refresh()}
function restore(s){doc.w=s.w;doc.h=s.h;doc.layers=s.layers;sel=s.sel;crop=null;refresh()}
$('#bUndo').onclick=()=>{if(undo.length){redo.push(snap());restore(undo.pop())}};
$('#bRedo').onclick=()=>{if(redo.length){undo.push(snap());restore(redo.pop())}};

/* ---------- composición ---------- */
function paint(ctx,n,base){
  ctx.setTransform(base.multiply(matrix(n)));
  ctx.drawImage(n.canvas,n.l0,n.t0);
  ctx.setTransform(1,0,0,1,0,0);
}
function maskCanvas(n,W,H,base){
  const m=n.mask,c=mk(W,H),x=c.getContext('2d');
  const a=mk(m.canvas.width,m.canvas.height),ax=a.getContext('2d');
  ax.drawImage(m.canvas,0,0);
  const d=ax.getImageData(0,0,a.width,a.height);
  for(let i=0;i<d.data.length;i+=4){d.data[i+3]=d.data[i];}
  ax.putImageData(d,0,0);
  if(m.def===255){x.fillRect(0,0,W,H);x.setTransform(base.multiply(matrix(n)));x.clearRect(m.left,m.top,a.width,a.height)}
  else x.setTransform(base.multiply(matrix(n)));
  x.drawImage(a,m.left,m.top);
  return c;
}
const alphaCache=new WeakMap();
function cachedMask(n,W,H,base){
  const key=[W,H,base.a,base.d,n.cx,n.cy,n.sx,n.sy,n.rot].join();
  let c=alphaCache.get(n);
  if(!c||c.key!==key){c={key,img:maskCanvas(n,W,H,base)};alphaCache.set(n,c)}
  return c.img;
}
/* contenido de una capa o grupo a tamaño completo, sin opacidad ni fusión */
function solo(n,W,H,base){
  const c=mk(W,H),x=c.getContext('2d');
  if(n.children)drawList(x,n.children,W,H,base);else if(n.canvas)paint(x,n,base);
  if(n.mask){x.globalCompositeOperation='destination-in';x.drawImage(cachedMask(n,W,H,base),0,0)}
  return c;
}
const op=b=>(BLEND[b]||BLEND.normal)[1];
function drawList(ctx,list,W,H,base){
  for(let i=0;i<list.length;i++){
    const n=list[i];
    const clipped=[];while(list[i+1]?.clip){clipped.push(list[++i])}
    if(n.hidden)continue;
    const pass=n.children&&n.blend==='pass through'&&n.opacity===1&&!n.mask&&!clipped.length;
    if(pass){drawList(ctx,n.children,W,H,base);continue}
    ctx.save();ctx.globalAlpha=n.opacity;ctx.globalCompositeOperation=op(n.blend);
    if(!n.children&&!n.mask&&!clipped.length){if(n.canvas)paint(ctx,n,base)}
    else{
      const b=solo(n,W,H,base);
      const vis=clipped.filter(c=>!c.hidden);
      if(vis.length){
        const alpha=mk(W,H);alpha.getContext('2d').drawImage(b,0,0);
        const bx=b.getContext('2d');
        for(const c of vis){
          const t=mk(W,H),tx=t.getContext('2d');
          tx.drawImage(b,0,0);tx.globalAlpha=c.opacity;tx.globalCompositeOperation=op(c.blend);tx.drawImage(solo(c,W,H,base),0,0);
          tx.globalAlpha=1;tx.globalCompositeOperation='destination-in';tx.drawImage(alpha,0,0);
          bx.clearRect(0,0,W,H);bx.drawImage(t,0,0);
        }
      }
      ctx.drawImage(b,0,0);
    }
    ctx.restore();
  }
}
function composite(scale=1,bg){
  const c=mk(doc.w*scale,doc.h*scale),x=c.getContext('2d');
  drawList(x,doc.layers,c.width,c.height,new DOMMatrix().scale(c.width/doc.w,c.height/doc.h));
  if(bg){x.globalCompositeOperation='destination-over';x.fillStyle=bg;x.fillRect(0,0,c.width,c.height)}
  return c;
}

/* ---------- vista ---------- */
let pending=false;
function render(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;
  const k=Math.min(1,zoom*devicePixelRatio);
  const c=showOrig&&doc.original?doc.original:composite(k);
  view.width=c.width;view.height=c.height;view.getContext('2d').drawImage(c,0,0);
  wrap.style.width=doc.w*zoom+'px';wrap.style.height=doc.h*zoom+'px';
  drawOver();
})}
function corners(n){const m=matrix(n),w=n.canvas.width,h=n.canvas.height;return[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>m.transformPoint({x:n.l0+x,y:n.t0+y}))}
function handles(n){const p=corners(n),top={x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};
  let dx=top.x-n.cx,dy=top.y-n.cy;const d=Math.hypot(dx,dy)||1;
  return{p,top,rot:{x:top.x+dx/d*26/zoom,y:top.y+dy/d*26/zoom}}}
function drawOver(){
  const r=devicePixelRatio||1,pad=40;
  over.width=(doc.w*zoom+pad*2)*r;over.height=(doc.h*zoom+pad*2)*r;
  Object.assign(over.style,{left:-pad+'px',top:-pad+'px',width:doc.w*zoom+pad*2+'px',height:doc.h*zoom+pad*2+'px'});
  const x=over.getContext('2d');x.scale(r,r);x.translate(pad,pad);
  const acc=getComputedStyle(document.documentElement).getPropertyValue('--acc');
  x.strokeStyle=acc;x.fillStyle='#fff';x.lineWidth=1.5;
  if(tool==='crop'){
    if(crop){const c=crop;x.save();x.fillStyle='#0008';x.beginPath();x.rect(0,0,doc.w*zoom,doc.h*zoom);x.rect(c.x*zoom,c.y*zoom,c.w*zoom,c.h*zoom);x.fill('evenodd');x.restore();x.strokeRect(c.x*zoom,c.y*zoom,c.w*zoom,c.h*zoom)}
    return;
  }
  const n=cur();if(!n||n.children||!n.canvas||n.hidden||showOrig)return;
  const h=handles(n),P=q=>[q.x*zoom,q.y*zoom];
  x.beginPath();h.p.forEach((q,i)=>i?x.lineTo(...P(q)):x.moveTo(...P(q)));x.closePath();x.stroke();
  x.beginPath();x.moveTo(...P(h.top));x.lineTo(...P(h.rot));x.stroke();
  for(const q of h.p){x.beginPath();x.rect(q.x*zoom-5,q.y*zoom-5,10,10);x.fill();x.stroke()}
  x.beginPath();x.arc(...P(h.rot),6,0,7);x.fill();x.stroke();
}
function fit(){zoom=Math.min(1,(stage.clientWidth-60)/doc.w,(stage.clientHeight-60)/doc.h);zoom=Math.max(.02,zoom);render();status()}
const status=()=>{$('#dim').textContent=`${doc.w} × ${doc.h} px · ${Math.round(zoom*100)}%`};
const setZoom=z=>{zoom=Math.max(.02,Math.min(8,z));render();status()};
$('#bZi').onclick=()=>setZoom(zoom*1.25);$('#bZo').onclick=()=>setZoom(zoom/1.25);$('#bFit').onclick=fit;
stage.addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();setZoom(zoom*(e.deltaY<0?1.1:.9))}},{passive:false});
$('#bOrig').onclick=()=>{showOrig=!showOrig;$('#bOrig').classList.toggle('on',showOrig);render()};

/* ---------- puntero ---------- */
function pt(e){const r=wrap.getBoundingClientRect();return{x:(e.clientX-r.left)/zoom,y:(e.clientY-r.top)/zoom}}
const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)*zoom<12;
function hit(p){
  const list=allLeaves().reverse();
  for(const n of list){
    if(!n.canvas||n.hidden||ancestorsHidden(n.id))continue;
    const q=matrix(n).inverse().transformPoint(p),x=Math.floor(q.x-n.l0),y=Math.floor(q.y-n.t0);
    if(x<0||y<0||x>=n.canvas.width||y>=n.canvas.height)continue;
    if(n.canvas.getContext('2d').getImageData(x,y,1,1).data[3]>8)return n;
  }
}
function ancestorsHidden(id,list=doc.layers,h=false){for(const n of list){if(n.id===id)return h;if(n.children){const r=ancestorsHidden(id,n.children,h||n.hidden);if(r!==null)return r}}return null}
let drag=null;
over.onpointerdown=e=>{
  if(showOrig)return;over.setPointerCapture(e.pointerId);const p=pt(e);
  if(tool==='crop'){const cl=v=>({x:Math.max(0,Math.min(doc.w,v.x)),y:Math.max(0,Math.min(doc.h,v.y))});drag={type:'crop',a:cl(p),cl};crop=null;return}
  let n=cur(),type=null;
  if(n&&!n.children&&n.canvas&&!n.hidden){const h=handles(n);if(near(p,h.rot))type='rot';else if(h.p.some(q=>near(p,q)))type='scale'}
  if(!type){
    const t=hit(p);
    const inGroup=n&&n.children&&t&&leaves(n).includes(t);
    if(!inGroup){sel=t?t.id:null;n=t}
    if(n)type='move';
    panels();render();
  }
  if(type){drag={type,n,p,prev:snap(),moved:false,start:leaves(n).map(l=>[l,l.cx,l.cy]),sx:n.sx,sy:n.sy,rot:n.rot,d:Math.hypot(p.x-n.cx,p.y-n.cy),a:Math.atan2(p.y-n.cy,p.x-n.cx)}}
};
over.onpointermove=e=>{
  if(!drag)return;const p=pt(e);
  if(drag.type==='crop'){const b=drag.cl(p),a=drag.a;crop={x:Math.round(Math.min(a.x,b.x)),y:Math.round(Math.min(a.y,b.y)),w:Math.round(Math.abs(a.x-b.x)),h:Math.round(Math.abs(a.y-b.y))};$('#bCropOk').hidden=!(crop.w>1&&crop.h>1);drawOver();return}
  const n=drag.n;drag.moved=true;
  if(drag.type==='move')for(const[l,x,y]of drag.start){l.cx=Math.round(x-l.ox%1+p.x-drag.p.x)+l.ox%1;l.cy=Math.round(y-l.oy%1+p.y-drag.p.y)+l.oy%1}
  else if(drag.type==='scale'){const k=Math.max(.02,Math.hypot(p.x-n.cx,p.y-n.cy)/(drag.d||1));n.sx=drag.sx*k;n.sy=drag.sy*k}
  else{let r=drag.rot+(Math.atan2(p.y-n.cy,p.x-n.cx)-drag.a)*180/Math.PI;if(e.shiftKey)r=Math.round(r/15)*15;n.rot=r}
  render();
};
over.onpointerup=over.onpointercancel=()=>{if(drag&&drag.moved){commit(drag.prev);refresh()}drag=null};

/* ---------- paneles ---------- */
function thumb(n){const c=mk(60,60),x=c.getContext('2d');if(n.canvas){const k=Math.min(60/n.canvas.width,60/n.canvas.height);const w=n.canvas.width*k,h=n.canvas.height*k;x.drawImage(n.canvas,(60-w)/2,(60-h)/2,w,h)}return c}
function layerList(){
  const ul=$('#layers'),top=ul.scrollTop;ul.textContent='';
  const walk=(list,depth)=>{for(let i=list.length-1;i>=0;i--){const n=list[i];
    const li=el('li',{className:(n.id===sel?'sel':'')+(n.hidden?' off':''),tabIndex:0});li.style.paddingLeft=6+depth*14+'px';
    const eye=el('button',{textContent:n.hidden?'○':'●',title:n.hidden?'Mostrar':'Ocultar'});eye.setAttribute('aria-label',eye.title+' '+n.name);
    eye.onclick=e=>{e.stopPropagation();edit(()=>n.hidden=!n.hidden)};li.append(eye);
    if(n.children){const t=el('button',{textContent:n.open?'▾':'▸',title:'Abrir o cerrar grupo'});t.onclick=e=>{e.stopPropagation();n.open=!n.open;layerList()};li.append(t)}
    else li.append(thumb(n));
    const tag=n.text?'T · ':n.clip?'↳ ':'';
    li.append(el('span',{className:'nm',textContent:tag+n.name+(!n.canvas&&!n.children?' (no visible aquí)':'')}));
    li.onclick=()=>{sel=n.id;panels();drawOver()};li.onkeydown=e=>{if(e.key==='Enter')li.click()};
    ul.append(li);
    if(n.children&&n.open)walk(n.children,depth+1);
  }};
  walk(doc.layers,0);ul.scrollTop=top;
}
function field(label,input){return el('label',{className:'f'},label,input)}
function num(label,value,fn){const i=el('input',{type:'number',value:Math.round(value*10)/10});i.onchange=()=>{const v=parseFloat(i.value);if(isFinite(v))edit(()=>fn(v))};return field(label,i)}
function live(input,apply){let prev=null;input.oninput=()=>{prev??=snap();apply(input.value);render()};input.onchange=()=>{if(prev){commit(prev);prev=null;layerList()}}}
function select(opts,value){const s=el('select');for(const[v,t]of opts)s.append(el('option',{value:v,textContent:t}));s.value=value;return s}
function propsPanel(){
  const box=$('#props');box.textContent='';const n=cur();
  if(!n){box.append(el('h2',{textContent:'Propiedades'}),el('p',{className:'hint',textContent:'Toca una capa en la lista o en el lienzo para editarla.'}));return}
  box.append(el('h2',{textContent:n.children?'Grupo':n.text?'Texto':'Capa'}));
  const nm=el('input',{value:n.name});nm.onchange=()=>edit(()=>n.name=nm.value);box.append(field('Nombre',nm));
  const o=el('input',{type:'range',min:0,max:100,value:Math.round(n.opacity*100)});live(o,v=>n.opacity=v/100);
  const bl=Object.entries(BLEND).map(([k,v])=>[k,v[0]]);if(n.children)bl.unshift(['pass through','Pasar a través']);
  if(!bl.some(b=>b[0]===n.blend))bl.push([n.blend,n.blend+' (se ve como normal)']);
  const b=select(bl,n.blend);b.onchange=()=>edit(()=>n.blend=b.value);
  box.append(el('div',{className:'row'},field('Opacidad',o),field('Modo de fusión',b)));
  const cl=el('input',{type:'checkbox',checked:n.clip});cl.onchange=()=>edit(()=>n.clip=cl.checked);
  box.append(el('label',{className:'row'},cl,'Recortar con la capa de abajo'));
  if(n.children||!n.canvas)return;
  const c=corners(n),x=Math.min(...c.map(p=>p.x)),y=Math.min(...c.map(p=>p.y));
  box.append(el('div',{className:'row'},num('X',x,v=>n.cx+=v-x),num('Y',y,v=>n.cy+=v-y)),
    el('div',{className:'row'},num('Escala %',Math.abs(n.sx)*100,v=>{const k=Math.max(1,v)/100/Math.abs(n.sx);n.sx*=k;n.sy*=k}),num('Rotación °',n.rot,v=>n.rot=v)));
  const fh=el('button',{textContent:'Voltear horizontal'}),fv=el('button',{textContent:'Voltear vertical'});
  fh.onclick=()=>edit(()=>{n.sx*=-1;n.rot=-n.rot});fv.onclick=()=>edit(()=>{n.sy*=-1;n.rot=-n.rot});
  box.append(el('div',{className:'row'},fh,fv));
  if(n.text)textFields(box,n);
}
function textFields(box,n){
  const t=n.text,set=(k,v)=>{n.text={...n.text,[k]:v};renderText(n)};
  const ta=el('textarea',{value:t.text,rows:3});live(ta,v=>set('text',v));box.append(field('Contenido',ta));
  const names=Object.keys(FONTS);if(!names.includes(t.font))names.push(t.font);
  const f=select(names.map(v=>[v,v]),t.font);f.onchange=()=>{commit();set('font',f.value);document.fonts.load(`40px "${f.value}"`).finally(()=>{renderText(n);refresh()})};
  const s=el('input',{type:'number',value:Math.round(t.size),min:4,max:2000});live(s,v=>{if(+v>=4)set('size',Math.min(2000,+v))});
  const col=el('input',{type:'color',value:t.color});live(col,v=>set('color',v));
  const al=select([['left','Izquierda'],['center','Centro'],['right','Derecha']],t.align);al.onchange=()=>edit(()=>set('align',al.value));
  box.append(field('Fuente',f),el('div',{className:'row'},field('Tamaño',s),field('Color',col),field('Alineación',al)));
  const tog=(k,l)=>{const b=el('button',{textContent:l,className:t[k]?'on':''});b.onclick=()=>edit(()=>set(k,!n.text[k]));return b};
  box.append(el('div',{className:'row'},tog('bold','Negrita'),tog('italic','Cursiva')));
  if(n.src?.text)box.append(el('p',{className:'hint',textContent:'Al editar este texto del PSD se vuelve a dibujar con un solo estilo y la fuente disponible en tu navegador.'}));
}
function panels(){layerList();propsPanel();const f=sel&&find(sel);$('#bDel').disabled=$('#bDup').disabled=!f;$('#bUp').disabled=!f||f.i>=f.list.length-1;$('#bDown').disabled=!f||f.i<=0;$('#bUndo').disabled=!undo.length;$('#bRedo').disabled=!redo.length}
function refresh(){panels();render();status()}

/* ---------- texto ---------- */
function textMetrics(t){
  const lines=t.text.split('\n'),x=mk(1,1).getContext('2d');
  const font=`${t.italic?'italic ':''}${t.bold?700:400} ${t.size}px "${t.font}", sans-serif`;x.font=font;
  const pad=Math.ceil(t.size*.3),w=Math.ceil(Math.max(1,...lines.map(l=>x.measureText(l).width)))+pad*2,lh=t.size*1.2;
  return{lines,font,pad,w,lh,h:Math.ceil(lines.length*lh)+pad*2,base:pad+t.size*.92,ax:t.align==='left'?pad:t.align==='right'?w-pad:w/2};
}
function renderText(n){
  const m=textMetrics(n.text),c=mk(Math.min(m.w,8000),Math.min(m.h,8000)),x=c.getContext('2d');
  x.font=m.font;x.fillStyle=n.text.color;x.textAlign=n.text.align;
  m.lines.forEach((l,i)=>x.fillText(l,m.ax,m.base+i*m.lh));
  /* el borde superior queda fijo en el punto que marca la alineación */
  const k={left:0,center:.5,right:1}[n.text.align];
  const anchor=n.canvas?matrix(n).transformPoint({x:n.l0+n.canvas.width*k,y:n.t0}):{x:n.cx+(k-.5)*c.width,y:n.cy-c.height/2};
  const d=new DOMMatrix().rotate(n.rot).scale(n.sx,n.sy).transformPoint({x:c.width*(.5-k),y:c.height/2});
  n.canvas=c;n.ox=n.l0+c.width/2;n.oy=n.t0+c.height/2;n.cx=anchor.x+d.x;n.cy=anchor.y+d.y;n.mask=null;n.dirtyText=true;alphaCache.delete(n);
}

/* ---------- acciones de capas ---------- */
function insert(n){edit(()=>{const f=sel&&find(sel);if(f)f.list.splice(f.i+1,0,n);else doc.layers.push(n);sel=n.id});setTool('move')}
$('#bText').onclick=()=>{
  const n=node({name:'Texto',text:{text:'Tu texto aquí',font:'Inter',size:Math.max(12,Math.round(doc.w/14)),color:'#111111',bold:true,italic:false,align:'center'}});
  renderText(n);n.cx=doc.w/2;n.cy=doc.h/2;insert(n);
};
$('#bEmpty').onclick=()=>dialog('Capa de color',[['color','Color','color','#1464d8']],v=>{const c=mk(doc.w,doc.h),x=c.getContext('2d');x.fillStyle=v.color;x.fillRect(0,0,c.width,c.height);insert(node({name:'Color '+v.color,canvas:c}))},'Agregar');
async function toCanvas(file){const b=await createImageBitmap(file);if(b.width*b.height>40e6)throw new Error('La imagen supera los 40 megapíxeles.');const c=mk(b.width,b.height);c.getContext('2d').drawImage(b,0,0);return c}
async function addImage(file){
  try{const c=await toCanvas(file);const n=node({name:file.name.replace(/\.[^.]+$/,''),canvas:c});
    const k=Math.min(1,doc.w/c.width,doc.h/c.height);n.sx=n.sy=k;n.cx=doc.w/2;n.cy=doc.h/2;insert(n);msg('Imagen agregada.');
  }catch(e){msg('No se pudo leer esa imagen. '+e.message)}
}
$('#bImg').onclick=()=>$('#fImg').click();
$('#fImg').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)addImage(f)};
$('#bDel').onclick=()=>{const f=sel&&find(sel);if(f)edit(()=>{f.list.splice(f.i,1);sel=null})};
$('#bDup').onclick=()=>{const f=sel&&find(sel);if(!f)return;edit(()=>{const c=cloneNode(f.n);const re=n=>{n.id=uid++;n.children?.forEach(re)};re(c);c.name+=' copia';leaves(c).forEach(l=>{l.cx+=12;l.cy+=12});f.list.splice(f.i+1,0,c);sel=c.id})};
const reorder=d=>{const f=sel&&find(sel);if(!f||!f.list[f.i+d])return;edit(()=>{[f.list[f.i],f.list[f.i+d]]=[f.list[f.i+d],f.list[f.i]]})};
$('#bUp').onclick=()=>reorder(1);$('#bDown').onclick=()=>reorder(-1);

/* ---------- lienzo ---------- */
function setTool(t){tool=t;crop=null;$('#bCropOk').hidden=true;$('#tMove').classList.toggle('on',t==='move');$('#tCrop').classList.toggle('on',t==='crop');msg(t==='crop'?'Arrastra sobre el lienzo para marcar el recorte.':'');drawOver()}
$('#tMove').onclick=()=>setTool('move');$('#tCrop').onclick=()=>setTool('crop');
$('#bCropOk').onclick=()=>{const c=crop;if(!c||c.w<2||c.h<2)return;commit();for(const l of allLeaves()){l.cx-=c.x;l.cy-=c.y}doc.w=c.w;doc.h=c.h;setTool('move');panels();fit();msg('Lienzo recortado.')};
$('#bRot').onclick=()=>{commit();for(const l of allLeaves()){const{cx,cy}=l;l.cx=doc.h-cy;l.cy=cx;l.rot=(l.rot+90)%360}[doc.w,doc.h]=[doc.h,doc.w];panels();fit()};
$('#bSize').onclick=()=>dialog('Tamaño de imagen',[['w','Ancho en px (el alto se ajusta solo)','number',doc.w]],v=>{
  const W=Math.round(+v.w);if(!(W>=1&&W<=10000))return msg('Usa un ancho entre 1 y 10000 px.');
  const k=W/doc.w,H=Math.max(1,Math.round(doc.h*k));if(H>10000||W*H>40e6)return msg('Ese tamaño es demasiado grande.');
  commit();for(const l of allLeaves()){l.cx*=k;l.cy*=k;l.sx*=k;l.sy*=k}doc.w=W;doc.h=H;panels();fit();
},'Cambiar tamaño');

/* ---------- diálogo ---------- */
function dialog(title,fields,ok,okText,note){
  const d=$('#dlg'),f=$('#dform'),inputs={};f.textContent='';f.append(el('h2',{textContent:title}));
  if(note)f.append(el('p',{className:'hint',textContent:note}));
  for(const[k,label,type,val,opts]of fields){const i=type==='select'?select(opts,val):el('input',{type,value:val,id:'d_'+k});inputs[k]=i;f.append(field(label,i))}
  const no=el('button',{type:'button',textContent:'Cancelar',onclick:()=>d.close()}),yes=el('button',{type:'submit',textContent:okText,className:'pri'});
  f.append(el('div',{className:'row'},yes,no));
  f.onsubmit=e=>{e.preventDefault();const v={};for(const k in inputs)v[k]=inputs[k].value;d.close();ok(v)};
  d.showModal();
}
const guard=fn=>dirty?dialog('Hay cambios sin exportar',[],fn,'Descartar cambios'):fn();

/* ---------- abrir y crear ---------- */
function load(d,name){doc=d;doc.name=name;sel=null;undo=[];redo=[];dirty=false;showOrig=false;$('#bOrig').classList.remove('on');$('#bOrig').hidden=!d.original;setTool('move');panels();fit()}
const hex=c=>{if(!c)return'#000000';let v=c.r!=null?[c.r,c.g,c.b]:c.fr!=null?[c.fr*255,c.fg*255,c.fb*255]:c.k!=null?Array(3).fill(255-c.k):[0,0,0];return'#'+v.map(x=>Math.round(Math.max(0,Math.min(255,x))).toString(16).padStart(2,'0')).join('')};
function fromPsd(l){
  const n=node({name:l.name||'Capa',hidden:!!l.hidden,opacity:l.opacity??1,blend:l.blendMode||'normal',clip:!!l.clipping,canvas:l.children?null:(l.canvas&&l.canvas.width&&l.canvas.height?l.canvas:null),l0:l.left||0,t0:l.top||0,src:l,open:l.opened!==false});
  if(l.children)n.children=l.children.map(fromPsd);
  const m=l.mask;if(m&&!m.disabled&&m.canvas&&m.canvas.width&&m.canvas.height)n.mask={canvas:m.canvas,left:m.left||0,top:m.top||0,def:m.defaultColor??0};
  if(l.text&&n.canvas){
    const t=l.text,s=t.style||t.styleRuns?.[0]?.style||{},T=t.transform||[1,0,0,1,0,0];
    const ps=s.font?.name||'Arial',font=Object.keys(FONTS).find(k=>FONTS[k]===ps||ps.startsWith(k.replace(/ /g,'')))||'Arial';
    const j=t.paragraphStyle?.justification||t.paragraphStyleRuns?.[0]?.style?.justification||'left';
    n.text={text:t.text.replace(/\r\n?|\u0003/g,'\n'),font,size:(s.fontSize||32)*(Math.hypot(T[2],T[3])||1),color:hex(s.fillColor),bold:!!s.fauxBold||/bold/i.test(ps),italic:!!s.fauxItalic||/italic|oblique/i.test(ps),align:j.startsWith('center')?'center':j.startsWith('right')?'right':'left'};
  }
  return n;
}
async function openFile(file){
  await busy('Abriendo '+file.name+'…');
  const name=file.name.replace(/\.[^.]+$/,'');
  try{
    if(/\.ps[db]$/i.test(file.name)){
      if(!window.agPsd)throw new Error('No se cargó el lector de PSD. Revisa tu conexión y recarga la página.');
      const buf=await file.arrayBuffer();
      const head=agPsd.readPsd(buf,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});
      if(head.width*head.height>40e6)throw new Error('El documento supera los 40 megapíxeles.');
      const psd=agPsd.readPsd(buf,{skipThumbnail:true});
      const layers=(psd.children||[]).map(fromPsd);
      if(!layers.length&&psd.canvas)layers.push(node({name:'Fondo',canvas:psd.canvas}));
      load({w:psd.width,h:psd.height,layers,psd,original:psd.children&&psd.canvas||null},name);
      const all=allLeaves(),odd=all.some(n=>n.src?.effects||n.src?.adjustment);
      msg(`PSD abierto: ${all.length} capas.`+(odd?' Los efectos y ajustes no se dibujan aquí. Usa «Ver original» para comparar.':''));
    }else{
      const c=await toCanvas(file);
      load({w:c.width,h:c.height,layers:[node({name,canvas:c})]},name);msg('Imagen abierta. Puedes exportarla a otro formato.');
    }
  }catch(e){msg('No se pudo abrir el archivo. '+e.message)}finally{done()}
}
$('#bOpen').onclick=()=>$('#fOpen').click();
$('#fOpen').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)guard(()=>openFile(f))};
addEventListener('dragover',e=>{e.preventDefault();document.body.classList.add('drag')});
addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag')});
addEventListener('drop',e=>{e.preventDefault();document.body.classList.remove('drag');const f=e.dataTransfer.files[0];if(!f)return;/\.ps[db]$/i.test(f.name)?guard(()=>openFile(f)):addImage(f)});
$('#bNew').onclick=()=>guard(()=>dialog('Documento nuevo',[['w','Ancho en px','number',1080],['h','Alto en px','number',1080],['bg','Fondo','select','#ffffff',[['#ffffff','Blanco'],['#000000','Negro'],['','Transparente']]]],v=>{
  const w=Math.round(+v.w),h=Math.round(+v.h);if(!(w>0&&h>0&&w<=10000&&h<=10000&&w*h<=40e6))return msg('Ese tamaño no es válido.');
  const c=mk(w,h);if(v.bg){const x=c.getContext('2d');x.fillStyle=v.bg;x.fillRect(0,0,w,h)}
  load({w,h,layers:[node({name:'Fondo',canvas:c})]},'sin-titulo');
},'Crear'));

/* ---------- exportar ---------- */
function bake(source,left,top,M){
  const w=source.width,h=source.height,p=[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>M.transformPoint({x:left+x,y:top+y}));
  const x0=Math.floor(Math.min(...p.map(q=>q.x))+1e-6),y0=Math.floor(Math.min(...p.map(q=>q.y))+1e-6);
  const c=mk(Math.ceil(Math.max(...p.map(q=>q.x))-1e-6)-x0,Math.ceil(Math.max(...p.map(q=>q.y))-1e-6)-y0),x=c.getContext('2d');
  x.setTransform(new DOMMatrix().translate(-x0,-y0).multiply(M));x.drawImage(source,left,top);
  return{canvas:c,left:x0,top:y0,right:x0+c.width,bottom:y0+c.height};
}
function toPsd(n){
  const o={...(n.src||{})};
  for(const k of['canvas','imageData','children','left','top','right','bottom','mask','realMask','id'])delete o[k];
  Object.assign(o,{name:n.name,hidden:n.hidden,opacity:n.opacity,blendMode:n.blend,clipping:n.clip});
  if(n.children){o.opened=n.open;o.children=n.children.map(toPsd);if(n.mask)o.mask=n.src.mask;return o}
  if(!n.canvas)return o;
  const M=matrix(n),same=isPlain(n)&&n.cx===n.ox&&n.cy===n.oy;
  Object.assign(o,bake(n.canvas,n.l0,n.t0,M));
  if(n.mask){const b=bake(n.mask.canvas,n.mask.left,n.mask.top,M);o.mask={...n.src.mask,...b,defaultColor:n.mask.def}}
  if(!same)for(const k of['vectorMask','vectorOrigination','vectorFill','vectorStroke','placedLayer'])delete o[k];
  if(n.text&&n.dirtyText){
    const t=n.text,m=textMetrics(t),T=M.translate(n.l0+m.ax,n.t0+m.base);
    o.text={text:t.text.replace(/\n/g,'\r'),transform:[T.a,T.b,T.c,T.d,T.e,T.f],antiAlias:'smooth',
      style:{font:{name:FONTS[t.font]||t.font},fontSize:t.size,autoLeading:false,leading:t.size*1.2,fauxBold:t.bold,fauxItalic:t.italic,fillColor:{r:parseInt(t.color.slice(1,3),16),g:parseInt(t.color.slice(3,5),16),b:parseInt(t.color.slice(5),16)}},
      paragraphStyle:{justification:t.align}};
  }else if(o.text&&!same){
    const T=M.multiply(new DOMMatrix(o.text.transform||[1,0,0,1,0,0]));o.text={...o.text,transform:[T.a,T.b,T.c,T.d,T.e,T.f]};
  }
  return o;
}
function psdBlob(){
  const base=doc.psd?{...doc.psd}:{};delete base.imageData;
  if(base.imageResources){base.imageResources={...base.imageResources};delete base.imageResources.thumbnail}
  const psd={...base,width:doc.w,height:doc.h,channels:3,bitsPerChannel:8,colorMode:3,children:doc.layers.map(toPsd),canvas:composite()};
  return new Blob([agPsd.writePsd(psd,{generateThumbnail:true,invalidateTextLayers:allLeaves().some(n=>n.text),trimImageData:false})]);
}
async function save(filename,blob){
  if(window.claude){
    if(!downloads)return msg('Esta vista no permite descargar. Abre la página en claude.ai desde un navegador.');
    try{await downloads.save({filename,data:blob});dirty=false;msg('Guardado: '+filename)}
    catch(e){msg(e.code==='declined'?'Descarga cancelada.':'No se pudo guardar ('+(e.code||e.message)+').')}
  }else{const a=el('a',{href:URL.createObjectURL(blob),download:filename});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);dirty=false;msg('Descargado: '+filename)}
}
$('#bExport').onclick=()=>dialog('Exportar',[['name','Nombre del archivo','text',doc.name],['fmt','Formato','select','psd',[['psd','PSD (conserva las capas)'],['png','PNG (con transparencia)'],['jpg','JPG (fondo blanco)'],['webp','WebP']]],['scale','Tamaño (solo PNG, JPG y WebP)','select','1',[['0.5','50%'],['1','100%'],['2','200%']]],['q','Calidad JPG y WebP (1 a 100)','number',92]],async v=>{
  const name=(v.name.trim()||'diseno').replace(/[\\/:*?"<>|]/g,'-');await busy('Preparando archivo…');
  try{
    if(v.fmt==='psd'){if(!window.agPsd)throw new Error('No se cargó la librería PSD.');return await save(name+'.psd',psdBlob())}
    const k=+v.scale;if(doc.w*doc.h*k*k>60e6)throw new Error('Demasiado grande; elige un tamaño menor.');
    const mime={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[v.fmt];
    const blob=await new Promise(r=>composite(k,v.fmt==='jpg'?'#ffffff':null).toBlob(r,mime,Math.max(1,Math.min(100,+v.q||92))/100));
    if(!blob||blob.type!==mime)throw new Error('Tu navegador no puede crear este formato. Prueba PNG.');
    await save(name+'.'+v.fmt,blob);
  }catch(e){msg('No se pudo exportar. '+e.message)}finally{done()}
},'Exportar');

/* ---------- teclado ---------- */
addEventListener('keydown',e=>{
  if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||$('#dlg').open)return;
  const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(mod&&k==='z'){e.preventDefault();$(e.shiftKey?'#bRedo':'#bUndo').click()}
  else if(mod&&k==='y'){e.preventDefault();$('#bRedo').click()}
  else if(k==='delete'||k==='backspace'){e.preventDefault();$('#bDel').click()}
  else if(k==='escape')setTool('move');
  else if(k.startsWith('arrow')&&cur()){e.preventDefault();const s=e.shiftKey?10:1,[dx,dy]={arrowleft:[-s,0],arrowright:[s,0],arrowup:[0,-s],arrowdown:[0,s]}[k];edit(()=>leaves(cur()).forEach(l=>{l.cx+=dx;l.cy+=dy}))}
});
addEventListener('beforeunload',e=>{if(dirty)e.preventDefault()});

/* ---------- documento de ejemplo ---------- */
function example(){
  const W=1080,H=1350,layer=(name,draw,w,h,l,t)=>{const c=mk(w,h);draw(c.getContext('2d'));return node({name,canvas:c,l0:l,t0:t})};
  const txt=(name,o,cy)=>{const n=node({name,text:{font:'Space Grotesk',bold:true,italic:false,align:'center',...o}});renderText(n);n.cx=W/2;n.cy=cy;return n};
  load({w:W,h:H,layers:[
    layer('Fondo',x=>{x.fillStyle='#102a43';x.fillRect(0,0,W,H)},W,H,0,0),
    layer('Sol',x=>{x.fillStyle='#ffb000';x.beginPath();x.arc(300,300,300,0,7);x.fill()},600,600,240,210),
    layer('Montaña',x=>{x.fillStyle='#2f80ed';x.beginPath();x.moveTo(0,520);x.lineTo(420,60);x.lineTo(650,310);x.lineTo(800,160);x.lineTo(1080,520);x.fill()},W,520,0,520),
    txt('Título',{text:'EJEMPLO',size:150,color:'#ffffff'},1120),
    txt('Subtítulo',{text:'Toca un elemento para editarlo',size:42,color:'#bcd4f0',bold:false},1240)
  ]},'ejemplo');
}
example();
msg('Este es un documento de ejemplo. Abre tu PSD con «Abrir archivo» o arrástralo aquí.');
document.fonts?.load('700 40px "Space Grotesk"').then(()=>{if(doc.name==='ejemplo'&&!dirty){example();msg('Este es un documento de ejemplo. Abre tu PSD con «Abrir archivo» o arrástralo aquí.')}}).catch(()=>{});
addEventListener('resize',()=>drawOver());
new MutationObserver(()=>drawOver()).observe(document.documentElement,{attributes:true});
window.claude?.use('downloads').then(d=>downloads=d);
window.__psd={blob:psdBlob,open:openFile,get doc(){return doc}};
})();
