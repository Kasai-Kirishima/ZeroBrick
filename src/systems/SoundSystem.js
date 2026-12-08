export class SoundSystem {
  constructor(settings){this.settings=settings;this.context=null;}
  ensureContext(){
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)return null;
    if(!this.context)this.context=new Ctx();
    if(this.context.state==='suspended')this.context.resume().catch(()=>{});
    return this.context;
  }
  play(kind='click'){
    if(!this.settings?.sound || Number(this.settings.volume)===0)return;
    const ctx=this.ensureContext();if(!ctx)return;
    const presets={click:[520,420,.045],spawn:[650,780,.07],grab:[420,350,.055],success:[540,720,.065],pause:[390,300,.05],delete:[300,210,.05],shoot:[760,260,.085],reload:[320,620,.065],empty:[180,130,.045]};
    const [from,to,level]=presets[kind]||presets.click;
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    const now=ctx.currentTime;const volume=(Number(this.settings.volume)||0)/100;
    osc.type='sine';osc.frequency.setValueAtTime(from,now);osc.frequency.exponentialRampToValueAtTime(Math.max(80,to),now+.09);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(level*volume,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+.12);
    osc.connect(gain);gain.connect(ctx.destination);osc.start(now);osc.stop(now+.13);
  }
  update(settings){this.settings=settings;}
}
