// The EVA scene uses metres, independent of the orbital camera's Earth radii. Its axes are the ride
// frame (x right, y away from Earth, z backward) and it is lit like the orbital view behind it: by the
// Sun and by a light probe of the Earth below, both passed in each frame (see earth.js).
function createEVA(renderer) {
  const T = THREE, V = T.Vector3, PI = Math.PI;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(38, 1, .025, 80);
  function material(color, metalness = 0, roughness = .54, extra = {}) {
    return new T.MeshStandardMaterial({color, metalness, roughness, ...extra});
  }
  function texture(w, h, draw, data) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const map = new T.CanvasTexture(c);
    if (!data) map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return map;
  }
  function attach(parent, obj, x, y, z) {
    obj.position.set(x,y,z); parent.add(obj); return obj;
  }
  function group(p,x=0,y=0,z=0) { return attach(p,new T.Group(),x,y,z); }
  function mesh(p, geo, mat, x,y,z) {
    const m = new T.Mesh(geo,mat);
    m.castShadow = m.receiveShadow = true;
    return attach(p,m,x,y,z);
  }
  const sphere = new T.SphereGeometry(1,48,32);
  function oval(p,m,x,y,z,w,h,d) {
    const a = mesh(p,sphere,m,x,y,z);
    a.scale.set(w,h,d); return a;
  }
  function box(p,m,x,y,z,w,h,d,r=0) {
    const n = r ? 8 : 1;
    const g = new T.BoxGeometry(w,h,d,n,n,n);
    if (r) {
      r = Math.min(r,w*.49,h*.49,d*.49);
      const pos=g.attributes.position, norm=g.attributes.normal;
      const max=new V(w/2-r,h/2-r,d/2-r), min=max.clone().negate();
      for(let i=0;i<pos.count;i++) {
        const point=new V().fromBufferAttribute(pos,i);
        const core=point.clone().clamp(min,max);
        const dir=point.sub(core).normalize();
        core.addScaledVector(dir,r);
        pos.setXYZ(i,...core); norm.setXYZ(i,...dir);
      }
    }
    return mesh(p,g,m,x,y,z);
  }
  function drum(p,m,x,y,z,r,h,axis='y',top=r) {
    const a=mesh(p,new T.CylinderGeometry(top,r,h,40),m,x,y,z);
    if(axis==='x') a.rotation.z=-PI/2;
    if(axis==='z') a.rotation.x=PI/2;
    return a;
  }
  function tube(p,m,r,...points) {
    const curve=new T.CatmullRomCurve3(points.map(a=>new V(...a)));
    return mesh(p,new T.TubeGeometry(curve,32,r,10,false),m,0,0,0);
  }
  function decal(p,str,x,y,z,w,h,ink='#172133',bg='#dae0df') {
    const map=texture(512,128,(c,W,H)=>{
      c.fillStyle=bg; c.fillRect(0,0,W,H); c.fillStyle=ink;
      c.font='900 98px Arial'; c.textAlign='center'; c.fillText(str,W/2,99,470);
    });
    return mesh(p,new T.PlaneGeometry(w,h),material(0xffffff,0,.6,{map}),x,y,z);
  }
  // Metals are pure metals, coloured by their reflectance; everything else is dielectric.
  const alloy=material(0xc3c9d1,1,.34), steel=material(0xd5d9dd,1,.2);
  const carbon=material(0x101826,0,.36), rubber=material(0x141923,0,.7);
  const white=material(0xe8e9e1,0,.29), orange=material(0xff4911,0,.34);
  const brass=material(0xffd98a,1,.3);
  // LEDs and lamp lenses: faint next to sunlight, bright once the exposure opens up in Earth's shadow.
  const light=material(0x0b0d0f,0,.25,{emissive:0xe2f6ff,emissiveIntensity:.05});
  const weave=texture(256,256,c=>{
    for(let y=0;y<256;y++) for(let x=0;x<256;x++) {
      const b= Math.round(155+55*Math.random()+30*Math.sin(x*2+y));
      c.fillStyle='rgb('+[b,b,b]+')'; c.fillRect(x,y,1,1);
    }
  },true);
  weave.wrapS=weave.wrapT=T.RepeatWrapping; weave.repeat.set(4,2);
  const fabric=new T.MeshPhysicalMaterial({color:0xeae9e1,roughness:.8,sheen:.6,sheenRoughness:.5,sheenColor:0xffffff,bumpMap:weave,bumpScale:.00065});
  // Pressurised textile sleeves with uneven gathers at each joint.
  function sleeve(p,y,h,r1,r2,depth=1) {
    const g=new T.CylinderGeometry(r1,r2,h,48,60), a=g.attributes.position;
    for(let i=0;i<a.count;i++){
      const x=a.getX(i),z=a.getZ(i),t=a.getY(i)/h+.5,u=Math.atan2(z,x);
      const f=t*36+1.6*Math.sin(u*2+t*9)+.55*Math.sin(5*u-t*7);
      const swell=1+Math.sin(PI*t)*(.075+.041*Math.sin(f)+.018*Math.cos(f*2.3)+.023*Math.sin(3*u+5*t));
      a.setXYZ(i,x*swell,a.getY(i),z*swell*depth);
    }
    g.computeVertexNormals();
    return mesh(p,g,fabric,0,y,0);
  }

  const pilot=group(scene), torso=group(pilot,0,.91,0);
  const head=group(torso,0,.775,0), arms=[], elbows=[], legs=[], knees=[];
  // Hard upper torso, portable life support and bearing rings.
  box(torso,carbon,0,.31,-.222,.51,.72,.25,.06);
  box(torso,white,0,.325,-.274,.48,.7,.24,.052);
  box(torso,alloy,0,.27,-.405,.41,.45,.035,.013);
  for(let i=0;i<9;i++) box(torso,carbon,0,.15+i*.026,-.426,.34,.012,.01);
  box(torso,orange,0,.54,-.4,.47,.046,.023);
  decal(torso,'E V A   /   07',0,.61,-.401,.32,.064).rotation.y=PI;
  for(const s of [-1,1]){
    box(torso,carbon,s*.202,.29,-.428,.026,.421,.025,.006);
    for(let i=0;i<3;i++) box(torso,i===0?light:brass,s*.13,.45-i*.023,-.429,.057,.012,.008);
    tube(torso,steel,.013,[s*.177,.493,.114],[s*.21,.565,.011],[s*.196,.584,-.167],[s*.14,.65,-.21]);
    box(torso,carbon,s*.193,.376,.149,.034,.212,.028,.011);
    box(torso,brass,s*.192,.342,.173,.031,.034,.014,.005);
  }
  drum(torso,carbon,-.18,.755,-.29,.008,.23);
  for(const s of [-1,1]) drum(torso,alloy,s*.13,-.08,-.27,.052,.09,'y',.026); // the jetpack's main nozzles, pointing at the feet
  box(torso,fabric,0,.03,0,.425,.264,.345,.10);
  sleeve(torso,.23,.35,.235,.197,.79);
  box(torso,white,0,.407,0,.485,.34,.374,.115);
  for(const [y,r,h,m] of [[.115,.225,.065,rubber],[.142,.228,.012,alloy],[.538,.217,.048,carbon],[.569,.222,.023,steel],[.589,.205,.024,orange]]) {
    drum(torso,m,0,y,0,r,h).scale.z = y<.3?.82:1;
  }
  box(torso,carbon,0,.37,.19,.347,.216,.081,.026);
  box(torso,white,0,.378,.214,.327,.201,.065,.019);
  box(torso,rubber,0,.394,.249,.27,.108,.016,.006);
  decal(torso,'E V A   /   07',-.016,.412,.258,.212,.044,'#daeeff','#101b26');
  for(let i=0;i<6;i++) box(torso,i<3?light:alloy,-.101+i*.035,.367,.259,.024,.009,.005);
  for(let i=0;i<4;i++) drum(torso,[orange,steel,steel,carbon][i],-.104+i*.07,.305,.253,.017,.022,'z');
  // Visor with a curved gold-coated reflection and a dark upper sunshade.
  oval(head,white,0,0,0,.232,.244,.232);
  oval(head,rubber,0,.003,.057,.229,.216,.211);
  oval(head,brass,0,.004,.072,.222,.201,.205);
  const glass=new T.MeshPhysicalMaterial({color:new T.Color().setRGB(1,.766,.336,T.LinearSRGBColorSpace),metalness:1,roughness:.05,clearcoat:1,clearcoatRoughness:.02});
  oval(head,glass,0,.005,.084,.215,.191,.203);
  for(const s of [-1,1]){
    for(const [x,r,m] of [[.214,.092,carbon],[.228,.079,white],[.243,.054,alloy],[.25,.032,rubber]])
      drum(head,m,s*x,0,.003,r,.021,'x');
    box(head,white,s*.178,.128,.119,.07,.066,.104,.018);
    box(head,carbon,s*.178,.128,.174,.062,.052,.02,.008);
    drum(head,light,s*.178,.128,.187,.017,.01,'z');
    // Waist fittings and umbilicals.
    drum(torso,carbon,s*.133,.18,.157,.048,.049,'z');
    drum(torso,s>0?orange:alloy,s*.133,.18,.187,.037,.031,'z');
    tube(torso,s===1?rubber:alloy,.019,[s*.133,.18,.196],[s*.15,.124,.252],[s*.253,.047,.12],[s*.254,.1,-.15],[s*.21,.18,-.245]);
    const arm=group(torso,s*.273,.442,0); arms.push(arm);
    oval(arm,fabric,0,-.027,0,.122,.145,.135);
    drum(arm,rubber,s*.104,-.023,0,.074,.025,'x');
    drum(arm,brass,s*.12,-.023,0,.061,.01,'x');
    drum(arm,carbon,s*.126,-.023,0,.055,.01,'x');
    tube(arm,white,.005,[s*.133,-.057,.032],[s*.133,.008,0],[s*.133,-.057,-.032]);
    drum(arm,orange,s*.135,-.022,-.02,.013,.007,'x');
    sleeve(arm,-.18,.235,.106,.087);
    drum(arm,orange,0,-.111,0,.115,.048);
    drum(arm,carbon,0,-.148,0,.11,.015);
    box(arm,carbon,0,-.035,.119,.085,.067,.012,.005);
    decal(arm,'07',0,-.035,.127,.068,.049,'#fff','#192335');
    drum(arm,rubber,0,-.295,0,.093,.05);
    const fore=group(arm,0,-.302,0); fore.rotation.x=-.36; elbows.push(fore);
    sleeve(fore,-.125,.232,.088,.075);
    box(fore,white,0,-.123,.076,.125,.14,.048,.022);
    box(fore,carbon,0,-.121,.102,.093,.094,.009,.004);
    for(let i=0;i<3;i++)box(fore,i===0?light:alloy,-.007,-.095-.021*i,.108,.059-.01*i,.009,.005);
    for(const [y,m] of [[-.23,carbon],[-.251,steel],[-.27,orange]]) drum(fore,m,0,y,0,.081,.022);
    oval(fore,fabric,0,-.334,0,.071,.086,.063);
    for(let i=0;i<4;i++){
      oval(fore,i===3?rubber:white,s*.01,-.411+.009*Math.abs(i-1),-.049+.031*i,.025,.061,.018).rotation.z=-s*.27;
    }
    oval(fore,white,-s*.044,-.35,.052,.029,.058,.028).rotation.z=-s*.5;
    const leg=group(pilot,s*.128,.9,0); legs.push(leg);
    sleeve(leg,-.19,.405,.118,.099,1.08);
    box(leg,fabric,0,-.23,.102,.175,.191,.068,.027);
    box(leg,alloy,0,-.179,.136,.164,.029,.013);
    drum(leg,carbon,0,-.39,0,.11,.079);
    const shin=group(leg,0,-.39,0); knees.push(shin);
    sleeve(shin,-.206,.327,.101,.09);
    box(shin,white,0,-.022,.098,.182,.164,.076,.037);
    box(shin,alloy,0,-.026,.138,.136,.089,.019,.009);
    for(let j=0;j<3;j++)box(shin,carbon,0,-.002-.021*j,.148,.09,.006,.005);
    box(leg,rubber,s*.094,-.228,.024,.05,.16,.139,.021);
    box(leg,fabric,s*.12,-.228,.024,.044,.148,.134,.017);
    box(leg,orange,s*.14,-.192,.024,.011,.026,.115);
    for(const [y,m] of [[-.262,orange],[-.297,rubber],[-.326,alloy]]) drum(shin,m,0,y,0,.103,.031);
    const boot=group(shin,0,-.395,.04); boot.rotation.set(-.02,s*.16,s*.119);
    box(boot,rubber,0,-.073,.029,.215,.074,.352,.026);
    box(boot,fabric,0,.002,.019,.211,.141,.324,.049);
    box(boot,carbon,0,-.023,.146,.202,.09,.101,.029);
    for(let i=0;i<3;i++) box(boot,alloy,0,.052-i*.018,.098+i*.023,.15,.016,.021,.006);
  }
  // Satellite bus, thermal blankets, articulated photovoltaic wings and telemetry.
  const bus=group(scene), wings=[];
  const foilMap=texture(512,512,(c,w,h)=>{
    c.fillStyle='#aaa'; c.fillRect(0,0,w,h);
    for(let i=0;i<9500;i++){
      const x=Math.random()*w,y=Math.random()*h;
      c.fillStyle=Math.random()<.5?'#fff6':'#0006';
      c.beginPath(); c.moveTo(x,y); c.lineTo(x+Math.random()*42-21,y+Math.random()*42-21);
      c.lineTo(x+Math.random()*20,y+Math.random()*20); c.fill();
    }
  },true);
  // Gold-coloured multilayer insulation: aluminised Kapton, crinkled.
  const foil=material(0xf0c27a,1,.24,{bumpMap:foilMap,bumpScale:.023});
  // Near-black solar cells with silver fingers on a white substrate, under cover glass.
  const cellMap=texture(1024,1024,(c,w,h)=>{
    c.fillStyle='#9aa0a6'; c.fillRect(0,0,w,h);
    for(let x=0;x<w;x+=64) for(let y=0;y<h;y+=128) {
      c.fillStyle='hsl('+(226+Math.random()*8)+',45%,'+(9+Math.random()*3)+'%)';
      c.beginPath(); c.roundRect(x+1,y+1,62,126,2); c.fill();
      c.fillStyle='#aab4c044';
      for(let j=4;j<64;j+=4)c.fillRect(x+j,y+2,1,124);
      c.fillStyle='#c9cdd2'; c.fillRect(x,y+64,64,2);
    }
  });
  const cells=new T.MeshPhysicalMaterial({map:cellMap,roughness:.5,clearcoat:1,clearcoatRoughness:.03});
  box(bus,carbon,0,-.51,0,2.18,.93,1.65,.072);
  box(bus,foil,0,-.53,0,2.21,.79,1.67,.048);
  box(bus,alloy,0,-.083,0,2.29,.11,1.74,.027);
  const plate=material(0x586373,0,.5);
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
    box(bus,plate,.743*i,-.016,.56*j,.735,.031,.55,.01);
    for(const s of [-1,1])for(const t of [-1,1])
      drum(bus,steel,.743*i+s*.333,.002,.56*j+t*.234,.013,.009);
  }
  drum(bus,carbon,0,.004,0,.537,.024);
  drum(bus,alloy,0,.017,0,.507,.011);
  drum(bus,plate,0,.024,0,.45,.009);
  for(let i=0;i<24;i++){
    const a=i*PI/12;
    box(bus,i%3?steel:orange,.478*Math.sin(a),.026,.478*Math.cos(a),.063,.007,.038).rotation.y=a;
  }
  // The grab rail you catch to arrive, all round so that it is there from every side (RAIL in flight.js).
  mesh(bus,new T.TorusGeometry(RAIL[0],.017,10,72),orange,0,.026+RAIL[1],0).rotation.x=PI/2;
  for(let i=0;i<8;i++){ const a=(i+.5)*PI/4; drum(bus,steel,RAIL[0]*Math.sin(a),.02+RAIL[1]/2,RAIL[0]*Math.cos(a),.011,RAIL[1]); }
  box(bus,carbon,0,-.38,.858,1.03,.47,.1,.029);
  box(bus,alloy,0,-.37,.912,.952,.402,.024,.01);
  decal(bus,'SJ  /  07',0,-.36,.927,.78,.229,'#d6dee3','#152030');
  for(const s of [-1,1]){
    for(const j of [-1,1]){
      box(bus,carbon,s*.76,.005,j*.349,.371,.014,.092,.006);
      for(let n=0;n<12;n++)
        box(bus,alloy,s*(.614+n*.027),.014,j*.349,.01,.014,.078);
    }
    box(bus,carbon,s*.746,.004,0,.329,.014,.398,.006);
    box(bus,alloy,s*.746,.019,0,.301,.019,.36,.006);
    decal(bus,'CAUTION',s*.746,.032,.076,.223,.072,'#181c20','#ffac28').rotation.x=-PI/2;
    for(let j=0;j<5;j++) box(bus,carbon,s*.746,.032,-.117+j*.023,.195,.009,.011);
    tube(bus,brass,.01,[s*.885,.022,.151],[s*.969,.051,.189],[s*1.041,.053,.304],[s*1.05,.005,.439]);
    for(const x of [.57,1.05]) box(bus,steel,s*x,-.512,.846,.051,.83,.052,.009);
    for(let i=0;i<9;i++) box(bus,carbon,s*.808,-.251-i*.051,.846,.33,.025,.04);
    tube(bus,orange,.023,[s*.681,0,.75],[s*.715,.091,.75],[s*1.018,.091,.75],[s*1.05,0,.75]);
    tube(bus,steel,.021,[s*1.11,-.51,.63],[s*1.2,-.36,.761],[s*1.25,-.13,.562],[s*1.24,-.17,.1],[s*1.48,-.28,0]);
    drum(bus,steel,s*1.45,-.285,0,.081,.8,'x');
    for(let i=0;i<6;i++)drum(bus,i===2?brass:carbon,s*(1.18+.064*i),-.285,0,.163,.046,'x');
    const wing=group(bus,s*1.64,-.285,0);
    wing.name='wing'; wings.push(wing); // turned to the Sun every frame (track)
    for(let i=0;i<4;i++){
      const x=s*(.99+i*2.02);
      box(wing,alloy,x,0,0,1.99,.055,1.85);
      box(wing,cells,x,.032,0,1.941,.019,1.794);
      for(const z of [-.91,0,.91])box(wing,brass,x,.047,z,1.99,.018,.018);
      for(const z of [-.68,.68])box(wing,carbon,x-s*.99,0,z,.16,.085,.077);
    }
    const mast=group(bus,s*.925,0,-.61);
    box(mast,white,0,.075,0,.274,.146,.26,.024);
    for(let j=0;j<4;j++)box(mast,carbon,0,.032+j*.024,.132,.19,.012,.012);
    drum(mast,steel,0,.256,0,.04,.228);
    if(s===1){
      drum(mast,carbon,0,.58,0,.012,.58);
      drum(mast,brass,0,.81,0,.021,.09);
      drum(mast,light,0,.87,0,.017,.031);
    } else {
      const dish=group(mast,0,.453,0);
      dish.rotation.set(.83,0,.87);
      const profile=Array.from({length:20},(_,i)=>new T.Vector2(i*.018,.00034*i*i));
      const shell=mesh(dish,new T.LatheGeometry(profile,64),white,0,0,0);
      shell.material.side=T.DoubleSide;
      mesh(dish,new T.TorusGeometry(.342,.009,8,64),steel,0,.124,0).rotation.x=PI/2;
      for(let i=0;i<3;i++){
        const a=i*2*PI/3;
        tube(dish,carbon,.006,[.314*Math.cos(a),.11,.314*Math.sin(a)],[0,.315,0]);
      }
      drum(dish,brass,0,.32,0,.043,.094);
    }
  }
  // Space junk: a torn, buckled piece of hull with its insulation hanging off, instead of a whole satellite.
  // ponytail: one wreck for every piece, and far bigger than most real fragments (about 10 cm), so you can stand on it
  const scrap=group(bus); scrap.name='scrap';
  const burnt=material(0x8a7f74,1,.5,{bumpMap:foilMap,bumpScale:.05,side:T.DoubleSide}), torn=material(0xf0c27a,1,.3,{bumpMap:foilMap,bumpScale:.05,side:T.DoubleSide}), rust=material(0x7a3d1e,.3,.85,{side:T.DoubleSide});
  function shard(r,buckle,seed,flat=0){ // a jagged plate r metres across its middle, level out to flat metres so boots have somewhere to stand
    const rings=new T.RingGeometry(.001,1,72,14), a=rings.attributes.position;
    for(let i=0;i<a.count;i++){
      const x=a.getX(i), z=a.getY(i), u=Math.atan2(z,x), q=Math.hypot(x,z);
      const saw=Math.abs((u*11/(2*PI)+seed+20)%1-.5)*2, rim=r*(.8+.2*Math.sin(u*2+seed)+.16*Math.sin(u*5+seed*3)+.3*(saw-.5)*q**4), d=q*rim;
      const w=Math.max(0,d-flat)/r, y=buckle*w*(Math.sin(u*3+seed)+.6*Math.sin(u*7+seed*2+d*3)+.35*Math.sin(d*9+u*4));
      a.setXYZ(i,Math.cos(u)*d,y,Math.sin(u)*d);
    }
    rings.computeVertexNormals(); return rings;
  }
  mesh(scrap,shard(1.75,.5,1.3,.7),burnt,0,.012,0); mesh(scrap,shard(1.6,.7,4.1,.5),torn,.1,-.09,.05); mesh(scrap,shard(1.1,.8,2.2),rust,-.35,-.3,.2);
  for(const [x,z,l,ax,az] of [[-.9,.5,1.7,.5,1.1],[.8,-.6,2.1,-.7,-.9],[.5,.9,1.3,1.2,.3]]) { const b=box(scrap,alloy,x,-.3,z,.09,l,.09); b.rotation.set(ax,0,az); }
  drum(scrap,burnt,-.2,-.5,-.2,.34,.8,'x',.27).rotation.y=.5; // a crushed tank
  tube(scrap,rubber,.018,[.9,-.05,.4],[1.5,.2,.7],[1.9,-.1,.4],[2.3,.25,.9]); tube(scrap,orange,.014,[-1,-.05,-.4],[-1.5,-.35,-.8],[-1.7,.1,-1.3],[-2.3,-.1,-1.2]);
  tube(scrap,brass,.012,[.2,-.1,-1.2],[.3,.25,-1.7],[-.1,.1,-2.1],[.2,-.3,-2.4]);
  const wreck=(b,junk)=>{ for(const c of b.children) if(c.name!=='mate') c.visible=(c.name==='scrap')===junk; };
  // Parts that never move against each other are merged, one mesh per material under each animated joint: about 370
  // meshes become about 60, each drawn twice a frame (shadow and colour), which is what kept phones under 20 fps.
  const joints=new Set([pilot,torso,head,...arms,...elbows,...legs,...knees,bus,scrap,...wings]);
  for(const j of joints){
    const parts=new Map(), m=new T.Matrix4(), inv=new T.Matrix4();
    j.updateWorldMatrix(true,true); inv.copy(j.matrixWorld).invert();
    j.traverse(o=>{
      if(!o.isMesh||o.parent===null)return;
      for(let p=o.parent;p!==j;p=p.parent)if(joints.has(p))return; // belongs to a joint further down
      m.multiplyMatrices(inv,o.matrixWorld); if(m.determinant()<=0)return; // a mirrored part would turn inside out
      const g=o.geometry.clone(); // mixing indexed and plain geometry makes mergeGeometries return null: that material is left as is
      for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);
      if(!g.attributes.uv)return;
      g.applyMatrix4(m); parts.has(o.material)||parts.set(o.material,[]); parts.get(o.material).push([o,g]);
    });
    for(const [mat,list] of parts){
      if(list.length<2)continue;
      const merged=mergeGeometries(list.map(x=>x[1]));
      if(!merged)continue;
      for(const [o] of list)o.removeFromParent();
      mesh(j,merged,mat,0,0,0);
    }
  }
  const busB=bus.clone(); busB.visible=false; scene.add(busB); // the satellite being jumped to
  // Other players riding the same satellite, standing round the deck. Cloned before the lamps and decorations go on,
  // so they wear a plain suit and stand still. ponytail: three spots, more riders share them; add spots if crowds form.
  const mates=[[1.3,.4,2.4],[-1.25,.55,-2.2],[.2,-1.35,.3]].map(([x,z,yaw])=>{ const m=pilot.clone(); m.position.set(x,.026,z); m.rotation.y=yaw; m.name='mate'; m.visible=false; bus.add(m); return m; });
  // Other satellites the game points out: a stand-in with a bigger body than this one, so that it still reads as a
  // satellite at the smallest size it is drawn at (body, deck and tilted wings), instanced.
  // ponytail: one shape for every satellite; real ones differ (Starlink is a flat panel with one wing)
  // Decorations the player picks (render.setDeco). Bulbs and neon are drawn as the eye sees a small light, not exposed
  // with the scene: a bright core in a soft halo, visible by day and night alike. Two small lights cast their colour on
  // the suit, which shows once the exposure opens up at night; they stay in the scene at zero when unused, so switching
  // decorations never recompiles the materials. Added after the merge above, so they stay separate and can be hidden.
  const haloTex=(()=>{
    const c=document.createElement('canvas'); c.width=c.height=64; const x=c.getContext('2d'), g=x.createRadialGradient(32,32,0,32,32,32);
    for(const [k,a] of [[0,1],[.15,.95],[.35,.3],[1,0]]) g.addColorStop(k,`rgba(255,255,255,${a})`);
    x.fillStyle=g; x.fillRect(0,0,64,64); return new T.CanvasTexture(c);
  })();
  const BULB=[0xff3b30,0xffcc00,0x34c759,0x0a84ff,0xff9f0a,0xffffff], twinkle=[], decos={string:[],tree:[]};
  function bulbs(kind,parent,points){
    const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(points.flat(),3)), base=new Float32Array(points.length*3), c=new T.Color();
    points.forEach((_,i)=>c.setHex(BULB[i%BULB.length]).toArray(base,i*3));
    g.setAttribute('color',new T.BufferAttribute(base.slice(),3));
    const pts=new T.Points(g,display(new T.PointsMaterial({size:.15,map:haloTex,vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),1.6));
    pts.userData={base,blink:kind==='tree'}; pts.frustumCulled=false; pts.visible=false; parent.add(pts); twinkle.push(pts); decos[kind].push(pts);
  }
  // A ring of bulbs round the torso and backpack (which sits behind it, toward -z), at height y.
  const round=(n,y,tilt=0,grow=0)=>Array.from({length:n},(_,i)=>{const a=i/n*2*PI; return [(.32+grow)*Math.cos(a),y+tilt*Math.sin(a)-.025*Math.abs(Math.sin(a*4)),-.13+(.33+grow)*Math.sin(a)];});
  // String lights: two sagging loops round the chest and the backpack.
  bulbs('string',torso,[...round(28,.3,.05),...round(28,.5,-.04)]);
  // Christmas tree: lights wound round the astronaut as round a tree, from the neck down, then down each leg.
  bulbs('tree',torso,Array.from({length:60},(_,i)=>{const u=i/60,a=u*PI*8,g=.03*u; return [(.3+g)*Math.cos(a),.62-u*.66,-.13+(.33+g)*Math.sin(a)];}));
  [-1,1].forEach((s,i)=>{
    const coil=(r,y0,y1,n,turns)=>Array.from({length:n},(_,k)=>{const u=k/n,a=u*turns*2*PI+s; return [r*Math.cos(a),y0+(y1-y0)*u,r*Math.sin(a)];});
    bulbs('tree',legs[i],coil(.125,-.03,-.37,12,2)); bulbs('tree',knees[i],coil(.11,-.03,-.34,12,2));
  });
  const glow=[attach(torso,new T.PointLight(0xffd9a8,0,1.6,2),0,.35,.4),attach(torso,new T.PointLight(0xffd9a8,0,1.6,2),0,.45,-.6)];
  // Neon: glowing tubes down the outside of each limb, the backpack's edges and round the helmet ring, so the
  // astronaut's outline shows on the night side. Each tube rides the joint it is on, inside a wider faint glow.
  const neonMat=display(new T.MeshBasicMaterial(),2), neonGlow=display(new T.MeshBasicMaterial({transparent:true,opacity:.3,depthWrite:false,blending:T.AdditiveBlending}));
  const neon=[], UP=new V(0,1,0);
  function strip(p,a,b){
    const A=new V(...a), B=new V(...b);
    for(const [r,m] of [[.009,neonMat],[.024,neonGlow]]){
      const t=new T.Mesh(new T.CylinderGeometry(r,r,A.distanceTo(B),10),m);
      t.position.copy(A).add(B).multiplyScalar(.5); t.quaternion.setFromUnitVectors(UP,B.clone().sub(A).normalize());
      t.visible=false; p.add(t); neon.push(t);
    }
  }
  [-1,1].forEach((s,i)=>{
    strip(arms[i],[s*.13,-.02,0],[s*.12,-.29,0]); strip(elbows[i],[s*.09,-.03,0],[s*.08,-.286,0]); // upper arm, forearm
    strip(legs[i],[s*.175,-.05,0],[s*.175,-.36,0]); strip(knees[i],[s*.13,-.03,0],[s*.12,-.33,.02]); // thigh, shin
    strip(torso,[s*.265,0,-.3],[s*.265,.66,-.3]); // backpack edges
  });
  for(const [r,m] of [[.009,neonMat],[.024,neonGlow]]){ const ring=new T.Mesh(new T.TorusGeometry(.215,r,10,48),m); ring.rotation.x=PI/2; ring.position.y=.6; ring.visible=false; torso.add(ring); neon.push(ring); }
  const NEON={'neon-blue':0x19e6ff,'neon-pink':0xff2bd6,'neon-green':0x39ff6a}, GLOW_LIGHT=.02; // GLOW_LIGHT: the suit lights' intensity
  // Jetpack exhaust: gas spreads fast in vacuum, so each jet is a short faint cone. main: the two nozzles, which swivel; the small
  // ones round the shoulders each push one way, and fire when that push helps the turn being made (userData: its torque).
  // You look through more glowing gas at the middle of a jet than at its edge, so it fades out toward its outline.
  const gas=new T.ShaderMaterial({vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,uniforms:{uShown:unexposed.uniform},
    vertexShader:'varying vec3 vC,vN,vP; void main(){ vC=color; vN=normalMatrix*normal; vec4 p=modelViewMatrix*vec4(position,1.); vP=p.xyz; gl_Position=projectionMatrix*p; }',
    fragmentShader:'uniform float uShown; varying vec3 vC,vN,vP; void main(){ float f=abs(dot(normalize(vN),normalize(vP))); gl_FragColor=vec4(vC*vC*uShown*1.6*f*f,1.); }'});
  function jet(x,y,z,dir,len,push=dir){ // push: the way a pair of splayed jets blows taken together
    const g=new T.CylinderGeometry(len*.3,.02,len,20,6,true).translate(0,len/2,0), y0=g.attributes.position, c=[];
    for(let i=0;i<y0.count;i++){ const f=(1-y0.getY(i)/len)**3; c.push(.55*f,.75*f,f); }
    g.setAttribute('color',new T.Float32BufferAttribute(c,3));
    const m=new T.Mesh(g,gas), core=new T.Mesh(g,gas); core.scale.set(.35,.6,.35); m.add(core); // hottest down the middle
    m.quaternion.setFromUnitVectors(UP,new V(...dir)); m.visible=false;
    m.userData.dir=new V(...push); m.userData.torque=new V(x,y-.14,z).cross(new V(...dir).negate()).normalize(); return attach(torso,m,x,y,z); // about the waist
  }
  const jets={main:[],turn:[]};
  for(const s of [-1,1]){ jets.main.push(jet(s*.13,-.12,-.27,[0,-1,0],1.5)); for(const [x,y,z,dir,push] of [[.2,.62,-.41,[0,0,-1]],[.2,.55,.19,[s*.7,0,.7],[0,0,1]],[.26,.6,-.28,[s,0,0]],[.2,.68,-.3,[0,1,0]],[.2,-.02,-.3,[s*.7,-.7,0],[0,-1,0]]]) jets.turn.push(jet(s*x,y,z,dir,.5,push)); }
  const flame=attach(torso,new T.PointLight(0x9fc4ff,0,3,2),0,-.75,-.42); // the exhaust lights the legs it streams past
  const fire=(j,f,t)=>{ j.visible=f>.03; j.scale.setScalar(Math.max(.01,f*(.93+.07*Math.sin(t*71)))); };
  const MAXI=256, icons=[[foil,4.4,3.1,3.6,-1.65],[alloy,4.6,.2,3.8,-.1],[cells,19.6,.1,3.4,0]].map(([m,w,h,d,y])=>{ // the wings turn about their boom, so theirs is centred
    const im=new T.InstancedMesh(new T.BoxGeometry(w,h,d).translate(0,y,0),m,MAXI);
    im.instanceColor=new T.InstancedBufferAttribute(new Float32Array(MAXI*3).fill(1),3);
    im.count=0; im.frustumCulled=false; scene.add(im); return im;
  });
  // Junk from afar: the same torn shapes, tumbling, as nothing is left to steer it.
  const bits=[[shard(5.5,2.6,1.3),burnt],[shard(4.2,3.4,4.1).translate(.6,-.7,.4),torn]].map(([g,m])=>{
    const im=new T.InstancedMesh(g,m,MAXI); im.instanceColor=new T.InstancedBufferAttribute(new Float32Array(MAXI*3).fill(1),3); im.count=0; im.frustumCulled=false; scene.add(im); return im; });
  let junkA=false, junkB=false;
  const spin=(q,id,t)=>q.multiply(tq.setFromAxisAngle(size.set(Math.sin(id),Math.cos(id*1.7),Math.sin(id*2.3)+.3).normalize(),t*(.25+.5*((id*.618)%1))+id));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  // The Sun (irradiance PI, so a white surface facing it has radiance 1, as in the orbital view).
  const sun=attach(scene,new T.DirectionalLight(0xffffff,PI),0,6,0);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-3,right:3,top:3,bottom:-3,near:.1,far:12});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.004; sun.shadow.bias=-.0002;
  // The camera that follows you carries a small lamp of its own, brighter in the dark, so you never lose sight of yourself.
  const follow=attach(scene,new T.DirectionalLight(0xdfe9ff,0),0,1,0);
  // Helmet lamps, one each side of the helmet as on NASA's suit (its LED helmet lights). Off, they are a glow that only
  // shows once the exposure opens up in Earth's shadow; switched on (light.lamp) they light what they point at. In
  // vacuum nothing scatters the light, so there is no visible beam: only the lit patch, with black shadows.
  const LAMP_OFF=.15, LAMP_ON=3, lamps=[];
  for(const s of [-1,1]){
    const lamp=attach(head,new T.SpotLight(0xfff1dc,LAMP_OFF,9,.6,.5,2),s*.178,.128,.19);
    lamp.target=attach(head,new T.Object3D(),s*.12,-1.8,2); lamps.push(lamp); // about 40° down: a pool around the feet
  }
  let turn=0, tilt=0, previous=0, landing=-9;
  // face: which way the astronaut faces on the deck (yaw, PI is ahead).
  let face=PI;
  let orbit=0, elevation=.18, zoom=1, drag=null;
  const screen=document.querySelector('#screen');
  screen.addEventListener('pointerdown',e=>{
    if(e.target.closest('input,select,button,a,label,textarea'))return; // controls keep their taps; anywhere else turns the view
    drag=e; screen.setPointerCapture(e.pointerId);
  });
  screen.addEventListener('pointermove',e=>{
    if(drag?.pointerId!==e.pointerId)return;
    orbit-=(e.clientX-drag.clientX)*.008;
    elevation=T.MathUtils.clamp(elevation+(e.clientY-drag.clientY)*.005,-.12,1.1);
    drag=e;
  });
  screen.addEventListener('lostpointercapture',()=>drag=null);
  screen.addEventListener('wheel',e=>{
    if(!document.querySelector('#setup').hidden)return;
    zoom=T.MathUtils.clamp(zoom*Math.exp(e.deltaY*.001),.6,1.8);
  });
  screen.addEventListener('dblclick',e=>{
    if(e.target===screen){orbit=0;elevation=.18;zoom=1;}
  });
  // Jumps: flight.js works out the whole hop, from gravity, thrust, spin and the forces on your limbs. Here it is only
  // drawn: attitude, joints and both satellites come from it, and the jets show the push and torque it used.
  const Y=new V(0,1,0);
  const upright=new T.Quaternion(), m4=new T.Matrix4(), tq=new T.Quaternion(), at=new V(), size=new V(), shade=new T.Color();
  const smooth=(a,b,x)=>{const u=T.MathUtils.clamp((x-a)/(b-a),0,1);return u*u*(3-2*u);};
  const body=new T.Quaternion(), pull=new V(), lag=new V(); // pull, lag: how far the engine leaves the view behind
  const stood=new V(), rocked=new T.Quaternion(), LEVEL=new T.Quaternion(); let touch=false, lift=0, floor=.045;
  let kick=0, bump=0, lastT=0, bank=0, bankTo=0, lastYaw=0, pose=Array(14).fill(0);
  // A far satellite is drawn nearer and smaller on the same line of sight, which looks the same, and never less
  // than MIN radians across: at hundreds of kilometres a real one is far below a pixel.
  const NEAR=60, MIN=.06, SPAN=19.6;
  function far(p,out){ // p: position in this frame, metres; sets out to where to draw it, returns the scale
    const d=Math.max(out.copy(p).sub(cam.position).length(),1e-6), n=Math.min(1,NEAR/d);
    out.multiplyScalar(n).add(cam.position);
    return Math.max(1,MIN*d/SPAN)*n;
  }
  // light: {sun: unit vector in this frame, color: sunlight reaching it, env: light probe}.
  // background(cam) draws the orbital view behind, once cam is placed.
  // jump: null or {free: whether you are clear of both satellites, q: attitude,
  // joints, look (head), noz (each main nozzle's push): see flight.js, c: from the feet's middle to the centre of mass, at: where that is, jet, trim: the small jets' turning torque and push, body axes, knock: how hard you hit something, m/s, a, b: where the satellites left and aimed for are, push: the engine's, m/s²,
  // still: keep the view steady, tilt: how the satellite you left, or once you have caught it (caught) the next one, has turned}.
  // others: [{p, q, lit: 0-1}], satellites to draw as models. Positions are in this frame, metres from the deck.
  // deck: the heading of the satellite you stand on (or left), in this frame; jump.qb: the one you jump to.
  // Solar arrays turn about their boom (the satellite's x axis) to face the Sun as squarely as that one axis allows.
  const sl=new V(), X=new V(1,0,0), qw=new T.Quaternion(), pw=new V(), BOOM=new V(0,-1.65,0);
  const track=(q,sunDir)=>{ sl.copy(sunDir).applyQuaternion(qw.copy(q).invert()); return Math.atan2(sl.z,sl.y); };
  const steer=(b,sunDir)=>{ const a=track(b.quaternion,sunDir); for(const c of b.children) if(c.name==='wing') c.rotation.x=a; };
  const Q29=new T.Quaternion().setFromAxisAngle(Y,.29);
  function render(t,menu,yaw,pitch,dist,jump,light,background,others=[],deck=null) {
    for(const p of twinkle) if(p.visible){
      const c=p.geometry.attributes.color, a=c.array, b=p.userData.base;
      for(let i=0;i<a.length;i+=3){
        // String lights twinkle softly; tree lights blink, changing pattern every 4 s: alternate, chase, all flash.
        let k=.35+.65*Math.max(0,Math.sin(t*2.3+i*1.7));
        if(p.userData.blink){const m=Math.floor(t/4)%3, n=i/3, s=Math.floor(t*(m===1?5:1.6)); k=(m===0?(n+s)%2===0:m===1?(n+s)%3===0:s%2===0)?1:.06;}
        a[i]=b[i]*k; a[i+1]=b[i+1]*k; a[i+2]=b[i+2]*k;
      }
      c.needsUpdate=true;
    }
    for(const l of glow) l.intensity=(l.userData.on||0)*GLOW_LIGHT*(.85+.15*Math.sin(t*3.1));
    const a=innerWidth/innerHeight, narrow=a<.92, air=!!jump;
    if(previous && !jump) landing=t;
    if(jump&&touch&&!jump.air&&!jump.still) bump=.4; if(jump&&jump.knock>.4&&!jump.still) bump=Math.max(bump,Math.min(1,jump.knock/4)); touch=!!jump&&jump.air; // the hands catch the rail
    const started=previous; previous=!!jump;
    const breath=Math.sin(t*1.64);
    const dt=Math.min(Math.max(t-lastT,0),.1); lastT=t;
    // At rest the body takes the posture it drifts to in weightlessness: arms floating up in front, knees a little bent.
    torso.position.y=.91+.004*breath; torso.rotation.x=.036+.008*breath;
    head.rotation.set(-.055+.032*Math.cos(t*.76),.22*Math.sin(t*.52)-.13,0);
    arms.forEach((arm,i)=>{
      const s=i?1:-1;
      arm.rotation.set(-.515+.046*Math.sin(t*.9+i*PI),0,s*(.215+.018*breath)); elbows[i].rotation.x=-.36;
      legs[i].rotation.set(-.164,0,s*.119); knees[i].rotation.x=.215;
    });
    // In a jump, take-off and touchdown included, every joint is where the physics puts it; then they ease into standing.
    if(air){ torso.position.y=.91; torso.rotation.x=0; pose=[...jump.joints,...jump.look]; }
    const held=air?1:1-smooth(0,.7,t-landing);
    if(held) [0,1].forEach(i=>{ const s=i?1:-1, o=i*6, m=(r,k,v)=>{r[k]+=(v-r[k])*held;}; m(arms[i].rotation,'x',pose[o]); m(arms[i].rotation,'z',s*pose[o+1]); m(elbows[i].rotation,'x',pose[o+2]); m(legs[i].rotation,'x',pose[o+3]); m(legs[i].rotation,'z',s*pose[o+4]); m(knees[i].rotation,'x',pose[o+5]); });
    if(held){ head.rotation.x+=(pose[12]-head.rotation.x)*held; head.rotation.y+=(pose[13]-head.rotation.y)*held; }
    if(menu) face=PI;
    else if(started&&!jump) face=Math.atan2(at.set(0,0,1).applyQuaternion(body).x,at.z); // stand the way you came down
    upright.setFromAxisAngle(Y,menu?-.38:face);
    pilot.quaternion.copy(upright); pilot.position.set(0,.026,0); if(held&&!air&&!menu){ pilot.quaternion.slerp(body,held); pilot.position.lerp(stood,held); }
    let bankAim=0; pull.set(0,0,0);
    if(air){
      body.copy(jump.q); pilot.quaternion.copy(body); pilot.position.copy(jump.at).sub(jump.c); stood.copy(pilot.position); if(!lift) lift=t; pilot.position.y+=.026*(1-smooth(0,.4,t-lift)); // it turns about the centre of mass
      if(!jump.still){
        // The view banks into its turns, and is on a loose spring: the engine pulls
        // you away from it, as far as the frame allows, and braking throws you back at it.
        const d=yaw-lastYaw; if(dt) bankAim=T.MathUtils.clamp((d-2*PI*Math.round(d/(2*PI)))/dt*.4,-.5,.5);
        const g=jump.push.length(); pull.copy(jump.push).multiplyScalar(-Math.min(2.6,1.5*a)*(g/(g+30))/(g||1)); pull.y*=.35; // less room up and down, between the panels
      }
    }
    lastYaw=yaw;
    // Eased twice, so the view starts and stops moving gently.
    const ease=1-Math.exp(-4.5*dt); bankTo+=(bankAim-bankTo)*ease; bank+=(bankTo-bank)*ease; lag.lerp(pull,1-Math.exp(-3*dt));
    if(!air) lift=0;
    if(menu){ bank=bankTo=0; lag.set(0,0,0); }
    const thrust=air?jump.push.length():0;
    jets.main.forEach((j,i)=>{ if(thrust>.3) j.quaternion.setFromUnitVectors(UP,at.fromArray(jump.noz[i]).normalize().negate()); fire(j,thrust>.3?.45+thrust/75:0,t); });
    flame.intensity=thrust>.3?(1.2+thrust/40)*(.9+.1*Math.sin(t*53))*unexposed.uniform.value:0;
    for(const j of jets.turn) fire(j,air?T.MathUtils.clamp(Math.max(1.4*jump.jet.dot(j.userData.torque)/150-.2,-.6*jump.trim.dot(j.userData.dir)),0,1):0,t);
    busB.visible=!!jump;
    turn=menu?orbit+.045*Math.sin(t*.32):yaw;
    // In the ride view the orbital camera copies this one's direction and field of view.
    floor+=((jump&&jump.free?-.7:.045)-floor)*(1-Math.exp(-6*dt)); // in open space the camera may go below you
    tilt=menu?elevation+.015*Math.cos(t*.41):Math.max(floor,pitch);
    const radius=menu?zoom*(narrow?5.75:4.87):Math.max(2.2,Math.min(8.9,5*Math.sqrt(dist/.045)));
    const focus=new V(0,menu?(narrow?1.30:.89):1.47,0).add(lag);
    // The view widens with the time-lapse, as speed does to a lens, shakes with the engine and jolts when you land.
    const go=jump&&!jump.still; kick+=((go&&jump.air?1.35*Math.log2(Math.max(1,jump.rate))+Math.min(5,thrust*.05):0)-kick)*(1-Math.exp(-2.2*dt)); bump*=Math.exp(-7*dt);
    cam.fov=menu?38:50+kick; cam.aspect=a; cam.clearViewOffset();
    if(menu&&!narrow) cam.setViewOffset(innerWidth,innerHeight,-innerWidth*.137,0,innerWidth,innerHeight);
    cam.position.set(Math.sin(turn)*Math.cos(tilt),Math.sin(tilt),Math.cos(turn)*Math.cos(tilt)).multiplyScalar(radius).add(focus);
    cam.lookAt(focus);
    if(!menu&&pitch<floor) cam.rotateX(floor-pitch); // looking up: the camera stays above the deck and tilts past the astronaut
    cam.rotateZ(bank);
    if(!menu&&(go||bump>.01)){ const k=go?.0028*Math.min(1,thrust/60):0, n=(a,b)=>Math.sin(t*a)+.6*Math.sin(t*b+1.3); cam.rotateX(k*n(61,97)-.022*bump*Math.sin(bump*9)); cam.rotateY(k*n(53,89)); cam.rotateZ(k*.7*n(47,71)); }
    cam.updateMatrixWorld();
    background(cam);
    if(deck) bus.quaternion.copy(deck).multiply(Q29); else bus.rotation.set(0,-.36,0);
    bus.position.set(0,0,0); bus.scale.setScalar(1);
    // A satellite you push or grab turns about its own centre, below the deck; it takes the last of that out once you stand.
    const tip=b=>{ b.quaternion.premultiply(rocked); b.position.add(at.set(0,DEEP,0).applyQuaternion(rocked).multiplyScalar(b.scale.y)); b.position.y-=DEEP*b.scale.y; };
    if(jump) rocked.copy(jump.tilt); else if(held&&!menu){ rocked.slerp(LEVEL,1-held); tip(bus); }
    if(jump){
      bus.scale.setScalar(far(jump.a,bus.position)); if(!jump.caught) tip(bus);
      busB.quaternion.copy(jump.qb).multiply(Q29); busB.scale.setScalar(far(jump.b,busB.position)); if(jump.caught) tip(busB);
    }
    steer(bus,light.sun); if(jump) steer(busB,light.sun);
    wreck(bus,junkA); if(jump){ wreck(busB,junkB); if(junkB) busB.quaternion.multiply(tq.setFromAxisAngle(X,3*smooth(15,400,jump.b.length()))); } // it is caught level: tumbling stops as you arrive
    let ni=0, nj=0;
    for(let i=0;i<Math.min(others.length,MAXI);i++){
      const o=others[i], s=far(o.p,at);
      // The Sun here is the astronaut's sunlight: dim a model in Earth's shadow only while the astronaut is in sunlight.
      shade.setScalar(Math.max(o.lit,1-light.color.g,.1));
      if(o.junk){
        spin(qw.copy(o.q),o.id%1000,t); m4.compose(at,qw,size.setScalar(s));
        for(const im of bits){ im.setMatrixAt(nj,m4); im.setColorAt(nj,shade); } nj++; continue;
      }
      m4.compose(at,o.q,size.setScalar(s));
      icons[0].setMatrixAt(ni,m4); icons[1].setMatrixAt(ni,m4);
      pw.copy(BOOM).applyQuaternion(o.q).multiplyScalar(s).add(at);
      const a=track(o.q,light.sun); icons[2].setMatrixAt(ni,m4.compose(pw,qw.copy(o.q).multiply(tq.setFromAxisAngle(X,a)),size));
      for(const im of icons) im.setColorAt(ni,shade); ni++;
    }
    icons.forEach(im=>im.count=ni); bits.forEach(im=>im.count=nj);
    for(const im of [...icons,...bits]){ im.instanceMatrix.needsUpdate=true; im.instanceColor.needsUpdate=true; }
    for(const l of lamps) l.intensity=light.lamp?LAMP_ON:LAMP_OFF;
    sun.position.copy(light.sun).multiplyScalar(6);
    sun.color.copy(light.color);
    follow.position.set(.5,.8,.6).applyQuaternion(cam.quaternion); follow.intensity=menu?0:(.12+.75*(1-smooth(0,.12,light.color.g)))*Math.min(1,unexposed.uniform.value);
    scene.environment=light.env;
    renderer.autoClear=false;
    renderer.clearDepth();
    renderer.render(scene,cam);
    renderer.autoClear=true;
  }
  render.face=()=>face; render.cam=cam;
  render.warm=env=>{ scene.environment=env; return renderer.compileAsync(scene,cam); }; // build every shader ahead of the first frame
  render.setJunk=(a,b)=>{ junkA=a; junkB=b; }; // whether what you stand on, and what you jump to, is junk
  render.setCrew=n=>mates.forEach((m,i)=>m.visible=i<n);
  render.setSuit=hex=>fabric.color.set(hex); // the soft suit; the hard torso and helmet stay white
  render.setDeco=kind=>{
    for(const [k,list] of Object.entries(decos)) for(const o of list) o.visible=k===kind;
    for(const m of neon) m.visible=kind in NEON;
    if(kind in NEON){ neonMat.color.setHex(NEON[kind]); neonGlow.color.setHex(NEON[kind]); }
    for(const l of glow){ l.userData.on=kind in NEON?1:kind?.5:0; l.color.setHex(kind in NEON?NEON[kind]:0xffd9a8); }
  };
  return render;
}
