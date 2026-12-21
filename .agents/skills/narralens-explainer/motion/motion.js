// OpenFilm page recipes. Pure seek: geometry depends only on the supplied time and data.
function install(key,d){
  const svg=document.querySelector('svg'),colors=['#69e4cc','#ffba74','#a6b8ff','#f58d9a'],white='#f6f5e9',gray='#adc4cd',ink='#0d202b'
  const {brands,months,sales=[],orders,channels,bubble,years}=d
  const totals=sales.map(r=>r.reduce((a,b)=>a+b)),last=sales.at(-1),peak=Math.max(...totals)
  const clamp=x=>Math.max(0,Math.min(1,x)),mix=(x,y,t)=>x+(y-x)*t
  const ease=t=>t*t*(3-2*t),fmt=x=>Number(x.toFixed(1))
  function node(tag,attributes,text){
    const n=document.createElementNS(svg.namespaceURI,tag)
    for(const [k,v] of Object.entries(attributes))n.setAttribute(k,v)
    if(text!=null)n.textContent=text
    svg.append(n)
    return n
  }
  function txt(x,y,label,size=24,fill=white,anchor='start',weight=400){
    return node('text',{x,y,fill,'font-size':size,'font-weight':weight,'text-anchor':anchor},label)
  }
  const dot=(cx,cy,r,fill,opacity=1)=>node('circle',{cx,cy,r,fill,opacity})
  const rule=(x1,y1,x2,y2,stroke='#304956',width=1)=>node('line',{x1,y1,x2,y2,stroke,'stroke-width':width})
  const path=(d,fill,stroke='none',w=1)=>node('path',{d,fill,stroke,'stroke-width':w,'stroke-linejoin':'round'})
  const bar=(x,y,width,height,fill)=>node('rect',{x,y,width,height,fill,rx:6})
  function header(name,title,unit){
    txt(60,52,'NARRALENS    /    '+name,21,colors[0],'start',700)
    txt(1220,52,d.source,20,gray,'end')
    txt(60,121,title,44,white,'start',700)
    txt(1220,117,unit,23,gray,'end')
    rule(60,151,1220,151)
  }
  function legend(values){
    brands.forEach((n,i)=>{dot(95+i*285,661,8,colors[i]);txt(116+i*285,670,n+'   '+values[i],24)})
  }
  function clock(p,n){
    const z=p*(n-1),i=Math.min(n-2,Math.floor(z))
    return [i,ease(z-i)]
  }
  const x=i=>100+i*96
  const charts={
    selection(p){
      const {title,groups,caption,page}=d
      const n=groups[0][1]+groups[1][1], cols=Math.ceil(Math.sqrt(2*n)), step=Math.min(720/cols,350/Math.ceil(n/cols))
      header('剪辑室    /    0'+page,title,'每个点代表一份素材')
      for(let i=0;i<n;i++){
        const j=i<groups[0][1]?0:1, u=ease(clamp(2*p-i/n))
        const x=82+i%cols*step,y=239+Math.floor(i/cols)*step
        dot(x,y,step*.32,'#304956')
        dot(x,y,step*.32*u,colors[j])
      }
      groups.forEach(([label,value],j)=>{
        const u=ease(clamp((p-.32*j)*1.8))
        txt(870,238+180*j,label,31,gray)
        txt(870,322+180*j,value,80,colors[j],'start',700).setAttribute('opacity',u)
        bar(870,346+180*j,320,7,'#304956')
        bar(870,346+180*j,320*value/n*u,7,colors[j])
      })
      rule(60,605,1220,605)
      txt(640,672,caption,34,white,'middle',700)
    },
    race(p){
      header('01    排名变化','谁在领跑？','月销售额 · 万元')
      const [i,u]=clock(p,12),max=Math.max(...sales.flat())
      const rank=row=>brands.map((_,j)=>j).sort((a,b)=>row[b]-row[a]||a-b)
      const a=rank(sales[i]),b=rank(sales[i+1])
      txt(1200,229,months[i+(u>=.5)],46,colors[0],'end',700)
      brands.forEach((n,j)=>{
        const v=mix(sales[i][j],sales[i+1][j],u),w=v/max*740
        const y=233+mix(a.indexOf(j),b.indexOf(j),u)*101
        bar(208,y,w,53,colors[j]);txt(184,y+37,n,28,white,'end')
        txt(225+w,y+38,fmt(v),30,white,'start',700)
      })
      txt(65,675,'各月之间为过渡动画，停在月末读数。',22,gray)
    },
    morph(p){
      header('02    同一组数','占了多少？再看相差多少。',months[11]+'销售额 · 万元')
      const a=d3.pie().sort(null)(last),u=ease(clamp((p-.12)/.49)),v=ease(clamp((p-.63)/.35))
      a.forEach(({startAngle,endAngle},j)=>{
        const points=[]
        for(const k of [0,1])for(let i=0;i<=60;i++){
          // Open the ring into one proportional strip, then separate and rescale.
          const f=k?i/60:1-i/60,angle=mix(startAngle,endAngle,f)-Math.PI
          const bend=(1-u)*Math.PI,arc=mix(158.5*Math.PI,330,u)
          const a=angle*(1-u),offset=(.5-k)*mix(87,54,u)
          const dx=bend<1e-6?angle*330/Math.PI:arc*Math.sin(a)/bend
          const dy=bend<1e-6?0:arc*(1-Math.cos(a))/bend
          const center=413+arc*Math.sin(bend/2)**2/(bend||1)
          points.push([mix(415+dx+offset*Math.sin(a),202+f*last[j]/Math.max(...last)*535,v),
            mix(center-dy+offset*Math.cos(a),232+j*103+(1-k)*54,v)])
        }
        path(d3.line()(points)+'Z',colors[j],ink,2)
        dot(820,261+j*103,9,colors[j]);txt(842,271+j*103,brands[j],27)
        txt(1100,271+j*103,fmt(last[j]/totals[11]*100)+'%',28,gray,'end')
        txt(1210,271+j*103,fmt(last[j]),32,colors[j],'end',700)
      })
    },
    unit(p){
      const count=channels.reduce((a,b)=>a+b[1],0)
      header('03    单位图','回来的顾客，从哪里来？','每点 1 人 · 共 '+count+' 人')
      let k=0
      const u=ease(clamp(p*2)),v=clamp((p-.55)*3)
      channels.forEach(([name,n,repeat],i)=>{
        for(let j=0;j<n;j++,k++)dot(mix(474+k%12*30,140+i*390+j%8*31,u),mix(240+Math.floor(k/12)*30,264+Math.floor(j/8)*37,u),11,j<repeat||!v?colors[0]:'#48717e',j<repeat?1:1-v*.46)
        if(u===1){txt(245+i*390,220,name,28,white,'middle');txt(245+i*390,529,v?'复购 '+repeat+' / '+n:n+' 人',29,colors[0],'middle')}
      })
      txt(640,652,v?'亮点代表复购顾客':'同一批顾客，按首次购买渠道分组',26,gray,'middle')
    },
    bubble(p){
      header('04    动态气泡','投入增加，利润也跟着涨吗？','万元 · 面积表示销售额')
      const [i,u]=clock(p,years.length),max=[0,1,2].map(k=>Math.max(...bubble.flat().map(r=>r[k])))
      const X=v=>110+v/max[0]*955,Y=v=>570-v/max[1]*315
      for(let k=0;k<5;k++){
        const v=k/4
        rule(110,Y(v*max[1]),1140,Y(v*max[1]))
        txt(90,Y(v*max[1])+7,fmt(v*max[1]),19,gray,'end');txt(X(v*max[0]),602,fmt(v*max[0]),19,gray,'middle')
      }
      txt(64,201,'利润',22);txt(1140,602,'投入',22);txt(1200,211,years[i+(u>=.5)],42,white,'end')
      legend(brands.map((_,j)=>{
        const [a,b,c]=bubble[i][j].map((v,k)=>mix(v,bubble[i+1][j][k],u))
        path(d3.line()([...bubble.slice(0,i+1).map(r=>[X(r[j][0]),Y(r[j][1])]),[X(a),Y(b)]]),'none',colors[j],3)
        dot(X(a),Y(b),Math.sqrt(c/max[2])*54,colors[j],.86)
        return fmt(c)
      }))
    },
    stream(p){
      header('05    流图','哪几个月，销售最集中？','厚度表示月销售额 · 万元')
      const z=p*11,i=Math.floor(z),rows=sales.slice(0,i+1)
      if(i<11)rows.push(sales[i].map((v,k)=>mix(v,sales[i+1][k],z-i)))
      const X=(_,k)=>x(Math.min(k,z)),Y=v=>394-v*396/peak
      d3.stack().keys([0,1,2,3]).offset(d3.stackOffsetSilhouette)(rows).forEach((series,k)=>{
        path(d3.area().x(X).y0(v=>Y(v[0])).y1(v=>Y(v[1]))(series),colors[k],ink,2)
      })
      months.forEach((m,j)=>txt(x(j),613,m,20,gray,'middle'))
      legend(rows.at(-1).map(fmt))
    },
    rose(p){
      header('06    玫瑰图','一年的高峰在哪一月？','半径表示销售额 · 万元')
      const j=totals.indexOf(peak),step=Math.PI/6
      totals.forEach((v,i)=>{
        const angle=i*step,r=v/peak*183*ease(clamp((p*14-i)/3))
        path(d3.arc()({startAngle:angle-step*.48,endAngle:angle+step*.48,innerRadius:0,outerRadius:r}),i===j?colors[1]:colors[0]).setAttribute('transform','translate(402,433)')
        txt(402+236*Math.sin(angle),440-236*Math.cos(angle),months[i],22,white,'middle')
      })
      if(p===1){txt(840,330,months[j]+' 达到峰值',32);txt(840,433,peak+' 万元',65,colors[1],'start',700)}
    },
    swarm(p){
      header('07    蜂群图','一笔典型订单，等于平均数吗？','每点 1 笔订单 · 元')
      const X=v=>100+v/Math.max(...orders)*1060,placed=[]
      const mean=orders.reduce((a,b)=>a+b)/orders.length
      const sorted=orders.slice().sort((a,b)=>a-b)
      sorted.forEach((v,k)=>{
        const a=X(v)
        let n=0,y=0
        while(placed.some(([xx,yy])=>(xx-a)**2+(yy-y)**2<18**2)){
          n++;y=Math.ceil(n/2)*18*(n%2?1:-1)
        }
        if(Math.abs(y)>162)throw Error('订单过密，请分面展示')
        placed.push([a,y]);dot(a,417+y,8,colors[0],clamp(p*1.75*orders.length-k))
      })
      for(let k=0;k<=5;k++){
        const v=k/5*sorted.at(-1)
        txt(X(v),636,fmt(v),22,gray,'middle')
      }
      if(p>.65){
        rule(X(mean),245,X(mean),603,colors[1],3)
        txt(X(mean),221,'平均 '+fmt(mean)+' 元',26,colors[1],'middle')
        const cluster=sorted.map(v=>sorted.filter(w=>w>=v&&w<v+30)).sort((a,b)=>b.length-a.length)[0]
        txt(1210,220,cluster[0]+'–'+cluster.at(-1)+' 元聚集 '+cluster.length+' 笔',25,white,'end')
      }
    },
    line(p){
      header('08    描线折线','增长是从什么时候开始加速的？','月销售额 · 万元')
      const z=11*p,i=Math.floor(z),Y=v=>583-v*300/peak
      const v=mix(totals[i],totals[Math.min(i+1,11)],z-i)
      for(let k=0;k<=4;k++){
        const a=k*peak/4
        rule(100,Y(a),1160,Y(a));txt(82,Y(a)+7,fmt(a),19,gray,'end')
      }
      months.forEach((m,k)=>txt(x(k),631,m,21,gray,'middle'))
      path(d3.line()([...totals.slice(0,i+1).map((a,k)=>[x(k),Y(a)]),[x(z),Y(v)]]),'none',colors[0],6)
      for(const r of [27,17,8])dot(x(z),Y(v),r,colors[0],r===8?1:.15)
      txt(x(z),Y(v)-33,fmt(v),32,white,'middle',700)
      const k=d.event.index
      if(z>=k){dot(x(k),Y(totals[k]),7,colors[1]);txt(x(k),202,d.event.label,24,colors[1],'middle')}
    }
  }
  function frame(t){
    svg.replaceChildren()
    charts[key](clamp((t-.32)/4.1))
  }
  window.film={width:1280,height:720,duration:6,ready:document.fonts.ready,frame}
  frame(0)
}
