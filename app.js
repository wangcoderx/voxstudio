import {drawVoice,drawBars} from './wave.js'
import {LiveSession} from './listen.js'
const $=id=>document.getElementById(id)
const paths={
  arrow:'M4 12h16m-6-6 6 6-6 6',
  translate:'M2 5h12M8 2v3m4 0c-1 6-4 9-9 12m2-9q2 5 6 7m1 6 5-12 5 12m-8-4h6',
  retry:'M21 11A9 9 0 1 0 18 19M21 4v7h-7',
  history:'M3 12a9 9 0 1 1 2.65 6.36M3 4v8h7M12 7v5l3 2',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9.2 9a2.9 2.9 0 1 1 4.2 2.5c-1 .5-1.4 1-1.4 2M12 17h.01',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3',
  record:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  upload:'M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  download:'M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  file:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13v3m4-5v7m4-5v3',
  bookmark:'M6 3h12a1.5 1.5 0 0 1 1.5 1.5V21l-7.5-4.3L4.5 21V4.5A1.5 1.5 0 0 1 6 3z',
  x:'M6 6l12 12M6 18 18 6',
  cloud:'M6 18H5A4.5 4.5 0 0 1 4 9a8 8 0 0 1 15 1 4 4 0 0 1 0 8h-1M12 21V11m-4 4 4-4 4 4',
  type:'M4 7V4h16v3M12 4v16M8 20h8',
  import:'M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM13 2v7h7M9 14l3-3 3 3m-3-3v7',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2a16 16 0 0 1 0 20 16 16 0 0 1 0-20',
  wave:'M2 10v4m4-8v12m4-15v18m4-13v8m4-11v14m4-9v4',
  spark:'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM18 2v6M15 5h6',
  live:'M13 2 4.5 13.5H11L9.5 22 19 10.5h-6.5z',
  lock:'M6 10h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2M7 10V7a5 5 0 0 1 10 0v3M12 15v2',
  play:'M7 4.8q0-2 1.9-.9l11 7q1.7 1.1 0 2.2l-11 7Q7 21.2 7 19.2Z',
  pause:'M6 4h4v16H6zm8 0h4v16h-4z',
  sound:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14',
  silent:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',
  back:'M7 6 11 3v6L7 6a8.4 8.4 0 1 0 9.7-.2',
  forward:'M17 6l-4-3v6l4-3a8.4 8.4 0 1 1-9.7-.2'
}
function icon(key){
  const skip=['back','forward'].includes(key)
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="'+(['play','pause'].includes(key)?'currentColor':'none')+'" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="'+paths[key]+'"/>'+
    (skip?'<text x="12" y="17.5" font-size="9" text-anchor="middle" stroke="none" fill="currentColor" font-weight="600">5</text>':'')+'</svg>'
}
document.querySelectorAll('[data-icon]').forEach(node=>node.outerHTML=icon(node.dataset.icon))
const animate=drawVoice($('art'))
const ref=new Audio(), result=new Audio()
let samples, reference, output, busy=false, preparing=false, recorder, engineError, currentJob
let voices=[],customVoices=[],activeVoice=null
let translationReady=true,languagesReady=false,modelTimer
let toastTimer
function toast(message){
  $('toast').textContent=message
  $('toast').hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('toast').hidden=true,4300)
}
function clock(seconds){
  const n=Math.max(0,Math.round(seconds||0))
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
}
async function api(path,body){
  const response=await fetch('/api/'+path,body?{method:'POST',headers:{'X-Studio':'1'},body}:{})
  const data=await response.json()
  if(!response.ok) throw Error(data.message||'请求失败')
  return data
}
let names={},targets={},detected='',translating=false,revision=0,delay,translationError=''
let liveStatus='',composing=false,audioCache=null
const liveText=()=>{
  if(!$('target').value) return $('text').value.trim()
  if(translating||translationError) return null
  return $('translated').value.trim()
}
async function blobBase64(blob){
  const bytes=new Uint8Array(await blob.arrayBuffer())
  let binary=''
  for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
  return btoa(binary)
}
async function liveRequest(text){
  const request={text,voice:activeVoice,name:$('fileName').textContent}
  if(!activeVoice){
    if(!audioCache) audioCache=blobBase64(reference)
    request.audio=await audioCache
  }
  return request
}
const statusLabels={loading:'实时：正在加载模型…',idle:'实时：聆听中',generating:'实时：生成中…',playing:'实时：正在朗读'}
const live=new LiveSession({
  getText:liveText,
  buildRequest:liveRequest,
  snapshot:()=>[$('target').value,$('text').value,$('translated').value].join('\u0000'),
  onStatus(status){
    liveStatus=status
    if($('live')) render()
  },
  onError(message){
    liveStatus=''
    toast(message)
    render()
  }
})
function setupLanguages({sources,targets:available}){
  targets=available
  const display=new Intl.DisplayNames(['zh-CN'],{type:'language'})
  names={...targets,zho_Hant:'繁体中文',yue_Hant:'粤语'}
  for(const code of sources){
    if(names[code]) continue
    const [iso,script]=code.split('_')
    names[code]=(display.of(iso)||iso)+(sources.some(c=>c!==code&&c.startsWith(iso+'_'))?' · '+script:'')
  }
  for(const [code,label] of Object.entries(targets)){
    $('source').add(new Option(label,code))
    $('target').add(new Option('翻译为'+label,code))
  }
  const others=document.createElement('optgroup')
  others.label='更多原文语言'
  for(const code of sources.filter(c=>!targets[c]).sort((a,b)=>names[a].localeCompare(names[b],'zh-CN'))){
    others.append(new Option(names[code]+' ('+code.slice(0,3)+')',code))
  }
  $('source').append(others)
}
function meta(){
  return {original:$('text').value.trim(),source:$('source').value,target:$('target').value,detected}
}
function resetTranslation(){
  clearTimeout(delay)
  revision++
  translating=false
  translationError=detected=$('translated').value=''
}
function schedule(wait=0){
  resetTranslation()
  const request=meta(),version=revision
  if(request.original&&request.target){
    translating=true
    delay=setTimeout(async()=>{
      try{
        const data=await api('translate',JSON.stringify(request))
        if(version!==revision) return
        $('translated').value=data.text
        detected=data.detected
      }catch(e){
        if(version===revision) translationError=e.message||'翻译失败，请重试。'
      }finally{
        if(version===revision){translating=false;render();live.sync()}
      }
    },wait)
  }
  render()
}
$('source').onchange=$('target').onchange=$('retry').onclick=()=>schedule()
$('translated').oninput=()=>{render();live.input()}
for(const id of ['text','translated']){
  $(id).addEventListener('compositionstart',()=>{composing=true;live.setComposing(true)})
  $(id).addEventListener('compositionend',()=>{composing=false;live.setComposing(false);if(id==='text')schedule(650)})
}
function render(){
  const locked=busy||!!recorder||preparing
  for(const button of $('voices').querySelectorAll('button[data-voice]')){
    button.disabled=locked
    button.setAttribute('aria-pressed',String(button.dataset.voice===activeVoice))
  }
  for(const button of $('voices').querySelectorAll('.voiceDelete')) button.disabled=locked
  $('saveVoice').hidden=!reference||!!recorder||preparing
  $('saveVoice').disabled=locked||!!activeVoice
  $('saveVoiceLabel').textContent=activeVoice?'已存为音色':'保存音色'
  const {target,original,source}=meta()
  const value=$('translated').value
  const long=value.length>2000
  for(const id of ['history','record','upload','remove','import','text','source','target','outFormat','outRate']) $(id).disabled=locked
  $('target').disabled=locked||!translationReady
  $('translateHint').hidden=translationReady
  $('translateHint').textContent=translationReady?'':'翻译组件未安装（可选，约 600 MB）：运行 deploy/07_install_translate.sh 后刷新页面'
  $('translation').hidden=!target
  $('editor').classList.toggle('bilingual',!!target)
  $('targetTitle').textContent=target?targets[target]+'译文':''
  $('detected').textContent=target?(source==='auto'&&detected?'识别为'+names[detected]:'原文'):''
  $('translated').disabled=locked||translating||!original||!!translationError
  $('translated').placeholder=translating?'正在本机翻译…':!original?'输入原文后自动翻译':translationError?'':'输入译文'
  $('retry').disabled=locked||translating||!original
  $('translatedCount').textContent=value.length+' / 2000'
  $('translationStatus').classList.toggle('error',!!translationError||long)
  $('translationStatus').textContent=translationError||(long?'译文超过 2000 字，请精简或分次生成':detected===target?'原文与目标语言相同':value?'可编辑，克隆时朗读此处内容':'')
  const invalid=target&&(translating||!value.trim()||long||translationError)
  $('generate').disabled=!!recorder||preparing||(!busy&&(!reference||!original||!!engineError||!!invalid))
  $('generate').innerHTML=busy?'取消生成':icon('spark')+(translating?'正在翻译…':target?'克隆'+targets[target]:'开始克隆')
  $('count').textContent=$('text').value.length+' / 2000'
  if(live.enabled&&(!reference||engineError||busy||recorder)) live.disable()
  $('live').disabled=!reference||!!engineError||busy||!!recorder||preparing
  $('live').setAttribute('aria-pressed',String(live.enabled))
  $('live').dataset.status=live.enabled?(liveStatus||'idle'):''
  $('liveLabel').textContent=live.enabled?'实时开启':'实时朗读'
  $('liveStatus').textContent=live.enabled?(statusLabels[liveStatus]||''):''
  $('refView').hidden=preparing||!!recorder||!reference
  $('drop').hidden=preparing||!!recorder||!!reference
  $('recording').hidden=!recorder
  $('preparing').hidden=!preparing
  $('format').style.visibility=output&&!busy?'visible':'hidden'
  $('message').hidden=!!output&&!busy
  if(!busy) $('message').textContent='生成后可在这里试听'
  $('download').disabled=locked||!output
  $('player').inert=busy||!output
  $('player').classList.toggle('inactive',busy||!output)
}
function bars(){
  drawBars($('bars'),samples,ref.currentTime/ref.duration||0)
}
new ResizeObserver(bars).observe($('bars'))
function progress(){
  const ratio=result.currentTime/result.duration||0
  $('seek').value=ratio*1000
  $('seek').style.setProperty('--pos',ratio*100+'%')
  $('elapsed').textContent=clock(result.currentTime)
  $('duration').textContent=clock(result.duration)
}
for(const [audio,button,range,other] of [[ref,'refPlay','refSeek',result],[result,'play','seek',ref]]){
  $(button).onclick=async ()=>{
    if(!audio.paused) return audio.pause()
    other.pause()
    try{await audio.play()}catch{toast('无法播放音频，请重新载入。')}
  }
  audio.onplay=audio.onpause=()=>{
    $(button).innerHTML=icon(audio.paused?'play':'pause')
    $(button).ariaLabel=(audio.paused?'播放':'暂停')+(audio===ref?'原始声音':'克隆声音')
    if(audio===result) animate(!audio.paused||busy)
  }
  $(range).oninput=()=>{
    if(Number.isFinite(audio.duration)) audio.currentTime=audio.duration*$(range).value/1000
  }
  audio.ontimeupdate=audio.onloadedmetadata=()=>{
    if(audio===result) return progress()
    $('refTime').textContent=clock(ref.paused&&(!ref.currentTime||ref.ended)?ref.duration:ref.currentTime)
    $('refSeek').value=ref.currentTime/ref.duration*1000||0
    bars()
  }
}
$('back').onclick=()=>result.currentTime=Math.max(0,result.currentTime-5)
$('forward').onclick=()=>result.currentTime=Math.min(result.duration,result.currentTime+5)
$('speed').onclick=()=>{
  const rates=[1,1.25,1.5,2,.75]
  const rate=rates[(rates.indexOf(result.playbackRate)+1)%rates.length]
  result.defaultPlaybackRate=result.playbackRate=rate
  $('speed').textContent=(Number.isInteger(rate)?rate.toFixed(1):rate)+'×'
}
function setVolume(){
  $('mute').innerHTML=icon(result.muted||!result.volume?'silent':'sound')
  $('volume').value=result.muted?0:result.volume*100
  $('mute').ariaLabel=$('mute').title=result.muted||!result.volume?'取消静音':'静音'
}
$('mute').onclick=()=>{
  if(!result.volume){result.volume=1;result.muted=false}
  else result.muted=!result.muted
  setVolume()
}
$('volume').oninput=()=>{
  result.volume=$('volume').value/100
  result.muted=false
  setVolume()
}
function setOutput(item){
  result.pause()
  output=item
  $('resultVoice').textContent=item.voice||'自定义'
  $('resultLang').textContent=item.translation?targets[item.translation.target]+' ·':''
  result.src='/audio/'+item.id+'/result.wav'
  result.load()
  $('duration').textContent=clock(item.duration)
  $('elapsed').textContent='00:00'
  $('seek').value=0
  $('seek').style.setProperty('--pos','0%')
  render()
}
async function saveResult(item){
  const format=$('outFormat').value, rate=Number($('outRate').value)
  const base=['VoxStudio',item.voice||'自定义',item.translation?targets[item.translation.target]:'原文',item.id].join('-')
  const link=document.createElement('a')
  link.download=base+'-'+(rate/1000)+'k.'+format
  if(format==='wav'&&rate===48000){
    link.href='/audio/'+item.id+'/result.wav'
    link.click()
    return
  }
  toast('正在转换为 '+format.toUpperCase()+' · '+(rate/1000)+' kHz…')
  const response=await fetch('/audio/'+item.id+'/export?format='+format+'&rate='+rate)
  if(!response.ok) throw Error('导出失败，请检查 FFmpeg 与外置硬盘。')
  const url=URL.createObjectURL(await response.blob())
  link.href=url
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
function voiceButton(name){
  const btn=document.createElement('button')
  btn.dataset.voice=name
  const initial=document.createElement('span')
  initial.className='initial'
  initial.textContent=name[0].toUpperCase()
  initial.setAttribute('aria-hidden','true')
  btn.append(initial,name)
  return btn
}
async function chooseVoice(name){
  preparing=true;render()
  try{
    const response=await fetch('/voices/'+encodeURIComponent(name))
    if(!response.ok) throw Error('音色不可用，请检查外置硬盘。')
    setReference(await response.blob(),name,name)
  }catch(e){toast(e.message)}
  finally{preparing=false;render()}
}
function setupVoices(list,saved=[]){
  voices=list
  customVoices=saved
  $('voices').replaceChildren()
  $('voices').hidden=!voices.length
  for(const name of voices){
    if(!customVoices.includes(name)){
      const btn=voiceButton(name)
      btn.onclick=()=>chooseVoice(name)
      $('voices').append(btn)
      continue
    }
    const cell=document.createElement('div')
    cell.className='voiceCell'
    const btn=voiceButton(name)
    btn.onclick=()=>chooseVoice(name)
    const del=document.createElement('button')
    del.className='voiceDelete'
    del.title=del.ariaLabel='删除音色 '+name
    del.innerHTML=icon('x')
    del.onclick=()=>deleteVoice(name)
    cell.append(btn,del)
    $('voices').append(cell)
  }
}
function dialogButton(label,className,action){
  const btn=document.createElement('button')
  btn.className=className
  btn.textContent=label
  btn.onclick=action
  return btn
}
function confirmDialog(title,message,label){
  return new Promise(resolve=>{
    dialog(title)
    let settled=false
    const finish=value=>{if(settled)return;settled=true;resolve(value)}
    const note=document.createElement('p')
    note.textContent=message
    const row=document.createElement('div')
    row.className='dialogActions row'
    $('dialog').addEventListener('close',()=>finish(false),{once:true})
    row.append(
      dialogButton('取消','outline',()=>{finish(false);$('dialog').close()}),
      dialogButton(label,'primary action',()=>{finish(true);$('dialog').close()}))
    $('content').append(note,row)
  })
}
function nameDialog(title,message,value){
  return new Promise(resolve=>{
    dialog(title)
    let settled=false
    const finish=result=>{if(settled)return;settled=true;resolve(result)}
    const note=document.createElement('p')
    note.textContent=message
    const input=document.createElement('input')
    input.id='voiceName'
    input.maxLength=24
    input.autocomplete='off'
    input.placeholder='例如：我的声音'
    input.value=value
    const row=document.createElement('div')
    row.className='dialogActions row'
    const ok=dialogButton('保存音色','primary action',()=>{const name=input.value.trim();finish(name);$('dialog').close()})
    ok.disabled=!input.value.trim()
    input.oninput=()=>ok.disabled=!input.value.trim()
    input.onkeydown=event=>{if(event.key==='Enter'&&!ok.disabled)ok.click()}
    $('dialog').addEventListener('close',()=>finish(null),{once:true})
    row.append(dialogButton('取消','outline',()=>{finish(null);$('dialog').close()}),ok)
    $('content').append(note,input,row)
    input.focus()
    input.select()
  })
}
async function saveAudioVoice(name,audio,overwrite=false){
  const response=await api('voices',JSON.stringify({name,audio,overwrite}))
  if(response.conflict){
    const replace=await confirmDialog('覆盖已有音色','已有名为“'+name+'”的音色，保存后将替换它的参考声音。','覆盖保存')
    if(!replace) return null
    return saveAudioVoice(name,audio,true)
  }
  return response
}
async function saveVoice(){
  if(!reference||activeVoice) return
  const name=await nameDialog('保存为我的音色','给这段参考声音起个名字，之后在音色列表里直接选用即可克隆。',$('fileName').textContent.replace(/\.[^.]+$/,'').trim().slice(0,24)||'我的音色')
  if(!name) return
  preparing=true;render()
  try{
    const result=await saveAudioVoice(name,await blobBase64(reference))
    if(!result) return
    setupVoices(result.voices,result.custom)
    activeVoice=result.saved
    audioCache=null
    $('fileName').textContent=result.saved
    toast('已保存音色“'+result.saved+'”，可直接选用')
  }catch(e){toast(e.message||'保存失败，请检查外置硬盘。')}
  finally{preparing=false;render()}
}
async function deleteVoice(name){
  const confirmed=await confirmDialog('删除音色','删除后“'+name+'”将从音色列表移除，已生成的记录不受影响。','删除音色')
  if(!confirmed) return
  try{
    const response=await fetch('/api/voices/'+encodeURIComponent(name),{method:'DELETE',headers:{'X-Studio':'1'}})
    const data=await response.json()
    if(!response.ok) throw Error(data.message||'请求失败')
    setupVoices(data.voices,data.custom)
    if(activeVoice===name){
      activeVoice=null
      audioCache=null
      if(live.enabled) live.voiceChanged()
    }
    toast('已删除音色“'+name+'”')
  }catch(e){toast(e.message||'删除失败，请检查外置硬盘。')}
  render()
}
$('saveVoice').onclick=()=>saveVoice()
$('download').onclick=async()=>{
  const item=output
  dialog('选择导出音色')
  const script=document.createElement('div')
  script.className='exportScript'
  script.dir='auto'
  script.textContent=item.text
  const note=document.createElement('p')
  const draft=$('target').value?$('translated').value:$('text').value
  note.textContent=draft.trim()===item.text?'按右侧结果的朗读稿导出 · 格式与采样率见右上角':'左侧内容已修改。此处导出下方朗读稿，如需新稿请先克隆。'
  const pending=document.createElement('span')
  pending.textContent='正在查找已生成的音色…'
  $('content').append(note,script,pending)
  let items=[]
  try{items=(await api('state')).items}
  catch{pending.textContent='无法读取生成历史，请检查本地服务。';return}
  if(!pending.isConnected||!$('dialog').open) return
  pending.remove()
  for(const voice of item.voice?voices:[null,...voices]){
    const available=voice===item.voice?item:items.find(i=>i.voice===voice&&i.text===item.text&&
      i.translation?.target===item.translation?.target&&i.translation?.original===item.translation?.original)
    const btn=voiceButton(voice||'自定义')
    btn.className='exportVoice'
    const action=document.createElement('span')
    action.textContent=available?'直接下载':'生成并下载'
    if(voice===item.voice){
      const badge=document.createElement('small')
      badge.textContent='当前结果'
      btn.append(badge)
    }
    btn.append(action)
    btn.onclick=async()=>{
      $('dialog').close()
      const sync=activeVoice===item.voice&&!!reference
      try{
        if(available){
          setOutput(available)
          await saveResult(available)
          if(sync&&voice!==activeVoice) await chooseVoice(voice)
          return
        }
        const created=await generate({voice,text:item.text,translation:item.translation})
        if(created){
          await saveResult(created)
          if(sync) await chooseVoice(voice)
        }
      }catch(e){toast(e.message||'导出失败，请检查外置硬盘。')}
    }
    $('content').append(btn)
  }
}
function setReference(blob,name,voice=null){
  activeVoice=voice
  audioCache=null
  ref.pause()
  if(ref.src.startsWith('blob:')) URL.revokeObjectURL(ref.src)
  reference=blob
  samples=null
  if(live.enabled){
    if(blob) live.voiceChanged()
    else live.disable()
  }
  if(!blob){ref.removeAttribute('src');ref.load();render();return}
  $('fileName').textContent=name
  ref.src=URL.createObjectURL(blob)
  $('refTime').textContent='00:00'
  // The local converter guarantees 16-bit, mono PCM.
  blob.arrayBuffer().then(buffer=>{
    if(reference!==blob) return
    const view=new DataView(buffer)
    let offset=12
    while(offset+8<buffer.byteLength&&view.getUint32(offset)!==0x64617461)
      offset+=8+view.getUint32(offset+4,true)
    samples=new Int16Array(buffer,offset+8)
    bars()
  })
  render()
}
async function restore(item){
  if(live.enabled) live.disable()
  preparing=true;render()
  try{
    const response=await fetch('/audio/'+item.id+'/reference-16k.wav')
    if(!response.ok) throw Error('找不到原始声音')
    setReference(await response.blob(),item.name,item.voice)
    resetTranslation()
    const t=item.translation
    $('text').value=t?.original||item.text
    $('source').value=t?.source||'auto'
    $('target').value=t?.target||''
    $('translated').value=t?item.text:''
    detected=t?.detected||''
    setOutput(item)
  }finally{preparing=false;render()}
}
async function prepare(blob,name){
  if(!blob) return
  preparing=true;render()
  try{
    if(blob.size>50*1024*1024) throw Error('请上传 50 MB 以内的录音。')
    const data=await api('prepare',blob)
    setReference(new Blob([Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0))],{type:'audio/wav'}),name)
    if(data.trimmed) toast('已选取约 11 秒的参考片段，可先试听。')
  }catch(e){toast(e.message)}
  finally{preparing=false;render()}
}
$('remove').onclick=()=>setReference(null)
$('drop').onclick=$('upload').onclick=()=>$('soundFile').click()
$('soundFile').onchange=event=>{
  const file=event.target.files[0]
  if(file) prepare(file,file.name)
  event.target.value=''
}
$('import').onclick=()=>$('textFile').click()
async function importText(file){
  if(!file) return
  if(file.size>1000000) return toast('请选择 2000 字以内的文本。')
  const value=(await file.text()).trim()
  if(!value||value.length>2000||value.includes('\u0000')) return toast('请导入 1 至 2000 字的纯文本。')
  if(value.includes('�')) return toast('请使用 UTF-8 编码的文本文件。')
  $('text').value=value
  schedule()
}
$('textFile').onchange=event=>{
  importText(event.target.files[0]).catch(()=>toast('文本读取失败'))
  event.target.value=''
}
$('text').oninput=()=>{
  if(!composing) schedule(650)
  else render()
  live.input()
}
$('live').onclick=async()=>{
  if(live.enabled){live.disable();render();return}
  if(!reference||engineError) return toast(engineError||'请先选择或上传参考声音。')
  await live.enable()
  render()
}
$('origin').ondragover=e=>{
  if(!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if(!$('upload').disabled) $('sample').classList.add('drag')
}
$('origin').ondragleave=()=>$('sample').classList.remove('drag')
$('origin').ondrop=e=>{
  const file=e.dataTransfer.files[0]
  if(!file) return
  e.preventDefault()
  $('sample').classList.remove('drag')
  if($('upload').disabled) return
  if(/\.(md|txt)$/i.test(file.name)) importText(file).catch(()=>toast('文本读取失败'))
  else prepare(file,file.name)
}
$('record').onclick=async ()=>{
  if(live.enabled) live.disable()
  ref.pause();result.pause()
  preparing=true;render()
  let stream
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true})
    const capture=new MediaRecorder(stream)
    const chunks=[]
    let discard=false
    recorder=capture
    $('timer').textContent='00:00'
    capture.ondataavailable=e=>chunks.push(e.data)
    const start=Date.now()
    const timer=setInterval(()=>{
      const seconds=(Date.now()-start)/1000
      $('timer').textContent=clock(seconds)
      if(seconds>=15&&capture.state==='recording') capture.stop()
    },150)
    capture.onstop=()=>{
      clearInterval(timer)
      stream.getTracks().forEach(track=>track.stop())
      recorder=null
      if(!discard) prepare(new Blob(chunks,{type:capture.mimeType}),'麦克风录音')
      render()
    }
    $('stop').onclick=()=>capture.stop()
    $('discard').onclick=()=>{discard=true;capture.stop()}
    capture.start()
  }catch{
    stream?.getTracks().forEach(track=>track.stop())
    recorder=null
    toast('无法使用麦克风，请允许浏览器录音或上传音频。')
  }finally{preparing=false;render()}
}
async function watch(uid,restoreAfter=false){
  busy=true
  currentJob=uid
  animate(true)
  render()
  const start=Date.now()
  try{
    while(true){
      const task=await api('job')
      if(task.id!==uid) throw Error('任务已切换，可在生成历史查看。')
      if(task.state==='cancelled'){toast('已取消生成');return}
      if(task.state==='error') throw Error(task.message)
      if(task.state==='done'){
        const item=(await api('state')).items.find(entry=>entry.id===uid)
        if(!item) throw Error('无法读取结果，请检查外置硬盘。')
        if(restoreAfter) await restore(item)
        else setOutput(item)
        toast('克隆完成，点击播放试听')
        return item
      }
      $('message').textContent='正在生成'+(task.total>1?' 第 '+task.current+' / '+task.total+' 段':'语音')+'  ·  '+clock((Date.now()-start)/1000)
      await new Promise(resolve=>setTimeout(resolve,620))
    }
  }finally{busy=false;currentJob=null;animate(false);render()}
}
$('generate').onclick=()=>generate()
async function generate(request){
  try{
    if(busy){
      if(currentJob) await api('cancel',currentJob)
      return
    }
    if(live.enabled) live.disable()
    busy=true;render()
    $('message').textContent='正在加载本地模型…'
    ref.pause();result.pause()
    if(!request){
      const translation=$('target').value?meta():null
      const text=translation?$('translated').value:$('text').value
      request={name:$('fileName').textContent,text,voice:activeVoice,translation}
      if(!activeVoice) request.audio=await blobBase64(reference)
    }
    const {id}=await api('generate',JSON.stringify(request))
    if(innerWidth<791) $('result').scrollIntoView({behavior:'smooth'})
    return await watch(id)
  }catch(e){busy=false;render();toast(e.message||'无法连接本地服务。')}
}
function dialog(title){
  $('dialogTitle').textContent=title
  $('content').replaceChildren()
  $('dialog').showModal()
}
$('close').onclick=()=>$('dialog').close()
$('dialog').onclick=e=>{
  const box=$('dialog').getBoundingClientRect()
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom) $('dialog').close()
}
$('help').onclick=()=>{
  dialog('使用帮助')
  $('content').innerHTML='<strong>准备原始声音</strong><p>在已配置的本地音色中选择，点击波形旁的播放键试听。也可以录制 5–15 秒清晰的单人讲话，或上传 WAV、MP3、M4A 等音频。录音满 15 秒自动结束。上传文件最大 50 MB、最长 10 分钟，超过 15 秒会自动截取约 11 秒。</p><strong>保存我的音色</strong><p>上传或录制好参考声音后，点击文件名旁的“保存音色”并命名，音频会保存到外置硬盘 VoxCPM2/voices/studio 目录，以后打开页面可直接在音色列表里选用，无需重新上传。自定义音色可点击其右侧的 × 删除；Anh、Phoung、wang 为内置音色，不可删除或覆盖。</p><strong>输入想听的内容</strong><p>直接输入文字，或导入 UTF-8 格式的 TXT、MD 文件。默认按原文朗读。要换语言，在右侧下拉框选择“翻译为越南语”等选项。短句识别有误时，请在左侧手动选择原文语言。</p><strong>检查译文</strong><p>本地 NLLB-200 会自动翻译。请核对人名、数字和语气，直接修改译文后再克隆。更改原文、语言或重新翻译会覆盖手动编辑。翻译模型仅限非商业使用（CC BY-NC 4.0）。</p><strong>实时朗读</strong><p>点击“实时朗读”后，输入或追加文字并在停顿约 0.6 秒后自动用所选音色试听。试听按句排队，不重复已播内容；修改已读文字、切换音色或关闭模式会停止过时的播放。开启时不会自动朗读已有稿件，翻译完成后朗读可编辑的译文。实时试听不写入生成历史，正式导出仍使用“开始克隆”。</p><strong>试听与下载</strong><p>点击开始克隆。长文会分段生成并自动拼接。右上角可选择导出格式（WAV、MP3、FLAC、M4A）和采样率（48 / 44.1 / 24 / 16 kHz），下载时由本机 FFmpeg 自动转换，历史与试听仍使用 48 kHz 原始 WAV。右侧保留最近一次完成的结果，修改输入后可再次生成。点击“选择音色并导出”，可按右侧已生成的朗读稿换音色下载。左侧修改过的稿件需先重新克隆。倍速仅用于试听。</p><strong>本地存储</strong><p>原文、朗读稿和对应的参考声音保存在外置硬盘 VoxCPM2/outputs 目录。请在使用时保持硬盘连接。</p>'
}
$('history').onclick=async()=>{
  try{
    const {items}=await api('state')
    dialog('生成历史')
    if(!items.length) $('content').textContent='还没有生成记录。'
    for(const item of items){
      const entry=document.createElement('button')
      entry.className='entry'
      const title=document.createElement('span')
      title.textContent=item.text
      const info=document.createElement('small')
      const t=item.translation
      info.textContent=(t?names[t.detected||t.source]+' → '+targets[t.target]+' · ':'')+new Date(item.time).toLocaleString('zh-CN')+' · '+clock(item.duration)+' · '+item.name
      entry.append(title,info)
      entry.onclick=()=>{
        $('dialog').close()
        restore(item).catch(e=>toast(e.message))
      }
      $('content').append(entry)
    }
  }catch{toast('无法读取历史，请检查本地服务。')}
}
function modelSize(bytes){
  return (Math.max(0,Number(bytes)||0)/1e9).toFixed(2)+' GB'
}
function applyState(state){
  if(!languagesReady&&state.languages){
    setupLanguages(state.languages)
    languagesReady=true
  }
  setupVoices(state.voices||[],state.custom||[])
  translationReady=state.translation?.ready!==false
  engineError=state.error
  $('online').classList.toggle('ready',!engineError)
  $('status').textContent=engineError?'引擎不可用':'本地引擎就绪'
}
function drawSetupModels(info,state){
  const error=state?.error||''
  const run=info.download||{}
  const running=['running','verifying','starting'].includes(run.state)
  const show=!info.ready||(!!error&&info.ready)
  $('setup').hidden=!show
  if(!show){$('setupProgress').hidden=true;return}
  if(!info.ready){
    const remain=info.total-info.have
    $('setupText').textContent='本地推理需要两份 VoxCPM2 模型（共 '+modelSize(info.total)+'），下载后可完全离线使用；支持断点续传与镜像回退。'+(error?' 当前引擎提示：'+error:'')
    $('setupStart').hidden=false
    $('setupStart').disabled=running
    $('setupStart').textContent=running?'正在下载…':(info.have>0?'继续下载（剩余 '+modelSize(remain)+'）':'下载模型（'+modelSize(remain)+'）')
    $('setupProgress').hidden=!(running||info.have>0||run.state==='error'||run.state==='cancelled')
    const pct=info.total?Math.min(100,info.have/info.total*100):0
    $('setupBar').style.width=pct.toFixed(1)+'%'
    $('setupCancel').hidden=!running
    const mirror=run.endpoint?run.endpoint.replace(/^https?:\/\//,''):''
    $('setupStatus').textContent=running
      ?(run.state==='verifying'?'正在校验 '+run.current+'…':'正在下载 '+(run.current||'模型')+(mirror?'（'+mirror+'）':'')+' · '+modelSize(info.have)+' / '+modelSize(info.total)+' · '+pct.toFixed(0)+'%')
      :run.state==='error'?'下载失败：'+(run.error||'未知错误')+'（断点已保留，可继续下载）'
      :run.state==='cancelled'?'已暂停，点击继续下载将从断点恢复'
      :'已下载 '+modelSize(info.have)+' / '+modelSize(info.total)
  }else{
    $('setupText').textContent=error||'引擎尚未就绪。'
    $('setupStart').hidden=true
    $('setupProgress').hidden=true
  }
}
async function refreshEngine(){
  const state=await api('state')
  applyState(state)
  let info=null
  try{info=await api('models')}catch{}
  if(info) drawSetupModels(info,state)
  return {state,info}
}
function watchModels(){
  clearTimeout(modelTimer)
  modelTimer=setTimeout(async()=>{
    try{
      const info=await api('models')
      const state=await api('state')
      applyState(state)
      drawSetupModels(info,state)
      if(info.ready){
        await refreshEngine()
        render()
        if(!engineError) toast('模型下载完成，本地引擎就绪')
        return
      }
      if(['running','verifying','starting'].includes(info.download?.state)) watchModels()
    }catch{watchModels()}
  },900)
}
$('setupStart').onclick=async()=>{
  try{
    const info=await api('models/download','{}')
    drawSetupModels(info,null)
    watchModels()
  }catch(e){toast(e.message||'无法开始下载，请检查数据目录写入权限。')}
}
$('setupCancel').onclick=async()=>{
  try{
    const info=await api('models/cancel','{}')
    const state=await api('state')
    drawSetupModels(info,state)
  }catch{}
}
async function init(){
  preparing=true;render()
  try{
    const {state,info}=await refreshEngine()
    if(info&&!info.ready&&['running','verifying','starting'].includes(info.download?.state)) watchModels()
    if(state.error) toast(state.error)
    if(state.items.length) await restore(state.items[0])
    else if(voices.length) await chooseVoice(voices[0])
    if(state.job.state==='running') await watch(state.job.id,true)
  }catch(e){toast('无法读取数据，请检查本地服务后刷新。')}
  finally{preparing=false;render()}
}
init()
