// Draw the voice motif as interwoven strands. The actual audio controls its motion.
export function drawVoice(canvas) {
  const context = canvas.getContext('2d')
  let frame, playing = false, last = 0, seed = 11
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const dots = Array.from({length: 3700}, () => [random(), random()+random()+random()-1.5, random(), random()])
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  function paint(t) {
    const w = canvas.width, h = canvas.height
    if (!w || !h) return
    const ctx = context
    ctx.clearRect(0,0,w,h)
    ctx.save()
    ctx.scale(w/520,h/275)
    const wash = ctx.createRadialGradient(266,140,0,266,140,164)
    wash.addColorStop(0,'rgba(174,145,255,.25)')
    wash.addColorStop(.62,'rgba(195,178,255,.10)')
    wash.addColorStop(1,'rgba(221,210,255,0)')
    ctx.fillStyle=wash
    ctx.fillRect(0,0,520,275)
    const sin=Math.sin, cos=Math.cos, pi=Math.PI
    const palette = [
      ['94,178,255','76,125,255','107,53,250','192,92,255','246,164,250'],
      ['108,183,255','119,150,255','91,42,245','149,82,255','235,132,255'],
      ['129,197,255','101,131,255','133,73,255','177,110,255','242,156,242']
    ]
    function gradient(colors) {
      const grad=ctx.createLinearGradient(0,0,520,0)
      const stops=[0,.25,.49,.72,1]
      colors.forEach((c,i)=>grad.addColorStop(stops[i], 'rgb('+c+')'))
      return grad
    }
    function y(x,u,k) {
      const a=sin(pi*x), p=(x-.5)*pi*4.4
      const envelope=a*a*(.78+.22*cos(p))*(1+.085*sin(2*t+p))
      const bend=sin(p*1.17+t*.65+u*2.6+k*1.25)
      const twist=sin(p*1.86-u*2.2+t*.47+k*.65)
      return 139+6*sin(x*11+u+t*.7)+envelope*(bend*(64-12*k)+twist*(24+3*k)+u*12)+
             a*18*sin(p*.84-u*1.5+k*2.8-t*.8)
    }
    ctx.fillStyle=gradient(palette[0])
    for (const [x,d,r,opacity] of dots) {
      const spread=sin(pi*x)
      const py=y(x,r*1.5-.75,2)+d*(12+spread*65)
      ctx.globalAlpha=opacity*.63*spread
      ctx.beginPath()
      ctx.arc(x*520,py,.17+.95*r**4,0,2*pi)
      ctx.fill()
    }
    for(const k of [2,1,0]) {
      ctx.strokeStyle=gradient(palette[k])
      for(let line=0;line<106;line++) {
        const u=line/105*2-1
        ctx.lineWidth=.44+(k===0?.19:0)
        ctx.globalAlpha=(.21+.32*(1-u*u))*(k===0?1:.68)
        ctx.beginPath()
        for(let i=0;i<=390;i++) {
          const x=i/390
          ctx.lineTo(520*x,y(x,u,k))
        }
        ctx.stroke()
      }
    }
    ctx.restore()
  }
  function resize(){
    const dpr=Math.min(devicePixelRatio*1.5,3)
    canvas.width=Math.round(canvas.clientWidth*dpr)
    canvas.height=Math.round(canvas.clientHeight*dpr)
    paint(0)
  }
  new ResizeObserver(resize).observe(canvas)
  function animate(now){
    if (!playing) return
    if(now-last>48) {paint(now/1000); last=now}
    frame=requestAnimationFrame(animate)
  }
  return active=>{
    playing=active&&!reduced.matches
    cancelAnimationFrame(frame)
    if(playing) frame=requestAnimationFrame(animate)
    else paint(0)
  }
}

export function drawBars(canvas,samples,position){
  const w=canvas.clientWidth, h=canvas.clientHeight, dpr=devicePixelRatio
  if(!w || !samples) return
  canvas.width=w*dpr
  canvas.height=h*dpr
  const ctx=canvas.getContext('2d')
  ctx.scale(dpr,dpr)
  const count=Math.floor(w/4), step=Math.floor(samples.length/count)
  const bars=[]
  for(let i=0;i<count;i++){
    let max=0
    for(let j=i*step;j<(i+1)*step;j++) max=Math.max(max,Math.abs(samples[j]))
    bars.push(max)
  }
  const peak=Math.max(.001,...bars)
  bars.forEach((value,i)=>{
    const height=3+(h-4)*Math.pow(value/peak,.7)
    ctx.fillStyle=i/count<position?'#5730de':'#9c83fb'
    ctx.beginPath()
    ctx.roundRect(i*w/count,(h-height)/2,2.5,height,2)
    ctx.fill()
  })
}
