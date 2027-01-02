// Suit-conducted vibration, helmet air and earphone signals. No exterior sound in vacuum.
function createSuitAudio(button) {
  let ctx, master, noise, engine, air, exhale, trim, cloth, last, locked, fired, hook, enabled = true;
  let lastPush=0, lastPose=null, lastTime=0;
  const grips=[false,false];
  try { enabled = localStorage.getItem('jumper.sound') !== 'off'; } catch {}
  function label() {
    button.title = enabled ? 'Mute all sound (M)' : 'Unmute all sound (M)';
    button.setAttribute('aria-pressed', String(enabled));
  }
  function filter(type, frequency, q) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = frequency; f.Q.value = q;
    return f;
  }
  function layer(hz, q, offset) {
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = noise; source.loop = true; gain.gain.value = 0;
    source.connect(filter('bandpass', hz, q)).connect(gain).connect(master);
    source.start(0,offset);
    return gain.gain;
  }
  function unlock() {
    if (!enabled || !window.AudioContext) return;
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain(); master.gain.value = .55;
      master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1;
      engine=layer(81,.94,0); air=layer(670,1.8,1); exhale=layer(345,1.4,2);
      trim=layer(245,1.2,3); cloth=layer(960,1.1,4);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(()=>{});
  }
  // Short broadband contacts excite the rail and the hardware through
  // the suit. Separate resonances decay at different rates.
  function knock(hz,q,level,duration,delay=0) {
    const t=ctx.currentTime+delay, tap=ctx.createBufferSource(), g=ctx.createGain();
    tap.buffer=noise;
    tap.connect(filter('bandpass',hz,q)).connect(g).connect(master);
    g.gain.setValueAtTime(0,t);
    g.gain.linearRampToValueAtTime(level,t+.003);
    g.gain.exponentialRampToValueAtTime(.0001,t+duration);
    tap.start(t,(t*1.37)%4); tap.stop(t+duration);
  }
  function latch(closed) {
    knock(480,2,.46,.09);
    knock(closed?1740:1100,5,.42,.08,.044);
    knock(162,2.5,.85,.24,.051);
    if(closed) knock(2600,9,.22,.07,.076);
  }
  function grab(speed,first) {
    const weight=(first?1:.58)*(.55+Math.min(speed,1));
    knock(116,1.4,1.15*weight,.34);
    knock(387,7,.71*weight,.23,.004);
    knock(1240,14,.43*weight,.18,.008);
    knock(790,1.1,.13*weight,.31,.039);
  }
  function volume() {
    master?.gain.setTargetAtTime(enabled && !document.hidden ? .55 : 0,ctx.currentTime,.018);
  }
  document.addEventListener('visibilitychange',volume);
  button.onclick = () => {
    enabled = !enabled;
    try { localStorage.setItem('jumper.sound',enabled?'on':'off'); } catch {}
    unlock(); volume(); label();
    if (enabled && ctx) knock(820,2,.27,.085);
  };
  label();
  function update(f, push, jets, on, pose, contact) {
    if (!ctx) return;
    if (!f && hook!==undefined && on!==hook && !last && !contact?.held) latch(on);
    hook=on;
    if (last !== f) {
      last=f; locked=fired=false; grips.fill(false); lastPose=null;
    }
    const active=f && f.w>0, now=ctx.currentTime;
    const breath=Math.sin(1.34*now+.17*Math.sin(.8*now));
    air.setTargetAtTime(f ? (f.near?.held ? .045 : .025)*Math.max(0,breath)**2 : 0,now,.16);
    exhale.setTargetAtTime(f ? .054*Math.max(0,-breath)**1.5 : 0,now,.21);
    const motion=pose&&lastPose?pose.reduce((s,j,i)=>s+Math.abs(j-lastPose[i]),0)/Math.max(.016,now-lastTime):0;
    cloth.setTargetAtTime(.061*Math.min(1,motion/8),now,.082);
    lastPose=pose?.slice(); lastTime=now;
    const power=active?push:0;
    engine.setTargetAtTime(.88*Math.sqrt(Math.min(1,power/28)),now,.08);
    trim.setTargetAtTime(active||!f ? .105*Math.min(1,jets/3) : 0,now,.045);
    if(power>2 && lastPush<=2) knock(125,1.2,1.1,.3);
    if(power<=2 && lastPush>2) knock(340,2,.37,.14);
    lastPush=power;
    if(active && !fired){ latch(false); knock(91,.9,1.4,.38,.09); fired=true; }
    for(let i=0;i<2;i++){
      const held=!!(contact?.held && contact.reach && contact.grab[i+4]);
      if(held && !grips[i]) grab(Math.hypot(...contact.impact),contact.leadHand===i+4);
      grips[i]=held;
    }
    const secured=!!(contact?.held && contact.arm);
    if(secured && !locked) latch(true);
    locked=secured;
  }
  return {unlock,update,toggle:()=>button.click(),tap:()=>enabled&&ctx?{ctx,master,noise}:null};
}
