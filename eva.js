// The EVA scene uses metres, independent of the orbital camera's Earth radii. Its axes are the ride
// frame (x right, y away from Earth, z backward) and it is lit like the orbital view behind it: by the
// Sun and by a light probe of the Earth below, both passed in each frame (see earth.js).
// The glow round an astronaut, here and on the map's markers: hot at the middle, with no visible edge.
const GLOW = 0xffd591;
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64,64,0,64,64,64);
  for (let r = 0; r <= 10; r++) { const v = Math.round(255*(1-r/10)**1.6); g.addColorStop(r/10, `rgb(${v},${v},${v})`); } // grey, not alpha: sRGB has the steps to fade out smoothly in the dark
  x.fillStyle = g; x.fillRect(0,0,128,128);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; return map;
}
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

  const pilot=group(scene), torso=group(pilot,0,.91,0), pelvis=group(pilot,0,.9,0);
  const head=group(torso,0,.775,0), arms=[], elbows=[], legs=[], knees=[], wrists=[], boots=[], fingers=[], thumbs=[];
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
  for(const s of [-1,1]){ tube(torso,steel,.016,[s*.2,.42,-.3],[s*.34,.44,-.26],[s*.36,.54,-.13]); drum(torso,alloy,s*.36,.58,-.12,.024,.09,'y',.05); } // and those at the shoulders, which blow ahead to brake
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
    const wrist=group(fore,0,-.27,0); wrists.push(wrist);
    oval(wrist,fabric,0,-.064,0,.071,.086,.063);
    const knuckles=group(wrist,0,-.103,0); fingers.push(knuckles);
    for(let i=0;i<4;i++){
      const z=-.049+.031*i;
      oval(knuckles,white,s*.01,-.035+.005*Math.abs(i-1),z,.024,.045,.018).rotation.z=-s*.27;
      oval(knuckles,rubber,-s*.008,-.067+.005*Math.abs(i-1),z,.032,.018,.017).rotation.z=-s*.6;
    }
    const thumb=group(wrist,-s*.044,-.08,.052); thumbs.push(thumb);
    oval(thumb,white,0,0,0,.029,.058,.028).rotation.z=-s*.5;
    const leg=group(pelvis,s*.128,0,0); legs.push(leg);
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
    const boot=group(shin,0,-.395,.04); boots.push(boot); boot.rotation.set(-.02,s*.16,s*.119);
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
  // Keep the original component transforms before batching the intact spacecraft.
  const splitBus = bus.clone(), debris = group(scene), fragments = [];
  debris.visible = false;
  const sparks=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({
    color:0xffdaa0,transparent:true,depthWrite:false,blending:T.AdditiveBlending
  }),180);
  sparks.frustumCulled=false;
  debris.add(sparks);
  const specks=[], tracer=new T.Object3D();
  let splitWing = 0;
  function prepareFragments(){
    splitBus.updateMatrixWorld(true);
    let seed=816;
    const rand=()=> (seed=seed*16807%2147483647)/2147483647;
    const direction=()=>new V(rand()-.5,rand()-.5,rand()-.5).normalize();
    for(let i=0;i<sparks.count;i++){
      const v=direction().multiplyScalar(4+rand()*35);
      v.x+=7;
      specks.push(v);
    }
    for(const part of splitBus.children){
      const wing=part.name==='wing', junk=part.name==='scrap';
      part.traverse(o=>{
        if(!o.isMesh) return;
        const obj=o.clone(false), pivot=group(debris);
        const p=new T.Box3().setFromObject(o).getCenter(new V());
        o.matrixWorld.decompose(obj.position,obj.quaternion,obj.scale);
        obj.position.sub(p); pivot.add(obj);
        obj.castShadow=false;
        const axis=direction(), v=direction().multiplyScalar(wing?3+rand()*8:4+rand()*22);
        v.x+=wing?p.x*.9:5;
        fragments.push({pivot,p,axis,v,junk,wing,speed:1+rand()*(wing?4:11),delay:wing?.014*Math.abs(p.x):0});
      });
    }
  }
  // The impactor crosses the hull at age zero, shedding hot fragments.
  const ejecta=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshBasicMaterial(),240);
  ejecta.frustumCulled=false;
  scene.add(ejecta);
  const jetLight=attach(scene,new T.PointLight(0xff5011,0,16),0,0,0);
  const streamAxis=new V(-.54,1,.27).normalize(), moltenColor=new T.Color();
  function eruption(age){
    ejecta.visible=age!=null && age> -1.6 && age<1.65;
    impactor.visible=ejecta.visible && age<.04;
    jetLight.intensity=0;
    if(!ejecta.visible) return;
    const front=age*25;
    impactor.position.copy(bus.position).addScaledVector(streamAxis,front);
    impactor.rotation.set(age*1.3,age*1.7,.8+age*.45);
    impactor.scale.set(.88,1.15,.83).multiplyScalar(1-smooth(0,.04,age));
    jetLight.position.copy(bus.position).addScaledVector(streamAxis,Math.min(0,front));
    jetLight.intensity=170*smooth(-1.5,-.1,age)*(1-smooth(.08,.86,age));
    ejecta.position.copy(bus.position);
    for(let i=0;i<ejecta.count;i++){
      const k=i/ejecta.count, spin=i*2.4, d=front-27*k*k;
      const spread=(.93+4*k)*(.65+.35*Math.sin(i*17));
      tracer.position.copy(streamAxis).multiplyScalar(d);
      tracer.position.x+=spread*Math.sin(spin);
      tracer.position.z+=spread*Math.cos(spin);
      const radius=(.016+.135*(1-k)**3)*(.72+.28*Math.cos(i*13))*
        (1-smooth(0,12,d));
      tracer.quaternion.setFromUnitVectors(Y,streamAxis);
      tracer.rotateY(spin+age*7);
      tracer.scale.set(radius,1.27*radius,radius*.83);
      tracer.updateMatrix();
      ejecta.setMatrixAt(i,tracer.matrix);
      ejecta.setColorAt(i,moltenColor.setRGB(2.85*(1-k),.43*(1-k)**4+.025,.009));
    }
    ejecta.instanceMatrix.needsUpdate=ejecta.instanceColor.needsUpdate=true;
  }
  function breakup(age){
    const split=age!=null && age>=0;
    if(split) bus.visible=false;
    debris.visible=split && age<6 && bus.position.distanceTo(cam.position)<59;
    if(!debris.visible) return;
    if(!fragments.length) prepareFragments();
    debris.position.copy(bus.position); debris.quaternion.copy(bus.quaternion);
    sparks.visible=age<.72;
    if(sparks.visible){
      sparks.material.opacity=(1-age/.72)**2;
      specks.forEach((v,i)=>{
        tracer.position.copy(v).multiplyScalar(age);
        tracer.position.y-=.4;
        tracer.quaternion.setFromUnitVectors(Y,axisV.copy(v).normalize());
        tracer.scale.set(.025,v.length()*.012,.025);
        tracer.updateMatrix();
        sparks.setMatrixAt(i,tracer.matrix);
      });
      sparks.instanceMatrix.needsUpdate=true;
    }
    for(const {pivot,p,axis,v,junk,wing,speed,delay} of fragments){
      pivot.visible=junk===junkA;
      if(!pivot.visible) continue;
      const t=Math.max(0,age-delay);
      pivot.position.copy(p);
      if(wing){
        pivot.position.y+=.285;
        pivot.position.applyAxisAngle(X,splitWing);
        pivot.position.y-=.285;
      }
      pivot.position.addScaledVector(v,t);
      pivot.quaternion.setFromAxisAngle(X,wing?splitWing:0);
      pivot.rotateOnAxis(axis,t*speed);
    }
    if(age<.3){
      boom.visible=true;
      boom.position.copy(bus.position).addScaledVector(Y,-.35);
      boom.scale.setScalar(5+age*28);
      boom.material.opacity=(1-age/.3)**2;
    }
  }
  // Parts that never move against each other are merged, one mesh per material under each animated joint: about 370
  // meshes become about 60, each drawn twice a frame (shadow and colour), which is what kept phones under 20 fps.
  const joints=new Set([pilot,torso,pelvis,head,...arms,...elbows,...wrists,...boots,...fingers,...thumbs,...legs,...knees,bus,scrap,...wings]);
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
  // Other players riding the same satellite, floating round the deck, each on a strap from the rail. Cloned before the lamps and decorations go on,
  // so they wear a plain suit and stand still. ponytail: three spots, more riders share them; add spots if crowds form.
  [0,1].forEach(i=>{ const s=i?1:-1; arms[i].rotation.set(-.8,0,s*.34); elbows[i].rotation.x=-.75; legs[i].rotation.set(-.5,0,s*.13); knees[i].rotation.x=.75; });
  const mates=[[1.3,.4,-1.87],[-1.25,.55,1.98],[.2,-1.35,-.15]].map(([x,z,yaw])=>{ const m=group(bus,x,.4,z), you=pilot.clone(), k=RAIL[0]/Math.hypot(x,z); you.rotation.y=yaw; m.add(you); tube(m,orange,.012,[.24*Math.sin(yaw),.93,.24*Math.cos(yaw)],[(k*x-x)*.7,.5,(k*z-z)*.7],[k*x-x,RAIL[1]-.374,k*z-z]); m.name='mate'; m.visible=false; return m; });
  // Your hook on the rail, and its jointed arm: beads on a cable, from your waist. out: how far it is reached out, 0 to 1.
  const WAIST=new V(.225,.04,.06), BEADS=20, beads=new T.InstancedMesh(new T.SphereGeometry(.027,14,10),white,BEADS), hook=group(scene); beads.castShadow=beads.receiveShadow=true; beads.frustumCulled=false; beads.count=0; scene.add(beads);
  mesh(hook,new T.TorusGeometry(.046,.011,10,28,5),steel,0,.03,0).rotation.z=-.6; drum(hook,orange,0,.125,0,.02,.09); drum(hook,steel,0,.082,0,.026,.014); hook.visible=false;
  const waist=new V(), grip=new V(), bend=new V(), knee=new V(), e1=new V(), e2=new V(), e3=new V(); let out=0;
  function tether(at,deckQ,dt,capture){ // The arm reaches the rail at latch time.
    if(capture) out=capture.extension;
    else out+=((at?1:0)-out)*(1-Math.exp(-(at?7:16)*dt));
    if(at) grip.copy(at); hook.visible=out>.04; beads.count=hook.visible?BEADS:0; if(!hook.visible) return;
    torso.updateWorldMatrix(true,false); torso.localToWorld(waist.copy(WAIST)); const end=e3.copy(waist).lerp(grip,out);
    if(at){ e2.set(0,1,0).applyQuaternion(deckQ); e1.copy(waist).sub(end); e1.addScaledVector(e2,-e1.dot(e2)).normalize(); hook.quaternion.setFromRotationMatrix(m4.makeBasis(e1,e2,bend.crossVectors(e1,e2))); }
    hook.position.copy(end); knee.set(0,.17,0).applyQuaternion(hook.quaternion).add(end); // where the arm meets the hook's handle
    const slack=1-.72*smooth(.25,.85,knee.distanceTo(waist));
    bend.set(.42,-.02,.12).multiplyScalar(slack).applyQuaternion(torso.getWorldQuaternion(tq)).add(waist); e1.set(0,.17+.25*slack,0).applyQuaternion(hook.quaternion).add(end); size.setScalar(1);
    for(let i=0;i<BEADS;i++){ const u=i/(BEADS-1), v=1-u; at0.set(0,0,0).addScaledVector(waist,v*v*v).addScaledVector(bend,3*v*v*u*out).addScaledVector(waist,3*v*v*u*(1-out)).addScaledVector(e1,3*v*u*u*out).addScaledVector(waist,3*v*u*u*(1-out)).addScaledVector(knee,u*u*u); beads.setMatrixAt(i,m4.compose(at0,LEVEL,size)); }
    beads.instanceMatrix.needsUpdate=true;
  }
  const at0=new V();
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
  // The glow a run has earned (render.setGlow, and setCrew for the riders beside you; 0 to 1): the suit shines and a
  // halo spreads behind it. Everyone gets materials of their own, so each glows by their own run and the satellite does not.
  const crownMap=texture(128,128,c=>{
    c.fillStyle='#ffd34d'; c.beginPath(); for(const [x,y] of [[16,100],[8,36],[40,64],[64,20],[88,64],[120,36],[112,100]]) c.lineTo(x,y); c.fill();
    for(const [x,y] of [[8,34],[64,18],[120,34]]){ c.beginPath(); c.arc(x,y,8,0,2*PI); c.fill(); }
  });
  const glowMap=glowTexture(), auras=[pilot,...mates.map(m=>m.children[0])].map((who,i)=>{
    const cloth=i?fabric.clone():fabric, shell=white.clone(); // setSuit colours the player's own fabric
    who.traverse(o=>{ if(o.material===fabric) o.material=cloth; else if(o.material===white) o.material=shell; });
    for(const m of [cloth,shell]){ m.emissive.setHex(GLOW); m.emissiveIntensity=0; }
    const halo=attach(who,new T.Sprite(display(new T.SpriteMaterial({map:glowMap,color:GLOW,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))),0,1.05,0);
    const crown=attach(who,new T.Sprite(display(new T.SpriteMaterial({map:crownMap,transparent:true,depthWrite:false}))),0,2.12,0); crown.scale.setScalar(.3); // over the helmet of whoever leads the room
    halo.visible=crown.visible=false; return {cloth,shell,halo,crown,want:0,now:0};
  });
  function shine(dt){
    for(const a of auras){
      a.now+=(a.want-a.now)*(1-Math.exp(-2*dt)); const g=a.now;
      a.cloth.emissiveIntensity=a.shell.emissiveIntensity=.6*g*unexposed.uniform.value;
      a.halo.visible=g>.01; a.halo.material.opacity=g; a.halo.scale.setScalar(2.6+2*g);
    }
  }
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
  // Out here nothing near you shows that you move. These streaks do: they stand still beside the satellite you fly to, so they pass you as fast
  // as you close in on it, and come to rest as you brake. A help to the eye, as in films: space has no such dust, and their speed is toned down.
  const MOTES=35, REACH=15, motes=Array.from({length:MOTES},()=>new V().random().multiplyScalar(2*REACH).subScalar(REACH)), moteAt=new T.BufferAttribute(new Float32Array(MOTES*6),3);
  const streaks=new T.LineSegments(new T.BufferGeometry().setAttribute('position',moteAt),new T.LineBasicMaterial({color:0xbfd8ff,transparent:true,depthWrite:false,blending:T.AdditiveBlending})); streaks.frustumCulled=false; streaks.visible=false; scene.add(streaks);
  function stream(v,dt){ // v: how you move, m/s as shown
    const f=v?Math.min(1,v.length()/6):0; streaks.visible=f>.03; if(!streaks.visible) return; streaks.material.opacity=.14*f*Math.min(1.2,unexposed.uniform.value);
    motes.forEach((m,i)=>{ m.addScaledVector(v,-dt); for(const k of ['x','y','z']) m[k]-=2*REACH*Math.round(m[k]/(2*REACH)); const near=Math.hypot(m.x,m.z)<1.2?0:.012; moteAt.setXYZ(2*i,m.x,m.y+1.05,m.z); moteAt.setXYZ(2*i+1,m.x+near*v.x,m.y+1.05+near*v.y,m.z+near*v.z); }); moteAt.needsUpdate=true;
  }
  const MAXI=256, icons=[[foil,4.4,3.1,3.6,-1.65],[alloy,4.6,.2,3.8,-.1],[cells,19.6,.1,3.4,0]].map(([m,w,h,d,y])=>{ // the wings turn about their boom, so theirs is centred
    const im=new T.InstancedMesh(new T.BoxGeometry(w,h,d).translate(0,y,0),m,MAXI);
    im.instanceColor=new T.InstancedBufferAttribute(new Float32Array(MAXI*3).fill(1),3);
    im.count=0; im.frustumCulled=false; scene.add(im); return im;
  });
  // Junk from afar: the same torn shapes, tumbling, as nothing is left to steer it.
  const bits=[[shard(5.5,2.6,1.3),burnt],[shard(4.2,3.4,4.1).translate(.6,-.7,.4),torn]].map(([g,m])=>{
    const im=new T.InstancedMesh(g,m,MAXI); im.instanceColor=new T.InstancedBufferAttribute(new Float32Array(MAXI*3).fill(1),3); im.count=0; im.frustumCulled=false; scene.add(im); return im; });
  // Pieces of a satellite that was hit, at their true size but never too small to see, and the flash of the hit.
  const MAXB=800, bitGeo=new T.CircleGeometry(.5,9), jag=bitGeo.attributes.position; for(let i=1;i<10;i++){ const k=.55+.45*Math.sin(i*2.7)**2; jag.setXYZ(i,jag.getX(i)*k,jag.getY(i)*k,.12*Math.sin(i*4.1)); } jag.setXYZ(10,jag.getX(1),jag.getY(1),jag.getZ(1)); bitGeo.computeVertexNormals();
  const pieces=new T.InstancedMesh(bitGeo,torn,MAXB); pieces.frustumCulled=false; pieces.count=0; scene.add(pieces);
  const boom=new T.Sprite(new T.SpriteMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,map:texture(128,128,c=>{ const g=c.createRadialGradient(64,64,0,64,64,64); g.addColorStop(0,'#fff'); g.addColorStop(.25,'#ffe2b0'); g.addColorStop(.6,'#ff7a3c55'); g.addColorStop(1,'#0000'); c.fillStyle=g; c.fillRect(0,0,128,128); })})); boom.visible=false; scene.add(boom);
  let gone=false, bang=0, chunks=null, wreckAt=null;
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
  const flare=attach(scene,new T.DirectionalLight(0xff6926,0),0,-1,0);
  // Spin the whole fractured surface, including the glowing seams, in object space.
  const basalt=new T.IcosahedronGeometry(1,6), rock=basalt.attributes.position;
  for(let i=0;i<rock.count;i++){
    const x=rock.getX(i), y=rock.getY(i), z=rock.getZ(i);
    const radius=.91+.18*Math.sin(x*4+y*2)*Math.cos(5*z)+.072*Math.sin(13*y+7*z)*Math.cos(16*x);
    rock.setXYZ(i,x*radius,y*radius,z*radius);
  }
  basalt.computeVertexNormals();
  const crust=new T.MeshStandardMaterial({color:0x42302b,roughness:.93,flatShading:true});
  crust.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 vStone;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vStone=position;');
    s.fragmentShader=`varying vec3 vStone;
      float chip(vec3 p){
        p=fract(p*.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z);
      }
      float grain(vec3 p){
        vec3 b=floor(p), w=fract(p); w=w*w*(3.-2.*w);
        vec2 e=vec2(0.,1.);
        return mix(mix(mix(chip(b),chip(b+e.yxx),w.x),mix(chip(b+e.xyx),chip(b+e.yyx),w.x),w.y),
          mix(mix(chip(b+e.xxy),chip(b+e.yxy),w.x),mix(chip(b+e.xyy),chip(b+1.),w.x),w.y),w.z);
      }\n`+s.fragmentShader.replace('#include <emissivemap_fragment>',`
        vec3 q=vStone*3.7;
        float grit=grain(q*8.)+.5*grain(q*21.);
        float seam=abs(grain(q+.48*grain(q*2.5))+.093*grit-.57);
        float hot=(1.-smoothstep(.0,.073,seam))*(.32+grain(q*.62));
        diffuseColor.rgb*=.24+grit;
        totalEmissiveRadiance+=vec3(1.,.056,.003)*(.55*exp(-seam*13.)+hot*hot*2.)
          +vec3(2.,1.,.08)*pow(hot,5.);`);
  };
  const impactor=new T.Mesh(basalt,crust);
  const obstacles=Array.from({length:2},()=>{
    const mesh=new T.Mesh(basalt,crust);
    mesh.visible=false; scene.add(mesh);
    return mesh;
  });
  impactor.visible=false;
  scene.add(impactor);
  const passing=new T.InstancedMesh(basalt,crust,12);
  const chips=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshBasicMaterial(),540);
  for(const m of [passing,chips]){ m.frustumCulled=false; m.count=0; scene.add(m); }
  const source=new V(), target=new V(), velocity=new V(), lateral=new V();
  const trailColor=new T.Color();
  function volcanicLight(light,jump){
    passing.count=chips.count=0;
    flare.intensity=0;
    flare.position.set(0,-.04,0);
    if(!light.eruptions) return;
    for(const e of light.eruptions.events){
      source.copy(e.normal).sub(light.origin).applyQuaternion(light.toLocal);
      const fade=1-smooth(.54,.87,source.length());
      if(!fade) continue;
      source.normalize();
      flare.intensity+=fade*e.burst*4.8;
      flare.position.addScaledVector(source,fade*e.burst);
      if(e.age<1.4 || e.age>12 || (!jump.alone && jump.elapsed>0)) continue;
      lateral.copy(e.side).applyQuaternion(light.toLocal);
      for(let i=0;i<4;i++){
        const age=e.age-[5.9,4.73,6.28,8.42][i];
        if(age< -4.4 || age>2.5) continue;
        const radius=[.93,.19,.32,.42][i];
        const fadeIn=smooth(-4.4,-3.4,age)*(1-smooth(1.4,2.5,age))*
          (jump.alone?1:1-smooth(-1.4,0,jump.elapsed));
        target.copy(jump.at).addScaledVector(lateral,e.sign*(3.7+2*Math.sin(i*23)))
          .addScaledVector(Y,3.1+Math.sin(i*21)).addScaledVector(source,4.3+i);
        velocity.copy(source).multiplyScalar(-9-i*1.4).addScaledVector(Y,1.6+i*.22)
          .addScaledVector(lateral,Math.cos(i*3.6)*1.25);
        tracer.position.copy(target).addScaledVector(velocity,age);
        tracer.rotation.set(age*.71+i,age*.46+e.phase,age*.39-i);
        tracer.scale.set(1.34,.86,1.02).multiplyScalar(radius*fadeIn);
        tracer.updateMatrix();
        passing.setMatrixAt(passing.count++,tracer.matrix);
        // Shed chips into a widening wake. Each chip follows its own drift.
        for(let j=0;j<45;j++){
          const s=(e.age*.62+j*.618034)%1, r=radius*(.016+.059*Math.sin(j*87)**4)*fadeIn*(1-s);
          tracer.position.copy(target).addScaledVector(velocity,age-.68*s)
            .addScaledVector(lateral,radius*Math.cos(j*13)*(.6+s*1.2));
          tracer.position.y+=radius*Math.sin(j*71)*(.62+1.4*s);
          tracer.rotation.set(age+j,j*7,s*6);
          tracer.scale.set(r*.7,r*1.4,r);
          tracer.updateMatrix();
          chips.setMatrixAt(chips.count,tracer.matrix);
          chips.setColorAt(chips.count++,trailColor.setRGB(3*(1-s),.31*(1-s)**3,.012));
        }
      }
    }
    if(passing.count) passing.instanceMatrix.needsUpdate=chips.instanceMatrix.needsUpdate=chips.instanceColor.needsUpdate=true;
  }
  // Helmet lamps, one each side of the helmet as on NASA's suit (its LED helmet lights). Off, they are a glow that only
  // shows once the exposure opens up in Earth's shadow; switched on (light.lamp) they light what they point at. In
  // vacuum nothing scatters the light, so there is no visible beam: only the lit patch, with black shadows.
  const LAMP_OFF=.15, LAMP_ON=3, lamps=[];
  for(const s of [-1,1]){
    const lamp=attach(head,new T.SpotLight(0xfff1dc,LAMP_OFF,9,.6,.5,2),s*.178,.128,.19);
    lamp.target=attach(head,new T.Object3D(),s*.12,-1.8,2); lamps.push(lamp); // about 40° down: a pool around the feet
  }
  let turn=0, tilt=0;
  let orbit=0, elevation=.18, zoom=1, drag=null;
  const screen=document.querySelector('#screen');
  screen.addEventListener('pointerdown',e=>{
    if(e.target.closest('input,select,button,a,label,textarea,summary'))return; // controls keep their taps; anywhere else turns the view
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
  const m4=new T.Matrix4(), tq=new T.Quaternion(), at=new V(), size=new V(), shade=new T.Color();
  const smooth=(a,b,x)=>{const u=T.MathUtils.clamp((x-a)/(b-a),0,1);return u*u*(3-2*u);};
  const body=new T.Quaternion(), pull=new V(), lag=new V(); // pull, lag: how far the engine leaves the view behind
  const localFrame=new T.Quaternion();
  const lean=new T.Euler(0,0,0,'YXZ'), localCentre=new V();
  let shoulder=0, contactTurn=0;
  let captureView=0, horizonBias=0, lensWidth=0, rigYaw=0;
  // A second-order response carries velocity across changes in thrust.
  // Integrate in small steps even if a frame stalls during a fast turn.
  function spring(rate,damping){
    let x=0,v=0;
    return (goal,dt,reset=false)=>{
      if(reset){ x=v=0; return 0; }
      for(let h;dt>1e-8;dt-=h){
        h=Math.min(dt,1/120);
        v+=h*(rate*rate*(goal-x)-2*damping*rate*v);
        x+=v*h;
      }
      return x;
    };
  }
  const spineLoad=spring(8,.68);
  const dolly=spring(5,.61), pan=spring(7,.78), lift=spring(5,.73), yawFollow=spring(7,.73);
  // Two rigid links from shoulder to curled glove. The elbow bends out
  // and back, with the same local -X flexion as the simulated arm.
  function gripPose(target,side) {
    const upper=.302, lower=.389, axis=target.clone().normalize();
    const d=T.MathUtils.clamp(target.length(),.16,upper+lower-.001);
    const along=(upper*upper+d*d-lower*lower)/(2*d);
    const pole=new V(.68*side,-.5,-1).projectOnPlane(axis);
    if(pole.lengthSq()<1e-6) pole.set(0,1,0).projectOnPlane(axis);
    pole.normalize();
    const elbow=axis.clone().multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-along*along)));
    const y=elbow.normalize().negate(), x=new V().crossVectors(y,axis).normalize();
    return {rotation:new T.Quaternion().setFromRotationMatrix(m4.makeBasis(x,y,new V().crossVectors(x,y))),
      bend:-Math.acos(T.MathUtils.clamp((d*d-upper*upper-lower*lower)/(2*upper*lower),-1,1))};
  }
  function holdRail(capture) {
    const inverse=body.clone().invert();
    for(let i=0;i<2;i++){
      const anchor=capture?.grips[i], s=i?1:-1;
      const lead=capture?.lead===i;
      const close=anchor && capture.holding ? smooth(0,.09,capture.age-capture.times[i+4])*
        (1-smooth(lead?.55:0,lead?1:.52,capture.release)) : 0;
      fingers[i].rotation.z=-s*.98*close;
      thumbs[i].rotation.x=.73*close;
      if(!close){
        if(capture && !lead && capture.age<.17) elbows[i].rotation.x-=.31*(1-smooth(.04,.17,capture.age));
        continue;
      }
      const target=anchor.clone().sub(pilot.position).applyQuaternion(inverse).sub(torso.position)
        .applyQuaternion(tq.copy(torso.quaternion).invert()).sub(arms[i].position);
      const pose=gripPose(target,s);
      arms[i].quaternion.slerp(pose.rotation,close);
      elbows[i].rotation.x+=(pose.bend-elbows[i].rotation.x)*close;
    }
  }
  const rocked=new T.Quaternion(), LEVEL=new T.Quaternion(), swirl=new T.Quaternion(), was=new T.Quaternion(); let touch=false, floor=.045;
  let separation=0, approach=0, kick=0, bump=0, lastT=0, bank=0, bankTo=0, lastYaw=0;
  // A far satellite is drawn nearer and smaller on the same line of sight, which looks the same, and never less
  // than a small angular floor: at hundreds of kilometres a real one is far below a pixel.
  const NEAR=60, SPAN=19.6;
  function far(p,out,tracked=false,hit=false){ // p: position in this frame, metres; sets out to where to draw it, returns the scale
    const d=Math.max(out.copy(p).sub(cam.position).length(),1e-6), n=Math.min(1,NEAR/d);
    out.multiplyScalar(n).add(cam.position);
    if(hit) return Math.max(.1,(.12-.1*T.MathUtils.clamp(Math.log(d/16)/6.8,0,1))*d/SPAN)*n; // what is about to hit you is 1 m across, not 11. Farther off than 16 m it is drawn bigger than it is, but always growing
    // Spread the transition from a distant glint to a readable wing span over
    // the coast and braking burn instead of popping in during the last seconds.
    const angular=tracked?.003+.043*(1-smooth(Math.log(350),Math.log(550000),Math.log(d))):.06;
    return Math.max(1,angular*d/SPAN)*n;
  }
  // light: {sun: unit vector in this frame, color: sunlight reaching it, env: light probe}.
  // background(cam) draws the orbital view behind, once cam is placed.
  // jump: how you float, on the title screen too: {air: whether nothing holds you, alone: no satellite you jump to, hook: where yours is on the rail, or null, free: whether you are clear of both satellites, loose: whether the view may turn with you, q: attitude,
  // joints, look (head), noz (each main nozzle's push): see flight.js, c: from the feet's middle to the centre of mass, at: where that is, jet, trim: the small jets' turning torque and push, body axes, knock: how hard you hit something, m/s, a, b: where the satellites left and aimed for are, push: the engine's, m/s²,
  // still: keep the view steady, tilt: how the satellite you left, or once you have caught it (caught) the next one, has turned}.
  // others: [{p, q, lit: 0-1}], satellites to draw as models. Positions are in this frame, metres from the deck.
  // deck: the heading of the satellite you stand on (or left), in this frame; jump.qb: the one you jump to.
  // Solar arrays turn about their boom (the satellite's x axis) to face the Sun as squarely as that one axis allows.
  const sl=new V(), X=new V(1,0,0), qw=new T.Quaternion(), pw=new V(), BOOM=new V(0,-1.65,0);
  const track=(q,sunDir)=>{ sl.copy(sunDir).applyQuaternion(qw.copy(q).invert()); return Math.atan2(sl.z,sl.y); };
  const steer=(b,sunDir)=>{ const a=track(b.quaternion,sunDir); for(const c of b.children) if(c.name==='wing') c.rotation.x=a; };
  const Q29=new T.Quaternion().setFromAxisAngle(Y,.29);
  const rearCam=cam.clone(), localEye=new V(), rearEye=new V(1.92,.58,4.6), axisV=new V();
  const normalAngles=new T.Euler(0,0,0,'YXZ'), rearAngles=normalAngles.clone();
  let turnAngle=null;
  function lookBack(jump){
    const mix=jump.rear;
    if(!mix){ turnAngle=null; return; }
    // Orbit the suit, keeping its screen position continuous even across 180 degrees.
    localEye.copy(cam.position).sub(jump.at).applyQuaternion(qw.copy(cam.quaternion).invert());
    rearCam.position.copy(jump.at);
    rearCam.lookAt(jump.a);
    normalAngles.setFromQuaternion(cam.quaternion);
    rearAngles.setFromQuaternion(rearCam.quaternion);
    const delta=rearAngles.y-normalAngles.y;
    turnAngle=delta+2*PI*Math.round(((turnAngle??0)-delta)/(2*PI));
    normalAngles.y+=turnAngle*mix;
    normalAngles.x+=(rearAngles.x+.03-normalAngles.x)*mix;
    normalAngles.z*=1-mix;
    cam.quaternion.setFromEuler(normalAngles);
    cam.rotateY(.28*mix);
    cam.position.copy(localEye.lerp(rearEye,mix)).applyQuaternion(cam.quaternion).add(jump.at);
    cam.updateMatrixWorld();
    render.offsetSight=true;
  }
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
    const a=innerWidth/innerHeight, narrow=a<.92, air=jump.air;
    if(touch&&!jump.air&&!jump.still) bump=.4; if(jump.knock>.4&&!jump.still) bump=Math.max(bump,Math.min(1,jump.knock/4)); touch=air&&!jump.alone; // the hands catch the rail
    const dt=Math.min(Math.max(t-lastT,0),.1); lastT=t; shine(dt);
    // Start with the simulated joints before adding flight and grip motion.
    const {joints,look}=jump; [0,1].forEach(i=>{ const s=i?1:-1, o=i*6; arms[i].rotation.set(joints[o],0,s*joints[o+1]); elbows[i].rotation.x=joints[o+2]; legs[i].rotation.set(joints[o+3],0,s*joints[o+4]); knees[i].rotation.x=joints[o+5]; }); head.rotation.set(look[0],look[1],0);
    torso.rotation.set(0,0,0); pelvis.rotation.set(0,0,0);
    for(let i=0;i<2;i++){
      wrists[i].rotation.set(0,0,0); boots[i].rotation.x=-.02;
      arms[i].position.y=.442;
    }
    body.copy(jump.q);
    const travel=air && jump.bearing ? smooth(0,.82,jump.elapsed)*smooth(4,16,jump.b.distanceTo(jump.at)) : 0;
    const gapToTarget=jump.b.distanceTo(jump.at);
    const thrust=air?jump.push.length():0;
    const load=travel ? T.MathUtils.clamp(jump.push.dot(jump.bearing)/18,-1,1) : 0;
    const core=spineLoad(load,dt,!air)*travel; // the view feels the engine a little late
    if(jump.capture){
      // The grip springs already move the centre of mass. Fold into the
      // remaining approach velocity, then let the trailing boots swing back.
      const {age,impact}=jump.capture, speed=Math.min(1,impact.length());
      const load=speed*age*11*Math.exp(-4.2*age), trail=speed*age*7*Math.exp(-2.9*age);
      const side=impact.clone().applyQuaternion(tq.copy(body).invert()).x;
      body.multiply(tq.setFromEuler(lean.set(.42*load,0,-.32*side*load,'YXZ')));
      const brace=(jump.capture.lead===0?-1:1)*smooth(0,.11,age)*(1-smooth(.15,.45,age));
      const draw=smooth(.27,.63,age)*(1-smooth(.76,1.34,age));
      const settle=jump.capture.recovery, rebound=Math.sin(settle*PI*2)*(1-settle);
      torso.rotation.set(.16*load-.12*draw+.11*rebound,.14*brace-.13*draw,-.08*brace);
      pelvis.rotation.set(-.13*trail,.08*draw,.12*rebound);
      head.rotation.x+=.18*load+.21*draw-.10*rebound;
      head.rotation.y+=.30*draw;
      for(let i=0;i<2;i++){
        const s=i?1:-1;
        legs[i].rotation.x+=(i?.52:.39)*trail;
        knees[i].rotation.x-=(i?.68:.48)*trail;
        legs[i].rotation.x+=s*.19*rebound;
        knees[i].rotation.x+=s*.16*rebound;
        arms[i].rotation.x+=s*.23*rebound;
        wrists[i].rotation.y=s*.26*rebound;
      }
    }
    // Rotate about the simulated centre of mass, keeping jet vectors in
    // their original world directions even when leading a moving target.
    localFrame.copy(body).multiply(torso.quaternion).invert().multiply(jump.q);
    localCentre.copy(jump.c).applyQuaternion(tq.copy(jump.q).invert()).applyQuaternion(body);
    pilot.quaternion.copy(body); pilot.position.copy(jump.at).sub(localCentre);
    holdRail(jump.capture);
    let bankAim=0;
    if(air){
      if(!jump.still){
        // The view banks into its turns, and is on a loose spring: the engine pulls
        // you away from it, as far as the frame allows, and braking throws you back at it.
        const d=yaw-lastYaw; if(dt) bankAim=T.MathUtils.clamp((d-2*PI*Math.round(d/(2*PI)))/dt*.16,-.19,.19);
      }
    }
    lastYaw=yaw;
    // Eased twice, so the view starts and stops moving gently.
    const ease=1-Math.exp(-4.5*dt); bankTo+=(bankAim-bankTo)*ease; bank+=(bankTo-bank)*ease;
    const steady=jump.still || menu, reset=steady||jump.alone;
    pull.copy(jump.push).multiplyScalar(-1/Math.max(18,thrust));
    const sway=pan(.56*pull.dot(at.set(Math.cos(yaw),0,-Math.sin(yaw)))+.64*bank,dt,reset);
    const heave=lift(.27*pull.y-.12*core,dt,reset);
    const setback=dolly(.91*load,dt,reset);
    lag.set(Math.cos(yaw)*sway,heave,-Math.sin(yaw)*sway);
    rigYaw=yawFollow(-.55*bank,dt,reset);
    // In open space the view hangs on to you loosely: it picks up part of your turning, so that the Earth and the stars swing
    // round as you tumble, and slowly rights itself.
    if(air&&jump.loose&&!jump.still){ swirl.premultiply(tq.copy(body).multiply(was.invert()).slerp(LEVEL,.86)); const a=swirl.angleTo(LEVEL); if(a>.3) swirl.slerp(LEVEL,1-.3/a); }
    if(air) was.copy(body); swirl.slerp(LEVEL,1-Math.exp(-(air&&jump.loose?.9:3)*dt));
    if(menu){ bank=bankTo=0; lag.set(0,0,0); swirl.identity(); }
    const ahead=air&&jump.noz?.[0]?.[1]<0; // braking: the pair at the shoulders
    jets.main.forEach((j,i)=>{ const s=i?1:-1; if(ahead) j.position.set(s*.36,.63,-.12); else j.position.set(s*.13,-.12,-.27); if(thrust>.3) j.quaternion.setFromUnitVectors(UP,at.fromArray(jump.noz[i]).applyQuaternion(localFrame).normalize().negate()); fire(j,thrust>.3?(ahead?1.7:1)*(.45+thrust/75):0,t); });
    flame.position.set(0,ahead?1.1:-.75,-.42); flame.intensity=thrust>.3?(1.2+thrust/40)*(.9+.1*Math.sin(t*53))*unexposed.uniform.value:0;
    for(const j of jets.turn) fire(j,air?T.MathUtils.clamp(Math.max(1.4*jump.jet.dot(j.userData.torque)/150-.2,-.6*jump.trim.dot(j.userData.dir)),0,1):0,t);
    stream(air&&!jump.still?jump.flow:null,dt); busB.visible=!jump.alone;
    turn=menu?orbit+.045*Math.sin(t*.32):yaw+rigYaw;
    // In the ride view the orbital camera copies this one's direction and field of view.
    floor+=((jump.open?-1.35:jump.free?-.7:.045)-floor)*(1-Math.exp(-6*dt)); // in open space the camera may go below you
    tilt=menu?elevation+.015*Math.cos(t*.41):Math.max(floor,pitch);
    // Preserve the horizon and leave room for the other craft during the flyaround.
    // The actual horizon sits acos(R/r) below local horizontal. Leave
    // space for the limb without letting the sight leave the upper third.
    const framingWeight=jump.tracking && !steady ? travel : 0;
    const deficit=Math.max(0,jump.horizon-tilt-.31);
    horizonBias+=(framingWeight*Math.min(.18,deficit*.74)-horizonBias)*(1-Math.exp(-3*dt));
    lensWidth+=(framingWeight*(4+14*smooth(0,.27,deficit))-lensWidth)*(1-Math.exp(-2.7*dt));
    if(steady) horizonBias=lensWidth=0;
    tilt+=horizonBias;
    separation+=((jump.departure||0)-separation)*(1-Math.exp(-6*dt));
    approach+=((jump.docking||0)-approach)*(1-Math.exp(-5*dt));
    const pullback=steady ? 0 : .86*separation + approach*smooth(2,12,jump.b.length())*1.35;
    // Ease closer before contact and hold that angle while the wrists load.
    const closeup=!steady && jump.caught ? (1-smooth(1.5,5,gapToTarget))*(1-(jump.capture?.recovery||0)) : 0;
    captureView+=(closeup-captureView)*(1-Math.exp(-5*dt));
    if(steady) captureView=0;
    const radius=menu?zoom*(narrow?5.75:4.87):Math.max(2.2,Math.min(8.9,5*Math.sqrt(dist/.045)+setback))*(1-(narrow?.12:.33)*captureView)+pullback;
    const focus=new V(0,menu?(narrow?1.30:.89):1.47,0).add(lag);
    if(!steady && air) {
      focus.y-=.29*separation;
      const delta=jump.b.clone().sub(jump.at), gap=delta.length();
      // Offset toward the rail as it enters reach. The camera keeps both hands and deck in frame.
      focus.addScaledVector(delta,(1-captureView)*.32*approach*smooth(.35,2,gap)/Math.max(1,gap/2.7));
    }
    focus.lerp(at.copy(jump.at).lerp(jump.b,.18).addScaledVector(UP,.06),captureView);
    tilt+=(.42-tilt)*captureView;
    // Widen with thrust, not the playback multiplier. Coasting keeps a stable horizon.
    const go=!jump.still&&!jump.alone; kick+=((go?4*core:0)-kick)*(1-Math.exp(-3.1*dt)); bump*=Math.exp(-7*dt);
    cam.fov=menu?38:50+kick+lensWidth; cam.aspect=a; cam.clearViewOffset();
    if(menu&&!narrow) cam.setViewOffset(innerWidth,innerHeight,-innerWidth*.137,0,innerWidth,innerHeight);
    cam.position.set(Math.sin(turn)*Math.cos(tilt),Math.sin(tilt),Math.cos(turn)*Math.cos(tilt)).multiplyScalar(radius).add(focus);
    cam.lookAt(focus);
    // Translate the chase rig parallel to the sight line. Swing out for
    // contact only after the steering ring releases control of the view.
    const sideGoal=menu||jump.still||jump.alone?0:Math.min(1,a)*(.78*smooth(-.3,.8,jump.elapsed)+.95*approach)*(1-.88*captureView);
    shoulder+=(sideGoal-shoulder)*(1-Math.exp(-4*dt));
    // Approach the side carrying the restraint so its deployment stays visible.
    const contactGoal=jump.caught && !jump.still ? -.84*(1-smooth(1,6,gapToTarget))*(1-(jump.capture?.recovery||0))-1.55*captureView : 0;
    contactTurn+=(contactGoal-contactTurn)*(1-Math.exp(-5*dt));
    if(menu) shoulder=contactTurn=0;
    cam.translateX(shoulder);
    if(Math.abs(contactTurn)>.001){
      cam.position.sub(focus).applyAxisAngle(UP,contactTurn).add(focus);
      cam.quaternion.premultiply(tq.setFromAxisAngle(UP,contactTurn));
      cam.rotateY(.22*Math.abs(contactTurn)*(1-captureView));
    }
    // On a steep departure the steering sight can look above the deck while
    // the chase camera still shows the boots releasing. Rejoin as we clear it.
    const upAngle = menu ? 0 : Math.max(0, floor-pitch);
    const framing = render.guiding ? 1-smooth(1.4,5,jump.a.distanceTo(jump.at)) : 0;
    const correction = framing*Math.max(0,upAngle-.065);
    cam.rotateX(upAngle-correction);
    cam.rotateZ(bank); cam.position.sub(focus).applyQuaternion(swirl).add(focus); cam.quaternion.premultiply(swirl);
    if(!menu&&(go||bump>.01)){ const k=go?.0028*Math.min(1,thrust/60):0, n=(a,b)=>Math.sin(t*a)+.6*Math.sin(t*b+1.3); cam.rotateX(k*n(61,97)-.022*bump*Math.sin(bump*9)); cam.rotateY(k*n(53,89)); cam.rotateZ(k*.7*n(47,71)); }
    cam.updateMatrixWorld();
    render.sight.copy(cam).rotateX(correction);
    render.sight.updateMatrixWorld();
    render.offsetSight=correction>.01;
    lookBack(jump);
    background(cam);
    volcanicLight(light,jump);
    obstacles.forEach((mesh,i)=>{
      const rock=jump.obstacles?.[i];
      mesh.visible=!!rock;
      if(!rock)return;
      const scale=far(rock.local,mesh.position);
      mesh.scale.setScalar(rock.radius*scale);
      mesh.rotation.set(.27*t+i,1.4*i+.42*t,-.19*t);
    });
    if(deck) bus.quaternion.copy(deck).multiply(Q29); else bus.rotation.set(0,-.36,0);
    bus.position.set(0,0,0); bus.scale.setScalar(1);
    // A satellite you push or grab turns about its own centre, below the deck. The plates on the deck are 26 mm thick: it is drawn that much lower.
    const tip=b=>{ b.quaternion.premultiply(rocked); b.position.add(at.set(0,DEEP,0).applyQuaternion(rocked).multiplyScalar(b.scale.y)); b.position.y-=(DEEP+.026)*b.scale.y; };
    rocked.copy(jump.tilt); bus.scale.setScalar(far(jump.a,bus.position,!jump.alone)); if(!jump.caught) tip(bus);
    if(!jump.alone){ busB.quaternion.copy(jump.qb).multiply(Q29); busB.scale.setScalar(far(jump.b,busB.position,true)); if(jump.caught) tip(busB); }
    tether(jump.hook,rocked,dt,jump.capture);
    bus.visible=!gone; pieces.count=gone?chunks.n:0;
    if(gone){
      for(let i=0;i<chunks.n;i++){ size.fromArray(chunks.p,3*i); if(wreckAt) size.add(wreckAt); const k=chunks.size[i]*Math.max(1,.006*size.distanceTo(cam.position)/chunks.size[i]), s=Math.min(1,NEAR/size.distanceTo(cam.position)); at.copy(size).sub(cam.position).multiplyScalar(s).add(cam.position); qw.identity(); pieces.setMatrixAt(i,m4.compose(at,spin(qw,i*37%1000,t*6),size.set(1,.3+i*37%100/140,1).multiplyScalar(k*s))); }
      pieces.instanceMatrix.needsUpdate=true;
    }
    boom.visible=gone&&bang<.3; if(boom.visible){ boom.scale.setScalar((wreckAt?far(wreckAt,boom.position):(boom.position.set(0,-DEEP,0),1))*(5+40*bang)); boom.material.opacity=(1-bang/.3)**2; }
    steer(bus,light.sun); if(!jump.alone) steer(busB,light.sun);
    if(jump.lavaAge==null || jump.lavaAge<0) splitWing=wings[0].rotation.x;
    eruption(jump.lavaAge);
    breakup(jump.lavaAge);
    wreck(bus,junkA); if(!jump.alone){ wreck(busB,junkB); if(junkB) busB.quaternion.multiply(tq.setFromAxisAngle(X,3*smooth(15,400,jump.b.length()))); } // it is caught level: tumbling stops as you arrive
    let ni=0, nj=0;
    for(let i=0;i<Math.min(others.length,MAXI);i++){
      const o=others[i], s=far(o.p,at,false,o.junk&&o.hit);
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
  render.cam=cam; render.sight=cam.clone();
  render.warm=env=>{ scene.environment=env; return renderer.compileAsync(scene,cam); }; // build every shader ahead of the first frame
  render.setJunk=(a,b)=>{ junkA=a; junkB=b; }; // whether what you stand on, and what you jump to, is junk
  render.setWreck=(on,list,age,where)=>{ gone=on; chunks=list; bang=age; wreckAt=where; }; // whether what you stood on has broken up, its pieces {n, p: from its deck, m, size: m}, s since, and where it was if you have left
  render.setCrew=glows=>mates.forEach((m,i)=>{ m.visible=i<glows.length; const [glow,crown]=glows[i]??[0,false]; auras[i+1].want=glow; auras[i+1].crown.visible=crown; });
  render.setGlow=(g,crown)=>{ auras[0].want=g; auras[0].crown.visible=crown; };
  render.setSuit=hex=>fabric.color.set(hex); // the soft suit; the hard torso and helmet stay white
  render.setDeco=kind=>{
    for(const [k,list] of Object.entries(decos)) for(const o of list) o.visible=k===kind;
    for(const m of neon) m.visible=kind in NEON;
    if(kind in NEON){ neonMat.color.setHex(NEON[kind]); neonGlow.color.setHex(NEON[kind]); }
    for(const l of glow){ l.userData.on=kind in NEON?1:kind?.5:0; l.color.setHex(kind in NEON?NEON[kind]:0xffd9a8); }
  };
  return render;
}
