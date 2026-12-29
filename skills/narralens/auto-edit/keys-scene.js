// A deterministic paper theatre for the night editor story. No project code or URLs.
window.mountKeysScene = function (root, lines, durations) {
  const ink='#191d32',night='#283255',blue='#556ec5',gold='#ffc352',cream='#ffefcc',
        red='#ff634b',mint='#80dbbc',paper='#e9d6ba'
  const safe=x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  const ease=x=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,x)))
  const sprite=(x,y,a,s,body)=>'<g transform="translate('+x+' '+y+') rotate('+a+') scale('+s+')">'+body+'</g>'
  const path=(d,c)=>'<path d="'+d+'" fill="'+c+'"/>'
  const bar=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>'
  const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'
  const label=(x,y,t,c,size,anchor='middle')=>'<text x="'+x+'" y="'+y+'" fill="'+c+'" font-size="'+size+'" text-anchor="'+anchor+'" font-weight="bold">'+safe(t)+'</text>'
  function keys(angle) {
    const teeth='M-22 35H22V205H67V244H24V274H57V318H-22Z'
    const one=(a,c)=>sprite(0,0,a,1,path(teeth,c)+dot(0,44,58,c)+dot(0,30,19,ink))
    return dot(0,-39,87,cream)+dot(0,-39,71,ink)+one(angle+24,red)+one(angle-22,gold)+
      path('M-56 -8 Q0 62 56 -8 L50 -21 Q0 40 -50 -21Z',cream)
  }
  const sheet=(t,c=cream)=>path('M-177 -100L171 -106L181 90L-179 103Z',ink)+
    path('M-187 -116L156 -121L169 80L-184 89Z',c)+bar(-155,-86,51,10,red)+
    bar(-155,37,233,6,ink)+label(-8,4,t,ink,t.length>6?32:44)
  function city(u){
    let v=dot(1510,245,141,gold)+dot(1460,203,125,night)
    for(let i=0;i<12;i++){
      const y=385+(i*79)%224,x=173*i-42*u
      v+=bar(x,y,180,620,ink)
      for(let k=0;k<9;k++)if((i*5+k*7)%4<2)v+=bar(x+14+48*(k%3),y+23+Math.floor(k/3)*50,30,19,(i+k)%3?blue:gold)
    }
    return v
  }
  function editor(blink,head){
    return path('M-188 337L-152 132Q-105 54 51 80L136 136L242 337Z',blue)+
      sprite(0,0,head,1,path('M-72 82L-90 168L24 174L34 56Z',gold)+
      path('M-93 -100Q12 -168 92 -95L93 -10L133 13L93 29Q90 125 -27 97L-98 50Z',cream)+
      path('M-110 67L-145 -73L-93 -170L-9 -149L21 -186L127 -134L106 -71L0 -81L-43 2L-61 18Z',ink)+
      dot(-65,16,29,red)+dot(69,-15,35,ink)+dot(69,-15,29,cream)+bar(-43,-23,79,8,ink)+
      bar(72,-18,10,blink?3:16,ink)+bar(58,54,27,6,ink))
  }
  function paint(text,u){
    const a=ease(u*2),b=ease(2*u-.6),s=Math.sin(u*6),swing=35*Math.sin(u*11)*Math.exp(-1.8*u)
    const has=re=>re.test(text)
    let bg=night,art='',tag='编辑部夜话   /   情境演绎'
    if(has(/四成|实验|秒表|职业写作|桌上/)&&!has(/我编/)){
      bg=cream;tag='职业写作实验   /   2023   ·   MIT News'
      if(has(/四成/)){
        art=label(175,398,'对照组',ink,47,'start')+bar(460,333,1140,84,night)+
          label(175,580,'工具组',ink,47,'start')+bar(460,515,1140-456*a,84,blue)+
          label(1380,592,'−40%',red,104)+label(970,725,'任务平均用时   ·   以对照组为基准',ink,39)
      }else{
        const x=has(/下班/)?1370:506
        art=bar(x-48,245,96,80,ink)+dot(x,552,264,ink)+dot(x,552,239,paper)+
          sprite(x,552,280*a,1,bar(-8,-207,16,209,red))+dot(x,552,22,ink)
        for(let i=0;i<12;i++)art+=sprite(x,552,30*i,1,bar(-5,-226,10,27,ink))
        art+=sprite(x>900?495:1170,557,-8+6*b,1.8,sheet(has(/桌上/)?'下一份？':has(/下班/)?'体感 ？':'写作任务',gold))
        if(has(/桌上/))art+=sprite(1430,900-296*b,13,1.5,sheet('加急',mint))
      }
    }else if(has(/标题|三稿|九条|两版|成本很低|夸张|失实|无聊|达标|拍板|花哨|后面会|数量|你猜/)&&!has(/全关/)){
      bg=has(/失实|夸张|无聊/)?red:blue
      const pick=has(/达标|花哨|后面会|拍板/)
      const n=has(/九条|两版|数量/)?9:has(/生成一句|你猜/)?1:3
      const focus=has(/夸张/)?0:has(/无聊/)?1:has(/失实/)?2:-1
      for(let i=0;i<n;i++){
        const x=n===1?920:478+i%3*482,y=n===9?320+Math.floor(i/3)*211:501
        const title=focus>=0?['辞职','下班','加班'][i]:pick?['准确','更响亮','更俏皮'][i]:'稿 '+(i+1)
        const show=ease((u-i*.044)*3)
        art+=sprite(x,y-700*(1-show)+(pick&&i>0?(has(/惦记|达标/)?698:has(/拍板/)?-95:118)*b:0),i%2?6:-5,
          n===9?.91:n===1?2.15:i===focus?1.35:1.08,sheet(title,i===focus?gold:pick&&!i?mint:cream))
      }
      if(focus>=0)art+=sprite(474+482*focus,565,-12,1.4*b,label(0,32,['太夸张','太无聊','失实'][focus],red,56))
      if(n===9&&has(/两版/))art+=label(935,534,'× 3',red,171)
      else if(n===9)art+=sprite(380+478*(Math.floor(8.99*u)%3),278+210*Math.floor(2.99*u),-20,.72,keys(swing))
      if(has(/拍板/)) art+=label(970,801,'重要稿件 · 逐项核实',cream,52)
      else if(has(/惦记/)) art+=sprite(1250,493,4,1.62,sheet('收工',gold))
      else if(n===3&&focus<0)art+=sprite(913+380*s,274,-15,.71,keys(swing))
    }else if(has(/错字|圈出|原句|改成.*至|只改/)){
      bg=mint
      const zoom=has(/放大/)?1+.49*a:has(/只改/)?0.7:1
      art=sprite(894,530,has(/保存/)?3:-3,zoom,path('M-574 -255L580 -232L568 240L-599 222Z',cream)+
        label(0,39,has(/保存/)&&b>.35?'截至目前':'截止目前',ink,155)+
        bar(-140,79,135*a,18,red)+bar(-356,-169,155,17,blue))
      if(has(/只改/))art+=sprite(1330,557,8,1.1,sheet('只改错字',gold))
      else if(has(/放大/))art+=dot(780,549,166,ink)+dot(780,549,148,cream)+label(780,604,'止',red,160)
      else art+=sprite(1500-510*a,294+120*a,-42,1,path('M-15 24L0 -54L24 24V354H-15Z',red)+bar(-15,303,39,27,ink))
    }else if(has(/半小时|二十分钟|一小时|多久|问他|小说/)&&!has(/同样/)){
      bg=gold
      if(has(/坐过|小说/)){
        art=bar(0,189,1920,710,night)+city(u*5)+sprite(842,549,0,1.05,editor(false,9*s))+
          sprite(1008,732,9,1.2,sheet('下一章',red))
        if(has(/小说/))art=bar(0,189,1920,720,ink)+sprite(911,662,-8+4*b,2.18,sheet('下一章',gold))+
          label(961,302,'还想再读一页……',cream,56)
        else {
          for(let i=0;i<5;i++)art+=bar(i*625-600*u,189,38,710,cream)
          if(has(/整整一小时/ )&&lines.some(t=>/二十分钟.*三篇/.test(t)))art+=sprite(1400-80*b,362,-3,1.28,sheet('共 60 分钟',mint))
        }
      }else if(lines.some(t=>/以前.*一篇.*半小时/.test(t))&&lines.some(t=>/二十分钟.*三篇/.test(t))){
        // Same scale for both shifts. Keep the arithmetic reveal ahead of the train cut.
        tag='编辑部夜话   /   假设场景'
        const first=has(/以前/),quiz=has(/多久/)
        const strip=(x,y,w,c,copy)=>bar(x,y,w,105,ink)+bar(x-6,y-7,w,105,c)+label(x+w/2,y+63,copy,ink,48)
        art=label(220,380,'以前',ink,52)+strip(368,310,600,cream,'一篇  ·  30 分钟')
        if(!first){
          art+=label(220,589,'现在',ink,52)
          for(let i=0;i<3;i++){
            const slide=quiz?1:ease((u-i*.19)*4)
            art+=sprite(368+400*i,519+450*(1-slide),0,1,strip(0,0,400,mint,'20 分钟'))
          }
          if(quiz)art+=bar(368,671,1200*a,6,ink)+label(968,790,b>.5?'合计 60 分钟':'合起来 ？',ink,71)
        }
      }else art=sprite(960,520,-4,1.75,sheet('用时 ？'))
    }else {
      art=city(u)
      const leave=has(/背着包|省下的时间|又响|全关|合上/)
      if(has(/省下的时间/)){
        art=bar(758,200,410,700,gold)+path('M758 200L1054 292V790L758 899Z',blue)+dot(993,568,19,cream)
        art+=sprite(1034,577,0,0.53,keys(swing))
        art+=path('M758 899L1250 899L1168 824H758Z',cream)
      }else if(has(/钥匙|下班。/)){
        art+=sprite(865,403+25*s,-9,1.37,keys(swing))
        for(let i=0;i<3;i++)art+=sprite(1032,345,30*i-46,1,bar(40+54*b,0,120*a,18,cream))
      }else{
        art+=sprite(690-(leave?880*b:0),505,0,1.1,editor(u>.4&&u<.46,9*s))
        art+=bar(0,823,1920,120,paper)+sprite(1140,805,leave?-70*b:-6,1,
          path('M-70 0L0 -340H508L437 0Z',blue)+dot(226,-170,34,cream))+bar(787,801,800,22,cream)
        if(!leave)art+=sprite(1515,215+82*a,8,1,sheet(has(/待办/)?'待办 +1':has(/提交/)?'已提交':'再想想？',gold))
      }
    }
    const fg=bg===red||bg===cream||bg===mint||bg===gold?ink:cream
    const size=Math.min(69,Math.floor(1660/Math.max(1,[...text].length)))
    return bar(0,0,1920,1080,bg)+art+bar(0,0,1920,189,bg)+
      label(112,78,tag,fg,32,'start')+bar(111,107,75,10,bg===red?ink:red)+
      bar(0,899,1920,181,ink)+label(960,1011,text,cream,size)
  }
  root.innerHTML='<svg viewBox="0 0 1920 1080" width="1920" height="1080" font-family="WenQuanYi Zen Hei"></svg>'
  return {seek(t){
    let i=0
    while(i<lines.length-1&&t>=durations[i])t-=durations[i++]
    root.firstChild.innerHTML=paint(lines[i],Math.max(0,Math.min(1,t/durations[i])))
  }}
}
