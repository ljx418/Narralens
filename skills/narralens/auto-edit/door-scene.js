/**
 * 门口纸雕场景 · 本机 27B 观点片《省下来的时间归谁》
 *
 * Contract:
 *   window.mountDoorScene(root, lines, durations) -> { seek(seconds) }
 *
 * Guarantees:
 *   - 纯确定性 seek(seconds)：乱序、重复、重入调用对同一时间戳产出完全相同的 SVG DOM 与像素。
 *   - 纯 SVG DOM（createElementNS + setAttribute），不解析原始 HTML，无计时器、无随机数、无外链。
 *   - 1920x1080；所有纸雕严格收在 y=852 以上，y=860..1080 字幕安全区保持纯净。
 *   - 基础图层只画物件与动作。生产档另加逐句字幕与假想对话。
 *   - 斜射的夕照光带贯穿全片，位置随全片进度推进，构成时间切片。
 *   - 按文案语义路由到 11 个叙事有别的镜头，门口与桌前反打；绝不按固定序号硬编码。
 */
(function (globalScope) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  // 字幕安全线在 y=860；所有纸雕再往上收 8px，留出余量
  var ART_BOTTOM = 852;

  var PALETTE = Object.freeze({
    wall: '#1F3B33',
    wallDesk: '#24423A',
    wallDim: '#182E28',
    wallDeep: '#152A25',
    plinth: '#12211D',
    floor: '#2B4A40',
    frame: '#6B432B',
    frameDeep: '#4E2F1D',
    door: '#7A4E33',
    doorDeep: '#5C3A25',
    sun: '#F2A65A',
    sunLight: '#F8CD8C',
    lace: '#D1412B',
    laceDeep: '#A62F1E',
    ink: '#101A17',
    paper: '#EFE6D6',
    paperShade: '#D8CCB6',
    wood: '#8A5A3C',
    woodDeep: '#6B432B',
    woodLight: '#A9744E',
    metal: '#C9C2B4',
    skin: '#E8C7A6',
    cloth: '#3E5C74',
    clothDeep: '#2C4357',
    shoe: '#D9D2C4',
    shadow: 'rgba(6,14,12,0.30)',
  });

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function ease(x) { var t = clamp(x, 0, 1); return 0.5 - 0.5 * Math.cos(Math.PI * t); }
  function merge(a, b) {
    if (b) { for (var k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; } }
    return a;
  }

  function el(name, attrs, parent) {
    var node = globalScope.document.createElementNS(SVG_NS, name);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, String(attrs[k]));
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }
  function group(g, transform) { return el('g', transform ? { transform: transform } : null, g); }
  function rect(g, x, y, w, h, fill, extra) {
    return el('rect', merge({ x: x, y: y, width: w, height: h, fill: fill }, extra), g);
  }
  function circle(g, cx, cy, r, fill, extra) {
    return el('circle', merge({ cx: cx, cy: cy, r: r, fill: fill }, extra), g);
  }
  function poly(g, pts, fill, extra) {
    var s = pts.map(function (p) { return p[0].toFixed(2) + ',' + p[1].toFixed(2); }).join(' ');
    return el('polygon', merge({ points: s, fill: fill }, extra), g);
  }
  function path(g, d, fill, extra) { return el('path', merge({ d: d, fill: fill }, extra), g); }
  function stroke(g, x1, y1, x2, y2, color, width) {
    return el('line', {
      x1: x1, y1: y1, x2: x2, y2: y2, stroke: color,
      'stroke-width': width, 'stroke-linecap': 'round',
    }, g);
  }
  // 纸雕：先落一层错位暗影，再落纸面
  function cut(g, d, fill, extra) {
    path(g, d, PALETTE.shadow, { transform: 'translate(6 8)' });
    return path(g, d, fill, extra);
  }
  function boxPath(x, y, w, h) {
    return 'M' + x + ' ' + y + 'H' + (x + w) + 'V' + (y + h) + 'H' + x + 'Z';
  }
  // 手臂：两端点明确，方便把整条手臂留在画面内
  function limb(g, x1, y1, x2, y2, w, fill) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len = Math.sqrt(dx * dx + dy * dy);
    var ang = Math.atan2(dy, dx) * 180 / Math.PI - 90;
    var a = group(g, 'translate(' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ') rotate(' + ang.toFixed(2) + ')');
    if (g.getAttribute('data-extend') === 'true') {
      // Anchor the fingers on the actual point of contact. The sleeve leaves frame.
      var wrist = group(a,'translate(0 '+len+') scale('+(w/40)+')');
      cut(wrist,'M-153 -2350H152L66 -103H-66Z',fill);
      path(wrist,'M-80 -453L-28 -128L-67 -104Z',PALETTE.clothDeep);
      rect(wrist,-69,-145,138,48,PALETTE.clothDeep);
      circle(wrist,43,-120,7,PALETTE.sunLight);
      cut(wrist,'M-43 -98H41L45 -45Q55 -2 33 7L-13 9Q-37 5 -42 -22L-62 -53Q-68 -74 -49 -65L-36 -53Z',PALETTE.skin);
      for(var k=0;k<3;k++) stroke(wrist,-15+16*k,-12,-14+16*k,5,'#b47958',3);
    } else {
      rect(a,-w/2,0,w,len,fill);
      circle(a,0,len,w*.62,PALETTE.skin);
    }
    return a;
  }

  // ---------------------------------------------------------------- 文案语义路由
  var ROUTES = [
    ['walk_out', /交给.*早点出门/],
    ['come_back_work', /回来做|接了多少|下一份活/],
    ['task_handover', /待会儿再查|多说了一句|回你一句|碰头再定|做张表|提建议的人/],
    ['colleague_sheet', /提建议|两句话|任务单/],
    ['organize_notes', /有人核对|建议|今天发/],
    ['phone_lit', /真的答应|真正答应|回了句|随口一回|回了一句/],
    ['walk_out', /傍晚的风|走了没/],
    ['hand_on_handle', /推开门|真归你/],
    ['tomorrow', /出门前|时间.*归你/],
    ['walk_out', /路口|走了没|推开门/],
    ['fatigue_silence', /(?:不|没|难以|谈不上|算不上|哪有|并非|未必)[^，。！？]{0,6}轻松|笨办法|等绿灯/],
    ['walk_out', /轻松/],
    ['organize_notes', /任务单|一行|页笔记/],
    ['task_handover', /转交|交给|交接|移交|递给|接手|别人做/],
    ['tomorrow', /明天|改天|下次|以后再说|先放下|放一放|明天再做/],
    ['colleague_sheet', /同事|表格|汇总表|统计表|报表|要表|填表/],
    ['phone_lit', /手机|屏幕亮|亮起|消息|震动|通知|响了/],
    ['hand_on_handle', /门把|把手|握住门|搭在门|门锁|门边/],
    ['tie_laces', /鞋带|系鞋|绑鞋|蹲下|穿鞋/],
    ['walk_out', /出门|散步|出去走|走出.*门|迈出|下楼|走走/],
    ['come_back_work', /回来|接活|又接|回到|接着干|加班|继续做/],
    ['organize_notes', /整理|笔记|归档|梳理|收拾|誊写|记下/],
    ['fatigue_silence', /累|疲惫|沉默|说不出|不想说|安静|倦/],
  ];

  function classifyLine(text) {
    var s = typeof text === 'string' ? text : '';
    for (var i = 0; i < ROUTES.length; i++) {
      if (ROUTES[i][1].test(s)) return ROUTES[i][0];
    }
    return 'door_quiet';
  }

  // ---------------------------------------------------------------- 共用构件
  function backdrop(g, setting, dim) {
    var tone = dim ? PALETTE.wallDim : (setting === 'desk' ? PALETTE.wallDesk : PALETTE.wall);
    rect(g, 0, 0, WIDTH, ART_BOTTOM, tone);
    var step = setting === 'desk' ? 210 : 150;
    for (var x = 70; x < WIDTH - 10; x += step) {
      rect(g, x, 0, 3, ART_BOTTOM, PALETTE.wallDeep, { opacity: 0.34 });
    }
  }

  // A single piece of correspondence becomes an inbox as the free slot disappears.
  function correspondence(g,u,incoming,count) {
    var c=PALETTE, t=ease((u-.23)*1.45);
    var totalEnv=typeof count==='number'&&count>0?count:(incoming?3:1);
    var clock=group(g,'translate(535 416) rotate(-9)');
    circle(clock,10,14,252,c.shadow);
    circle(clock,0,0,252,c.ink);
    circle(clock,0,0,230,c.paper);
    for(var n=0;n<12;n++)rect(group(clock,'rotate('+n*30+')'),-5,-213,10,28,c.ink);
    stroke(clock,0,0,-126,-31,c.ink,21);
    stroke(group(clock,'rotate('+(incoming?120*t:-60+60*t)+')'),0,0,0,-169,c.lace,14);
    circle(clock,0,0,16,c.ink);
    for(var i=0;i<totalEnv;i++){
      var move=incoming?ease((u-.14*i)*1.6):1-t;
      var stepX=totalEnv===2?130:52;
      var x=1240+1100*(1-move)+stepX*i;
      var env=group(g,'translate('+x+' '+(390+i*76-82*Math.sin(move*Math.PI))+') rotate('+(-12+7*i)+')');
      rect(env,-319,-180,666,394,c.shadow);
      rect(env,-338,-200,666,394,c.paper);
      path(env,'M-338 194L-7 -48L328 194Z',c.paperShade);
      cut(env,'M-338 -200L-5 46L328 -200Z',c.sunLight);
      circle(env,-5,25,37,c.lace);
    }
  }

  // Two equal pieces of time diverge when another hand accepts the work.
  function notebook(g,line,u) {
    var c=PALETTE, t=ease(u*1.35);
    var second=/第二天|今天累吗/.test(line);
    var extra=second||/临时/.test(line);
    rect(g,0,0,1920,852,'#d8b991');
    var book=group(g,'translate(944 424) rotate(-3)');
    function pen(x,y,msg,size,color){
      el('text',{x:x,y:y,'font-size':size,fill:color||c.ink,
        'font-family':'WenQuanYi Zen Hei','font-weight':'bold'},book).textContent=msg;
    }
    rect(book,-739,-337,1536,733,c.shadow);
    rect(book,-760,-363,1520,726,c.clothDeep);
    for(var side of [-1,1]){
      var left=side<0?-731:6;
      rect(book,left,-339,725,680,side<0?'#fff8e4':c.paper);
      for(var j=0;j<7;j++)rect(book,left+35,-167+j*72,648,2,c.paperShade);
    }
    for(var k=0;k<11;k++)stroke(book,-28,-300+60*k,28,-300+60*k,c.ink,12);
    function drawRedPencil(px,py,prot){
      var tip=group(book,'translate('+px.toFixed(2)+' '+py.toFixed(2)+') rotate('+prot.toFixed(2)+')');
      rect(tip,-13+5,-184+6,26,144,c.shadow);
      rect(tip,-13,-184,26,144,c.lace);
      rect(tip,-13,-184,26,16,c.sunLight);
      poly(tip,[[-13,-40],[13,-40],[0,0]],c.woodLight);
      poly(tip,[[-4,-12],[4,-12],[0,0]],c.ink);
    }
    var intro=/极简|花两天|简单记记|记两天|工作笔记/.test(line);
    if(intro){
      // Sequential native handwriting for Day 1 -> spine hop -> Day 2 -> calm tail reading hold.
      var d1=ease(clamp((u-0.04)/0.32,0,1));
      var hop=ease(clamp((u-0.36)/0.12,0,1));
      var d2=ease(clamp((u-0.48)/0.28,0,1));
      var rest=ease(clamp((u-0.76)/0.08,0,1));
      var writeChars=function(x0,y0,chars,prog,col){
        for(var ci=0;ci<chars.length;ci++){
          var op=ease(clamp((prog-ci*0.30)/0.32,0,1));
          if(op>0.01){
            var node=el('text',{x:x0+ci*72,y:y0,'font-size':68,fill:col,
              'font-family':'WenQuanYi Zen Hei','font-weight':'bold',opacity:op.toFixed(3)},book);
            node.textContent=chars[ci];
          }
        }
      };
      writeChars(-645,-213,['第','一','天'],d1,c.ink);
      if(d1>0.02) stroke(book,-645,-190,-645+216*d1,-190,c.cloth,7);
      writeChars(83,-213,['第','二','天'],d2,c.ink);
      if(d2>0.02) stroke(book,83,-190,83+216*d2,-190,c.cloth,7);
      // Purposeful pen-tip path: traces Day 1, hops over spiral spine, traces Day 2, rests cleanly at lower right.
      var px,py,prot;
      if(u<0.36){
        px=-645+216*d1;
        py=-192-12*Math.abs(Math.sin(d1*Math.PI*3));
        prot=38;
      } else if(u<0.48){
        px=-429+512*hop;
        py=-192-54*Math.sin(Math.PI*hop);
        prot=38-8*Math.sin(Math.PI*hop);
      } else if(u<0.76){
        px=83+216*d2;
        py=-192-12*Math.abs(Math.sin(d2*Math.PI*3));
        prot=38;
      } else {
        px=299+216*rest;
        py=-192+392*rest-36*Math.sin(Math.PI*rest);
        prot=38-14*rest;
      }
      drawRedPencil(px,py,prot);
      return;
    }
    if(!second){
      // L63 (Day 1 plan) & L64 (extra task slips in -> exact pen-tip circling -> cross-spine cue for L65)
      // Keep L62's Day 1 underline for seamless continuity; Day 2 stays calm muted until L65.
      pen(-645,-213,'第一天',68);
      stroke(book,-645,-190,-429,-190,c.cloth,7);
      pen(83,-213,'第二天',68,'#8B8172');

      if(!extra){
        // L63: Continuous pen path from L62 rest -> 原计划 -> lift-arc + write for each of 3 plan lines -> rest
        var headT=ease(clamp(u/0.16,0,1));
        var labelNode=el('text',{x:-637,y:-42,'font-size':53,fill:c.ink,
          'font-family':'WenQuanYi Zen Hei','font-weight':'bold',opacity:ease(clamp((u-0.06)/0.12,0,1)).toFixed(3)},book);
        labelNode.textContent='原计划';

        var widths=[236,192,148];
        var prevPts=[[-637,-48],[-406+widths[0],-68],[-406+widths[1],-32]];
        var px=-637, py=-48, prot=38;
        if(u<0.16){
          px=515+(-637-515)*headT;
          py=200+(-48-200)*headT-48*Math.sin(Math.PI*headT);
          prot=24+14*headT;
        }
        for(var n=0;n<3;n++){
          var segStart=0.16+n*0.18;
          var writeStart=segStart+0.06;
          var ly=-73+36*n;
          var lineY=ly+5;
          var moveT=ease(clamp((u-segStart)/0.06,0,1));
          var writeT=ease(clamp((u-writeStart)/0.12,0,1));
          if(writeT>0.01){
            rect(book,-436,ly-3,16,16,'none',{stroke:c.cloth,'stroke-width':3,rx:2,opacity:Math.min(1,writeT*3).toFixed(3)});
            rect(book,-406,ly,widths[n]*writeT,10,c.cloth,{rx:3});
          }
          if(u>=segStart && u<writeStart){
            px=prevPts[n][0]+(-406-prevPts[n][0])*moveT;
            py=prevPts[n][1]+(lineY-prevPts[n][1])*moveT-24*Math.sin(Math.PI*moveT);
            prot=38-6*Math.sin(Math.PI*moveT);
          } else if(u>=writeStart && u<segStart+0.18){
            px=-406+widths[n]*writeT;
            py=lineY-6*Math.abs(Math.sin(writeT*Math.PI*2));
            prot=38;
          }
        }
        if(u>=0.70){
          var rT=ease(clamp((u-0.70)/0.14,0,1));
          var startX=-406+widths[2];
          var startY=-1+5;
          px=startX+(-162-startX)*rT;
          py=startY+(198-startY)*rT-28*Math.sin(Math.PI*rT);
          prot=38-12*rT;
        }
        drawRedPencil(px,py,prot);
        return;
      }

      var note=extraNote(u),startPt=note.start,endPt=note.end;
      var approachT=ease((u-0.30)/0.10),crossT=ease((u-0.74)/0.12);
      var cpx,cpy,crot;
      if(u<0.40){
        cpx=-162+(startPt[0]-(-162))*approachT;
        cpy=198+(startPt[1]-198)*approachT-24*Math.sin(Math.PI*approachT);
        crot=26+12*approachT;
      } else if(u<0.74){
        var curPt=note.tip;
        cpx=curPt[0];
        cpy=curPt[1];
        crot=38;
      } else {
        // Cross spiral spine to wide-open blank lower-right margin of Day 2 page (clear of all text!)
        cpx=endPt[0]+(440-endPt[0])*crossT;
        cpy=endPt[1]+(145-endPt[1])*crossT-76*Math.sin(Math.PI*crossT);
        crot=38-12*crossT;
      }
      drawRedPencil(cpx,cpy,crot);
      return;
    }
    // Keep the left page unchanged when attention moves to the right.
    function extraNote(u){
      pen(-637,-42,'原计划',53);
      var planWidths=[236,192,148];
      for(var pn=0;pn<3;pn++){
        var ply=-73+36*pn;
        rect(book,-436,ply-3,16,16,'none',{stroke:c.cloth,'stroke-width':3,rx:2});
        rect(book,-406,ply,planWidths[pn],10,c.cloth,{rx:3});
      }

      // Beat 1 (u=0.00..0.34): Unexpected extra task slips in cleanly from left margin
      var insT=ease(clamp(u/0.34,0,1));
      var slipX=-118*(1-insT);
      var slipG=group(book,'translate('+slipX.toFixed(2)+' 0) rotate('+(-2.2*(1-insT)).toFixed(2)+')');
      slipG.setAttribute('opacity',Math.min(1,insT*1.6).toFixed(3));
      rect(slipG,-660,96,356,92,'#FFF2E8',{rx:8,stroke:c.lace,'stroke-width':2.5,opacity:'0.92'});
      rect(slipG,-660,96,10,92,c.lace,{rx:3});
      var exTxt=el('text',{x:-632,y:158,'font-size':54,fill:c.laceDeep,
        'font-family':'WenQuanYi Zen Hei','font-weight':'bold'},slipG);
      exTxt.textContent='临时加进来';

      // Parametric organic hand-drawn loop around (-482, 142) so path endpoint === pencil tip to 0.00px
      var lcx=-482, lcy=142, lrx=198, lry=62, th0=0.08, span=Math.PI*2+0.14;
      var loopPt=function(th){
        var rx=lrx*(1+0.025*Math.sin(2*th));
        var ry=lry*(1+0.035*Math.cos(3*th));
        return [lcx+rx*Math.cos(th), lcy+ry*Math.sin(th)];
      };
      var circT=ease(clamp((u-0.40)/0.34,0,1));
      var startPt=loopPt(th0);
      var endPt=loopPt(th0+span);

      if(circT>0.005){
        var steps=Math.max(4,Math.round(72*circT));
        var dStr='';
        for(var si=0;si<=steps;si++){
          var pt=loopPt(th0+span*circT*(si/steps));
          dStr+=(si===0?'M':'L')+pt[0].toFixed(2)+' '+pt[1].toFixed(2)+' ';
        }
        path(book,dStr,'none',{stroke:c.lace,'stroke-width':9,'stroke-linecap':'round','stroke-linejoin':'round'});
      }

      return {start:startPt,end:endPt,tip:loopPt(th0+span*circT)};
    }
    pen(-645,-213,'第一天',68);
    stroke(book,-645,-190,-429,-190,c.cloth,7);
    pen(83,-213,'第二天',68,c.ink);
    extraNote(1);
    pen(85,-39,'约好交到哪一步',53);
    var revisit=/今天累吗/.test(line);
    var mark=revisit?1:ease(u*2.4);
    stroke(book,88,-16,88+425*mark,-16,c.cloth,7);
    var progress=revisit?1:ease((u-.30)*1.65);
    stroke(book,110,98,605,98,c.paperShade,12);
    stroke(book,110,98,110+314*progress,98,c.cloth,12);
    for(var pos of [110,267,424,605]) {
      circle(book,pos,98,20,pos<=110+314*progress?c.cloth:c.paperShade);
      circle(book,pos,98,10,c.paper);
    }
    if(progress>.02 && !revisit){
      var pencil=group(book,'translate('+(110+314*progress)+' 95) rotate(30)');
      rect(pencil,-14,-224,28,184,c.lace);
      poly(pencil,[[-14,-40],[14,-40],[0,0]],c.woodDeep);
    }
    if(progress>.86 && !revisit) pen(365,206,'交接',50,c.laceDeep);
    if(/今天累吗/.test(line)){
      var face=group(book,'translate(501 '+(534-380*t)+')');
      circle(face,10,12,157,c.shadow);
      circle(face,0,0,157,c.wall);
      circle(face,0,0,142,c.paper);
      stroke(face,0,0,-87,0,c.ink,14);
      stroke(group(face,'rotate('+(-60+60*t)+')'),0,0,0,-118,c.lace,11);
      pen(93,184,'感受？',52,c.laceDeep);
    }
  }

  function timeChoice(g, u) {
    var c=PALETTE, move=ease((u-.20)*1.6);
    var rail=group(g,'translate(960 415)');
    for(var side of [-1,1]) {
      var dial=group(rail,'translate('+(side*394)+' 0)');
      circle(dial,8,12,222,c.shadow);
      circle(dial,0,0,222,c.ink);
      circle(dial,0,0,204,c.paper);
      for(var k=0;k<12;k++)rect(group(dial,'rotate('+k*30+')'),-5,-194,10,20,c.woodDeep);
      path(dial,'M0 0V-168A168 168 0 0 1 145.5 -84Z',side>0?c.sun:c.cloth);
      stroke(dial,0,0,-109,0,c.ink,14);
      stroke(group(dial,'rotate('+(side>0?60*move:0)+')'),0,0,0,-156,c.lace,11);
      circle(dial,0,0,14,c.ink);
      var prop=group(dial,'translate(0 '+(550-381*move)+')');
      if(side<0) {
        rect(prop,-57,-100,114,166,c.frame);
        rect(prop,-47,-90,94,156,c.sunLight);
        path(prop,'M-47 -90L15 -61V49L-47 66Z',c.wallDesk);
        circle(prop,4,0,5,c.sun);
      } else gridSheet(prop,0,0,198,146,7);
    }
  }

  // L59: Taking one extra task willingly can feel light & tidy on the desk (distinct from L60 walk-out).
  function reliefAccept(g, u) {
    var c = PALETTE, t = ease(u * 1.45), b = ease(u * 1.8 - 0.35);
    backdrop(g, 'desk', false);
    deskBand(g, 646);
    // Warm sunlight shaft across tidy desk
    poly(g, [[1180, 0], [1560, 0], [1260, ART_BOTTOM], [860, ART_BOTTOM]], c.sunLight, { opacity: 0.14 });
    // Two neatly squared completed cards resting on left
    sheet(g, 650, 560, 440, 270, -2, c.paperShade);
    sheet(g, 666, 540, 440, 270, 0, c.paper);
    for (var k = 0; k < 3; k++) rect(g, 500, 466 + k * 42, 260 - k * 34, 10, c.paperShade, { rx: 4 });
    // One extra task card gliding smoothly onto the desk and receiving a calm sage checkmark
    var cx = 1390 - 200 * t;
    var card = sheet(g, cx, 506 - 18 * t, 460, 286, 4 * (1 - t), '#FFF8E6');
    rect(card, -196, -108, 86, 10, '#58897A', { rx: 3 });
    for (var r = 0; r < 3; r++) rect(card, -196, -54 + r * 42, 290 - r * 38, 11, c.paperShade, { rx: 4 });
    var badge = group(card, 'translate(132 58) scale(' + (0.55 + 0.45 * b).toFixed(3) + ')');
    circle(badge, 0, 0, 46, '#58897A');
    path(badge, 'M-20 2 L-5 17 L22 -14', 'none', { stroke: c.paper, 'stroke-width': 9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    mug(g, 330, 646, 0.95);
  }

  // L68: Pause before reflexively accepting a "quick" task — incoming slip halts cleanly at desk boundary.
  function pauseBeforeAccept(g, u) {
    var c = PALETTE, slide = ease(clamp(u * 1.35, 0, 1)), hold = ease(clamp((u - 0.32) * 1.8, 0, 1));
    backdrop(g, 'desk', false);
    deskBand(g, 646);
    // Warm vertical boundary pause line at center of desk
    rect(g, 896, 176, 8, 456, '#58897A', { rx: 4, opacity: (0.45 + 0.50 * hold).toFixed(3) });
    // Calm pause bars (||) badge above center boundary
    var pb = group(g, 'translate(900 226) scale(' + (0.72 + 0.28 * hold).toFixed(3) + ')');
    circle(pb, 0, 0, 44, '#58897A');
    rect(pb, -15, -18, 10, 36, c.paper, { rx: 3 });
    rect(pb, 5, -18, 10, 36, c.paper, { rx: 3 });
    // Incoming task sheet sliding in from right and braking cleanly just right of the pause line
    var sx = 1580 - 330 * slide;
    var card = gridSheet(g, sx, 488, 500, 310, 5 - 3 * slide);
    rect(card, -220, -132, 96, 10, c.lace, { rx: 3 });
    // Quiet left desk space: mug + phone face-down/resting untouched (nobody rushing to grab the sheet!)
    mug(g, 336, 646, 0.96);
    phone(g, 600, 604, 0.96, 0.14);
  }

  // L53 / L67 / L70: Close-up threshold pause or blank-slot + doorway split (replaces awkward full-screen arm).
  function thresholdPause(g, line, u) {
    var c = PALETTE, t = ease(u * 1.4), b = ease(u * 1.8 - 0.35);
    backdrop(g, 'door', false);
    if (/那一格.*空|这一格.*留空/.test(line)) {
      // Split-depth L70: blank responsibility slip on left + warm sunlit doorway on right
      floorBand(g, 738);
      // Left task card with calm blank slot
      var card = group(g, 'translate(510 436) rotate(' + (-2 + 1.5 * t).toFixed(2) + ')');
      rect(card, -330 + 8, -220 + 10, 660, 440, c.shadow, { rx: 8 });
      rect(card, -330, -220, 660, 440, c.paper, { rx: 8 });
      rect(card, -280, -178, 108, 10, '#58897A', { rx: 3 });
      for (var i = 0; i < 4; i++) rect(card, -280, -110 + i * 78, 560, 3, c.paperShade);
      var lbl = el('text', { x: -276, y: -38, fill: c.ink, 'font-size': 44, 'font-family': 'WenQuanYi Zen Hei', 'font-weight': 'bold' }, card);
      lbl.textContent = '负责人';
      rect(card, -108, -82, 384, 62, '#F7F1E2', { rx: 8, stroke: '#58897A', 'stroke-width': 3.5, 'stroke-dasharray': '10 8' });
      var hint = el('text', { x: 84, y: -38, fill: '#58897A', 'font-size': 36, 'text-anchor': 'middle', 'font-family': 'WenQuanYi Zen Hei', 'font-weight': 'bold', opacity: (0.45 + 0.55 * b).toFixed(3) }, card);
      hint.textContent = '留空';
      // Right sunlit doorway opening gently
      var openAmt = 0.16 + 0.24 * t;
      doorway(g, 1140, 126, 470, 612, openAmt);
      poly(g, [[1140, 738], [1610, 738], [1760, ART_BOTTOM], [1040, ART_BOTTOM]], c.sun, { opacity: 0.18 + 0.10 * t });
      shoe(g, 1010, 738, 0.72, 1);
      return;
    }
    // L53 / L67: Calm doorway threshold close-up with warm light crack and neat shoes
    floorBand(g, 742);
    var hx = doorway(g, 820, 108, 490, 634, 0.18 - 0.08 * t);
    poly(g, [[820, 742], [1310, 742], [1460, ART_BOTTOM], [740, ART_BOTTOM]], c.sun, { opacity: 0.20 - 0.06 * t });
    shoe(g, 520, 742, 0.86, 1);
    shoe(g, 668, 742, 0.86, 1);
    // Warm subtle brass glow halo around handle (no awkward horizontal bar across frame)
    circle(g, hx, 425, 34 + 12 * Math.sin(u * Math.PI), c.sunLight, { opacity: 0.22 });
  }

  // L71 Finale: L01 sealed wax envelope on left table + grand doorway swinging wide open into warm evening sky.
  function closingDoorLight(g, u) {
    var c = PALETTE;
    var openT = ease(clamp(u / 0.72, 0, 1));
    var glowT = ease(clamp((u - 0.15) / 0.65, 0, 1));
    backdrop(g, 'door', false);
    floorBand(g, 756);

    // Grand architectural doorway (x=720..1580, y=58..756)
    var dx = 720, dy = 58, dw = 860, dh = 698;
    path(g, boxPath(dx - 26, dy - 26, dw + 52, dh + 26), c.shadow, { transform: 'translate(8 10)' });
    rect(g, dx - 26, dy - 26, dw + 52, dh + 26, c.frame);
    rect(g, dx - 12, dy - 12, dw + 24, dh + 12, c.frameDeep);

    // Luminous evening sky outside the wide-open doorway
    rect(g, dx, dy, dw, dh, '#F5C484');
    rect(g, dx, dy, dw, dh * 0.44, '#E89D5C', { opacity: 0.55 });
    rect(g, dx, dy + dh * 0.55, dw, dh * 0.45, c.sunLight, { opacity: 0.75 });
    // Warm low evening sun disk
    circle(g, dx + dw * 0.64, dy + dh * 0.36, 92, '#FFF4DA', { opacity: 0.92 });
    // Gentle distant dusk rooftops & calm evening silhouette horizon
    for (var n = 0; n < 8; n++) {
      var bh = dh * (0.16 + 0.11 * Math.abs(Math.cos(n * 1.9)));
      rect(g, dx + n * (dw / 8), dy + dh - bh, dw / 8 + 2, bh, n % 2 ? '#B56343' : '#964E35', { opacity: 0.86 });
    }
    // Gentle evening tree silhouette swaying lightly at right exterior edge
    var sway = 4 * Math.sin(u * 4);
    circle(g, dx + dw * 0.86 + sway, dy + dh * 0.62, 74, '#3B5C4E', { opacity: 0.82 });
    circle(g, dx + dw * 0.93 + sway * 0.7, dy + dh * 0.70, 58, '#2B4A40', { opacity: 0.85 });

    // Sweeping walnut door leaf swinging wide open to the left
    var leafW = dw * (0.76 - 0.60 * openT);
    cut(g, boxPath(dx, dy, leafW, dh), c.door);
    if (leafW > 96) {
      rect(g, dx + 26, dy + 44, leafW - 52, dh * 0.36, c.doorDeep, { opacity: 0.42 });
      rect(g, dx + 26, dy + dh * 0.52, leafW - 52, dh * 0.34, c.doorDeep, { opacity: 0.42 });
    }
    circle(g, dx + leafW - 34, dy + dh * 0.5, 16, c.metal);
    circle(g, dx + leafW - 34, dy + dh * 0.5, 7, c.frameDeep);

    // Broad warm amber light fan pouring across floor and touching the left side-table
    var beamLeft = dx + leafW;
    poly(g, [
      [beamLeft, dy + dh],
      [dx + dw, dy + dh],
      [dx + dw + 260, ART_BOTTOM],
      [Math.max(120, beamLeft - 360 * glowT), ART_BOTTOM],
    ], c.sunLight, { opacity: 0.22 + 0.20 * glowT });

    // Left foreground wooden side-table holding L01's sealed wax envelope (首尾闭环!)
    rect(g, 84, 650, 496, 22, c.woodLight, { rx: 3 });
    rect(g, 96, 672, 472, 180, c.woodDeep);
    rect(g, 118, 672, 428, 180, c.wood, { opacity: 0.72 });
    var env = group(g, 'translate(332 578) rotate(-5)');
    rect(env, -168 + 6, -98 + 8, 336, 196, c.shadow, { rx: 4 });
    rect(env, -168, -98, 336, 196, c.paper, { rx: 4 });
    path(env, 'M-168 98 L0 -20 L168 98 Z', c.paperShade);
    cut(env, 'M-168 -98 L0 26 L168 -98 Z', c.sunLight);
    circle(env, 0, 14, 21, c.lace);
  }

  function floorBand(g, y) {
    rect(g, 0, y, WIDTH, ART_BOTTOM - y, PALETTE.floor);
    rect(g, 0, y - 24, WIDTH, 24, PALETTE.wallDeep);
  }

  function deskBand(g, y) {
    rect(g, 0, y, WIDTH, ART_BOTTOM - y, PALETTE.wood);
    rect(g, 0, y, WIDTH, 18, PALETTE.woodLight);
    rect(g, 0, y + 18, WIDTH, 6, PALETTE.woodDeep, { opacity: 0.5 });
  }

  // 门洞：open 越大门扇越窄，门外是夕照
  function doorway(g, x, y, w, h, open) {
    var o = clamp(open, 0, 1);
    path(g, boxPath(x - 24, y - 24, w + 48, h + 24), PALETTE.shadow, { transform: 'translate(6 8)' });
    rect(g, x - 24, y - 24, w + 48, h + 24, PALETTE.frame);
    rect(g, x - 10, y - 10, w + 20, h + 10, PALETTE.frameDeep);
    rect(g, x, y, w, h, PALETTE.sunLight);
    circle(g,x+w*.85,y+h*.29,w*.12,PALETTE.paper);
    for(var n=0;n<7;n++){
      var height=h*(.22+.18*Math.cos(n*3.6));
      rect(g,x+w*(.44+n*.08),y+h-height,w*.08,height,'#bf6b44');
    }
    var leaf = w * (1 - 0.56 * o);
    cut(g, boxPath(x, y, leaf, h), PALETTE.door);
    rect(g, x + 26, y + 40, Math.max(0, leaf - 52), h * 0.36, PALETTE.doorDeep, { opacity: 0.42 });
    rect(g, x + 26, y + h * 0.52, Math.max(0, leaf - 52), h * 0.34, PALETTE.doorDeep, { opacity: 0.42 });
    circle(g, x + leaf - 40, y + h * 0.5, 17, PALETTE.metal);
    circle(g, x + leaf - 40, y + h * 0.5, 8, PALETTE.frameDeep);
    return x + leaf - 40;
  }

  // 斜射光带：贯穿全片的时间切片，位置随全片进度推进
  function lightBand(g, c, mod) {
    var widen = mod && mod.widen ? mod.widen : 1;
    var dim = mod && mod.dim !== undefined ? mod.dim : 0.30;
    var slant = c.slant;
    var w = clamp(c.bandW * widen, 80, 420);
    var x = clamp(c.bandX, slant + 20, WIDTH - w - 20);
    poly(g, [[x, 0], [x + w, 0], [x + w - slant, ART_BOTTOM], [x - slant, ART_BOTTOM]], PALETTE.sun, { opacity: dim });
    var core = w * 0.3;
    var cx = x + w * 0.36;
    poly(g, [[cx, 0], [cx + core, 0], [cx + core - slant, ART_BOTTOM], [cx - slant, ART_BOTTOM]], PALETTE.sunLight, { opacity: dim * 1.25 });
  }

  function person(g, x, y, s, o) {
    o = o || {};
    var root = group(g, 'translate(' + x + ' ' + y + ') scale(' + s + ')');
    var hip = -212;
    if (o.crouch) {
      path(root, 'M-12 0L40 0L54 -112L8 -112Z', PALETTE.clothDeep);
      path(root, 'M8 -112L56 -112L-4 -186L-58 -186Z', PALETTE.clothDeep);
      hip = -186;
    } else {
      path(root, 'M-48 0L-40 -212L-8 -212L-6 0Z', PALETTE.clothDeep);
      path(root, 'M8 0L10 -212L42 -212L50 0Z', PALETTE.clothDeep);
    }
    var lean = o.lean || 0;
    var body = group(root, 'translate(0 ' + hip + ') rotate(' + lean + ')');
    path(body, 'M-58 0L-52 -188Q0 -220 52 -188L58 0Z', PALETTE.cloth);
    circle(body, o.headDx || 0, -240 + (o.headDy || 0), 46, PALETTE.skin);
    return { root: root, body: body, x: x, y: y, s: s, hip: hip, lean: lean };
  }

  // 躯干上的点换算回画面坐标，方便把手臂直接画到物件上
  function bodyPoint(p, lx, ly) {
    var r = p.lean * Math.PI / 180;
    var cx = lx * Math.cos(r) - ly * Math.sin(r);
    var cy = lx * Math.sin(r) + ly * Math.cos(r);
    return [p.x + cx * p.s, p.y + (cy + p.hip) * p.s];
  }

  // Profile close-up. The loose ends retract as the bow grows around the same eyelet.
  function laceCloseup(g,u) {
    var c=PALETTE;
    var t=ease(u);
    var sh=group(g,'translate(925 530)');
    el('ellipse',{cx:48,cy:229,rx:618,ry:43,fill:c.shadow},sh);
    path(sh,'M-448 -540H-129L-142 -138H-420Z',c.clothDeep);
    rect(sh,-468,-219,358,78,c.cloth);
    path(sh,'M-410 -141H-154V15H-410Z',c.paperShade);
    cut(sh,'M-470 -138Q-265 -37 -115 -182L-54 -228Q120 -27 406 8Q585 25 580 142L-508 145Z',c.paper);
    path(sh,'M-468 -136L-290 -83L-241 129H-506Z',c.cloth);
    path(sh,'M-508 121Q339 156 579 99L591 166Q470 240 -515 203Z',c.shoe);
    path(sh,'M-515 180Q450 217 591 141V174Q455 246 -515 210Z',c.ink);
    path(sh,'M336 134Q369 67 412 9Q563 21 580 102Z',c.paperShade);
    path(sh,'M-343 94L-202 -41L-31 94H-118L-203 30L-273 94Z',c.cloth);
    function thread(d,color,width){
      path(sh,d,'none',{stroke:color,'stroke-width':width,'stroke-linecap':'round'});
    }
    for(var i=0;i<4;i++){
      var x=-42+i*73, y=-105+49*i-3*i*i;
      circle(sh,x,y,18,c.woodDeep);
      thread('M'+x+' '+y+'l55 -63',c.laceDeep,20);
    }
    var knot=group(sh,'translate(10 -176)');
    for(var side of [-1,1]){
      var bow=group(knot,'scale('+side+' 1)');
      var len=250-136*t;
      path(bow,'M0 0 Q88 '+(30-t*120)+' '+len+' '+(238-161*t)+' t'+(112-80*t)+' 12','none',
           {stroke:c.laceDeep,'stroke-width':20,'stroke-linecap':'round'});
      var w=30+180*t, h=26+122*t;
      path(bow,'M0 0 C'+w+' '+(-2*h)+' '+(w*1.58)+' 15 0 0','none',
           {stroke:c.lace,'stroke-width':22,'stroke-linecap':'round'});
    }
    circle(knot,0,0,26,c.lace);
  }

  function shoe(g, x, y, s, laceU) {
    var sh = group(g, 'translate(' + x + ' ' + y + ') scale(' + s + ')');
    path(sh, 'M-98 -6Q-102 -66 -42 -70L42 -70Q102 -66 98 -6Z', PALETTE.shadow, { transform: 'translate(5 6)' });
    path(sh, 'M-98 -6Q-102 -66 -42 -70L42 -70Q102 -66 98 -6Z', PALETTE.shoe);
    rect(sh, -100, -10, 200, 10, PALETTE.ink);
    var u = clamp(laceU, 0, 1);
    if (u > 0.02) {
      var len = 62 * u;
      stroke(sh, -34, -68, -34 + len * 0.62, -68 - len * 0.5, PALETTE.lace, 9);
      stroke(sh, 6, -68, 6 - len * 0.5, -68 - len * 0.56, PALETTE.laceDeep, 8);
      stroke(sh, -14, -68, -14 + len * 0.22, -68 - len * 0.72, PALETTE.lace, 7);
    }
    return sh;
  }

  function sheet(g, x, y, w, h, rot, fill) {
    var s = group(g, 'translate(' + x + ' ' + y + ') rotate(' + rot + ')');
    rect(s, -w / 2 + 6, -h / 2 + 8, w, h, PALETTE.shadow);
    rect(s, -w / 2, -h / 2, w, h, fill || PALETTE.paper);
    return s;
  }

  // 空白表格：只有格线，没有任何数字
  function gridSheet(g, x, y, w, h, rot) {
    var s = sheet(g, x, y, w, h, rot, PALETTE.paper);
    var rows = 5;
    var cols = 4;
    for (var r = 1; r < rows; r++) {
      rect(s, -w / 2 + 18, -h / 2 + 14 + (h - 36) * r / rows, w - 36, 3, PALETTE.paperShade);
    }
    for (var c = 1; c < cols; c++) {
      rect(s, -w / 2 + 18 + (w - 36) * c / cols, -h / 2 + 14, 3, h - 36, PALETTE.paperShade);
    }
    rect(s, -w / 2 + 18, -h / 2 + 14, w - 36, 3, PALETTE.paperShade);
    return s;
  }

  function phone(g, x, y, s, glow) {
    var ph = group(g, 'translate(' + x + ' ' + y + ') scale(' + s + ')');
    var u = clamp(glow, 0, 1);
    if (u > 0.01) circle(ph, 0, 0, 120 + 90 * u, PALETTE.paper, { opacity: 0.10 + 0.20 * u });
    rect(ph, -78 + 5, -48 + 7, 156, 96, PALETTE.shadow);
    rect(ph, -78, -48, 156, 96, PALETTE.ink);
    rect(ph, -66, -38, 132, 76, u > 0.05 ? PALETTE.sunLight : PALETTE.wallDeep, { opacity: 0.35 + 0.65 * u });
    if(u>.12) {
      rect(ph,-42,-25,84,50,PALETTE.paper);
      path(ph,'M-42 -24L0 4L42 -24','none',{stroke:PALETTE.frame,'stroke-width':5});
      circle(ph,46,-29,16,PALETTE.lace);
    }
    return ph;
  }

  function mug(g, x, y, s) {
    var m = group(g, 'translate(' + x + ' ' + y + ') scale(' + s + ')');
    path(m, 'M-46 -96L46 -96L38 0L-38 0Z', PALETTE.shadow, { transform: 'translate(5 6)' });
    path(m, 'M-46 -96L46 -96L38 0L-38 0Z', PALETTE.paperShade);
    path(m, 'M46 -78Q92 -78 92 -46Q92 -14 46 -18Z', PALETTE.paperShade);
    return m;
  }

  // ---------------------------------------------------------------- 11 个镜头
  var MOTIFS = {
    // 门口低机位：蹲下系鞋带，朱红鞋带随进度长出来
    tie_laces: function (st, g, u) {
      backdrop(st, 'door', false);
      floorBand(st, 700);
      doorway(g, 1200, 130, 400, 548, 0.10 + 0.04 * u);
      var reach = ease(.68 + u * 1.4);
      shoe(g, 580, 700, 0.66, u);
      shoe(g, 720, 700, 0.66, clamp(u * 1.2 - 0.2, 0, 1));
      var p = person(g, 430, 706, 0.9, { crouch: true, lean: 34 + 8 * reach, headDy: 18 });
      var left = bodyPoint(p, -46, -170);
      var right = bodyPoint(p, 46, -170);
      limb(g, left[0], left[1], 548 + 18 * reach, 647, 32, PALETTE.cloth);
      limb(g, right[0], right[1], 685 + 19 * reach, 648, 30, PALETTE.cloth);
    },
    // 桌前：手机亮起，光晕随进度扩大
    phone_lit: function (st, g, u) {
      backdrop(st, 'desk', false);
      deskBand(st, 612);
      mug(g, 1440, 612, 1.32);
      phone(g, 1120, 566, 1.15, ease(u * 1.4));
      var hand = ease(u);
      limb(g, 300, 470, 620 + 380 * hand, 520 + 40 * hand, 38, PALETTE.cloth);
    },
    // 桌前：同事要表格，空白表格从右侧推过来
    colleague_sheet: function (st, g, u) {
      backdrop(st, 'desk', false);
      deskBand(st, 640);
      var slide = ease(u);
      var sx = 1500 - 480 * slide;
      gridSheet(g, sx, 566, 520, 330, -7 + 5 * slide);
      phone(g, 430, 600, 0.95, 0.15);
      limb(g, 1840, 400, sx + 230, 540, 40, PALETTE.cloth);
      stroke(g, 330, 628, 470, 628, PALETTE.lace, 9);
    },
    // 门口特写：手搭上门把，门缝被推开一点（修长房门比例）
    hand_on_handle: function (st, g, u) {
      backdrop(st, 'door', false);
      floorBand(st, 792);
      var reach = ease(.68 + u * 1.4);
      var hx = doorway(g, 680, 54, 560, 738, 0.06 + 0.30 * ease((u-.28)*1.6));
      limb(g, 340, 792, 820 + (hx - 820) * reach, 630 - 208 * reach, 44, PALETTE.cloth);
      poly(g, [[680, 792], [680 + 280 * (0.2 + 0.5 * reach), 792], [640, ART_BOTTOM], [580, ART_BOTTOM]], PALETTE.sun, { opacity: 0.22 });
    },
    // 门口全景：推门出去散步，人影走进光里
    walk_out: function (st, g, u) {
      backdrop(st, 'door', false);
      floorBand(st, 720);
      doorway(g, 700, 110, 520, 580, 0.42 + 0.38 * ease(u));
      var go = ease(u);
      var walker = person(g, 900 + 150 * go, 726, 0.72, { lean: 6 + 6 * go });
      if (g.getAttribute('data-relief') === 'true') {
        for (var side of [-1,1]) {
          var arm=group(walker.body,'translate('+(side*42)+' -154) rotate('+(side*(22+115*go))+')');
          rect(arm,-16,0,32,147,PALETTE.cloth);
          circle(arm,0,151,17,PALETTE.skin);
        }
      }
      shoe(g, 380, 720, 0.78, 0);
      poly(g, [[700, 720], [1220, 720], [1420, ART_BOTTOM], [560, ART_BOTTOM]], PALETTE.sun, { opacity: 0.16 + 0.10 * go });
    },
    // 门口反打：回来接活，门缝收窄，腋下夹着活儿
    come_back_work: function (st, g, u) {
      backdrop(st, 'door', false);
      floorBand(st, 730);
      doorway(g, 480, 120, 500, 580, 0.40 - 0.26 * ease(u));
      var back = ease(u);
      var p = person(g, 1320 - 300 * back, 736, 0.78, { lean: -6 });
      sheet(p.body, 86, -120, 150, 108, -12, PALETTE.paper);
      shoe(g, 1560, 730, 0.74, 0);
    },
    // 桌前：整理笔记，纸页一张张对齐
    organize_notes: function (st, g, u) {
      backdrop(st, 'desk', false);
      deskBand(st, 628);
      for (var i = 0; i < 4; i++) {
        var settle = ease(clamp(u * 1.6 - i * 0.18, 0, 1));
        sheet(g, 1040 - 26 * i, 548 - 22 * i, 470, 300, (i - 1.5) * 9 * (1 - settle), i % 2 ? PALETTE.paperShade : PALETTE.paper);
      }
      mug(g, 330, 628, 0.9);
      var hand = ease(u);
      limb(g, 1640, 420, 1500 - 200 * hand, 500, 40, PALETTE.cloth);
    },
    // 桌前：疲劳与沉默，趴在桌上，光带收成细线
    fatigue_silence: function (st, g, u) {
      backdrop(st, 'desk', true);
      deskBand(st, 640);
      var slump = ease(u);
      var body = group(g, 'translate(820 ' + (700 + 26 * slump).toFixed(2) + ') scale(0.92)');
      path(body, 'M-150 0L-120 -150Q0 -196 120 -150L150 0Z', PALETTE.cloth);
      circle(body, -96, -150 - 10 * slump, 46, PALETTE.skin);
      path(body, 'M-190 -70L-70 -96L-60 -52L-182 -24Z', PALETTE.clothDeep);
      path(body, 'M-40 -62L130 -92L138 -48L-32 -18Z', PALETTE.clothDeep);
      phone(g, 1420, 600, 0.8, 0);
    },
    // 桌前：任务转交，一张纸从左手递到右手
    task_handover: function (st, g, u) {
      backdrop(st, 'desk', false);
      deskBand(st, 632);
      var give = ease(u);
      var sx = 700 + 520 * give;
      sheet(g, sx, 520 - 40 * Math.sin(Math.PI * give), 380, 250, -8 + 16 * give, PALETTE.paper);
      limb(g, 180, 470, sx - 200, 540, 42, PALETTE.cloth);
      limb(g, 1740, 470, sx + 200, 540, 42, PALETTE.clothDeep);
      mug(g, 1640, 632, 0.8);
    },
    // 门口：明天再做，鞋摆好，门缝合到只剩一线
    tomorrow: function (st, g, u) {
      backdrop(st, 'door', false);
      floorBand(st, 716);
      var leave = ease(u);
      var hx = doorway(g, 1020, 128, 430, 588, 0.16 * (1 - leave) + 0.02);
      shoe(g, 620, 716, 0.9, 1);
      shoe(g, 772, 716, 0.9, 1);
      limb(g, 760, 700, hx - 10 - 96 * leave, 422 + 76 * leave, 40, PALETTE.cloth);
      poly(g, [[1020, 716], [1120, 716], [1160, ART_BOTTOM], [990, ART_BOTTOM]], PALETTE.sun, { opacity: 0.18 * (1 - 0.7 * leave) });
    },
    // 门口默认：门缝一线，鞋在门边，什么都没发生
    door_quiet: function (st, g, u) {
      backdrop(st, 'door', false);
      floorBand(st, 724);
      doorway(g, 860, 140, 440, 556, 0.07 + 0.03 * ease(u));
      shoe(g, 560, 724, 0.86, 0);
      shoe(g, 704, 724, 0.86, 0);
    },
  };

  var SETTING = {
    tie_laces: 'door', phone_lit: 'desk', colleague_sheet: 'desk', hand_on_handle: 'door',
    walk_out: 'door', come_back_work: 'door', organize_notes: 'desk', fatigue_silence: 'desk',
    task_handover: 'desk', tomorrow: 'door', door_quiet: 'door',
  };

  var LIGHT_MOD = {
    fatigue_silence: { dim: 0.13, widen: 0.55 },
    walk_out: { widen: 1.35 },
    tomorrow: { widen: 0.8 },
    phone_lit: { dim: 0.20 },
  };

  // The words are quotes from a fictional meeting. Keep them upright in both camera angles.
  function crossing(st,g,u,line) {
    backdrop(st,'door',false);
    rect(g,0,0,1920,852,PALETTE.sunLight);
    for(var i=0;i<9;i++){
      var h=200+(i*67)%231;
      rect(g,i*243-90*u,518-h,242,h, i%2?PALETTE.wall:PALETTE.frameDeep);
      for(var k=0;k<3;k++)rect(g,i*243+34-90*u+k*54,551-h,28,53,PALETTE.sun);
    }
    rect(g,0,519,1920,336,PALETTE.wallDim);
    for(var j=0;j<9;j++){
      var x=380+j*143;
      var y=2*x-900;
      poly(g,[[x,537],[x+81,537],[y+162,852],[y,852]],PALETTE.paperShade);
    }
    rect(g,468,237,26,392,PALETTE.ink);
    rect(g,414,65,138,253,PALETTE.ink);
    var go=/绿灯/.test(line)&&u>.57;
    circle(g,483,130,43,go?PALETTE.wall:PALETTE.lace);
    circle(g,483,250,43,go?'#7ae1a3':PALETTE.wall);
    var walker=person(g,1124,713,1.34,{lean:3*Math.sin(u*4)});
    limb(walker.body,32,-145,94,14,36,PALETTE.cloth);
    if(/绿灯/.test(line)) {
      var book=group(g,'translate(1458 '+(312-58*ease(u))+') rotate(7)');
      sheet(book,0,0,346,254,0,PALETTE.paper);
      for(var n=0;n<4;n++)stroke(book,-124,n*47-82,90,n*47-82,n===2?PALETTE.lace:PALETTE.ink,7);
    }
  }
  function pledge(g, line, u) {
    var v = ease(clamp(u * 1.6, 0, 1));
    var both = /差|听着|两句/.test(line);
    var direct = /我来|答应|负责/.test(line);
    var blank = /留空|空着|没人|待确认|谁负责/.test(line);
    var leftOpen = /空着|留空/.test(line);
    var body = group(g, 'translate(960 433) rotate(' + (2 - 2 * v) + ')');
    rect(body, -663, -303, 1340, 640, PALETTE.shadow);
    rect(body, -680, -320, 1340, 640, PALETTE.paper);
    function write(x,y,t,size,c) {
      var n=el('text',{x:x,y:y,fill:c||PALETTE.ink,'text-anchor':'middle','font-size':size,
                      'font-family':'WenQuanYi Zen Hei','font-weight':'bold'},body);
      n.textContent=t;
    }
    for (var i=0;i<5;i++) stroke(body,-618,-170+110*i,596,-170+110*i,PALETTE.paperShade,3);
    if (blank && leftOpen) {
      write(-398,-73,'负责人',67);
      rect(body,-174,-142,626,104,'#F7F1E2',{rx:12,stroke:'#58897A','stroke-width':5,'stroke-dasharray':'14 10'});
      if(v>.28)write(139,-71,'先留空',56,'#58897A');
    } else if (blank) {
      write(-398,-73,'负责人',67);
      stroke(body,-170,-50,451,-50,PALETTE.ink,4);
      var pencil=group(body,'translate('+(-164+591*v)+' -57) rotate(37)');
      path(pencil,'M0 0L-24 -70H24Z',PALETTE.woodLight);
      rect(pencil,-24,-337,48,267,PALETTE.lace);
      if(v>.56)write(114,158,'待确认',66,PALETTE.laceDeep);
    } else {
      var y=both?-80:14;
      if(!direct||both){
        write(0,y,'该有人核对',97);
        stroke(body,-226,y+32,-226+262*v,y+32,PALETTE.lace,12);
      }
      if(direct||both){
        y=both?147:14;
        write(0,y,'我来核对',97);
        stroke(body,-190,y+32,-190+182*v,y+32,PALETTE.lace,12);
      }
    }
  }

  // A hand reaches for the brass lever. A second document interrupts the exit.
  function interruptedExit(g,u,release) {
    var reach=ease(u*4.4), ping=ease((u-.40)*8);
    var back=ease((u-.60)*3.2)*(release?1:.09);
    var crack=ease((u-.23)*5.4)*(1-ping*.92);
    rect(g,0,0,1920,852,'#132e31');
    rect(g,290,0,89,852,'#091e24');
    rect(g,360,0,32+crack*44,852,'#ffdf9c');
    poly(g,[[0,48],[370,130],[370,750],[0,842]],'#d08649',{opacity:.42});
    var door=group(g,'translate('+(392+crack*44)+' 0)');
    rect(door,0,0,1600,852,'#35615b');
    rect(door,0,0,14,852,'#bd9760');
    for(var x=50;x<1540;x+=238){
      rect(door,x,0,228,852,x%3===0?'#345953':'#375e56');
      rect(door,x,0,3,852,'#264742');
    }
    poly(door,[[0,0],[1320,0],[640,852],[0,852]],'#f5bf7e',{opacity:.13});
    poly(door,[[0,50],[890,840],[820,852],[0,170]],'#f6c985',{opacity:.12});
    var base=group(door,'translate(285 432)');
    circle(base,20,32,124,'#183734',{opacity:.6});
    circle(base,0,0,118,'#6f4629');
    circle(base,0,-7,111,'#e0a85e');
    circle(base,0,-7,94,'#91663f');
    var grip=group(base,'rotate('+(10*crack)+')');
    rect(grip,-33,-16,590,97,'#183734',{rx:35,opacity:.48});
    rect(grip,-36,-48,590,91,'#8c572f',{rx:30});
    rect(grip,-36,-56,590,78,'#db9956',{rx:29});
    rect(grip,-18,-49,549,16,'#ffe0a0',{rx:8});
    circle(grip,0,-16,26,'#f1c47e');
    var dx=1170*(1-reach)+1200*back,dy=-100*(1-reach)+280*back;
    var open=1-ease((u-.10)*7.8)+(release?ease((u-.58)*8):0);
    var palm=group(grip,'translate('+dx+' '+dy+') rotate('+(-6*back)+' 380 0)');
    path(palm,'M 604 96 Q 520 68 487 -47 L 450 -135 Q 428 -164 390 -163 L 195 -152 Q 144 -146 126 -91 L 101 -10 Q 96 36 156 46 L 191 41 L 230 123 Q 254 178 330 178 L 486 178 L 605 270 Z','#be603e');
    path(palm,'M 616 98 Q 490 43 469 -91 Q 450 -175 387 -174 L 207 -167 Q 148 -164 131 -106 L 104 -37 Q 90 14 143 18 L 216 11 L 299 121 L 484 148 L 631 240 Z','#ed9562');
    for(var j=0;j<4;j++){
      var f=group(palm,'translate('+(110+j*72)+' '+(-119-Math.sin(j)*25)+')');
      f.setAttribute('transform',f.getAttribute('transform')+' rotate('+(open*(47-j*9))+' 35 20)');
      rect(f,0,0,73,157-j*6,'#ad5039',{rx:33});
      rect(f,6,-5,66,150-j*6,'#ffb578',{rx:32});
      rect(f,19,92-j*6,36,32,'#ffcf96',{rx:13});
    }
    path(palm,'M 510 52 Q 425 -39 318 2 L 213 41 Q 192 66 222 98 Q 244 116 308 95 L 365 91 Q 425 175 498 165 Z','#f8a16a');
    path(palm,'M 482 32 L 675 135 L 577 328 L 405 194 Z','#f3dfb0');
    path(palm,'M 580 57 L 1600 546 L 1600 990 L 391 300 Z','#192f43');
    path(palm,'M 580 57 L 1600 546 L 1600 676 L 539 110 Z','#30495b');
    circle(palm,580,213,18,'#c58d54');
    if(ping>0){
      var note=group(g,'translate(1490 '+(305-94*ping)+') rotate(7)');
      note.setAttribute('opacity',ping);
      rect(note,-117,-97,262,204,'#162f30',{rx:6});
      rect(note,-130,-113,262,204,'#fff0c9',{rx:6});
      for(var y=-58;y<=25;y+=39)rect(note,-89,y,y<0?170:108,10,'#95836b');
      circle(note,110,-106,41,'#cd452c');
      circle(note,110,-106,13,'#ffe2b0');
    }
  }

  function mountDoorScene(root, lines, durations, captions = false, cue) {
    if (!root) throw new Error('door scene needs a root element');
    var cleanLines = Array.isArray(lines) ? lines.map(function (v) { return typeof v === 'string' ? v : ''; }) : [];
    if (!cleanLines.length) cleanLines = [''];
    var cleanDurations = cleanLines.map(function (_, i) {
      var d = Array.isArray(durations) ? Number(durations[i]) : NaN;
      return Number.isFinite(d) && d > 0 ? d : 1;
    });
    var starts = [];
    var total = 0;
    for (var i = 0; i < cleanDurations.length; i++) { starts.push(total); total += cleanDurations[i]; }

    var motifs = cleanLines.map(classifyLine);
    var settings = motifs.map(function (m) { return SETTING[m] || 'door'; });
    // 连续同场景镜头反打：把道具整体镜像，构图不重复
    var flips = motifs.map(function (_, i) { return i > 0 && settings[i] === settings[i - 1]; });

    while (root.firstChild) root.removeChild(root.firstChild);
    var svg = el('svg', {
      viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT,
      width: WIDTH, height: HEIGHT, role: 'img',
      'aria-label': '门口纸雕场景',
      'data-door-scene': 'v1',
    }, root);
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';

    var defs = el('defs', null, svg);
    var clip = el('clipPath', { id: 'doorArtClip' }, defs);
    el('rect', { x: 0, y: 0, width: WIDTH, height: ART_BOTTOM }, clip);

    var base = el('g', { 'data-layer': 'backdrop' }, svg);
    rect(base, 0, 0, WIDTH, HEIGHT, PALETTE.plinth);

    var art = el('g', { 'data-layer': 'art', 'clip-path': 'url(#doorArtClip)' }, svg);
    var stage = el('g', { 'data-layer': 'stage' }, art);
    var light = el('g', { 'data-layer': 'light' }, art);
    var props = el('g', { 'data-layer': 'props' }, art);

    var copy = captions && el('text', {x:960,y:984,fill:PALETTE.paper,'text-anchor':'middle',
      'font-family':'WenQuanYi Zen Hei','font-weight':'bold','data-layer':'caption'},svg);
    function locate(seconds) {
      var raw = Number(seconds);
      var t = Number.isFinite(raw) ? clamp(raw, 0, total) : 0;
      var idx = cleanLines.length - 1;
      for (var i = 0; i < cleanLines.length; i++) {
        if (t < starts[i] + cleanDurations[i] || i === cleanLines.length - 1) { idx = i; break; }
      }
      var dur = cleanDurations[idx];
      var u = dur > 0 ? clamp((t - starts[idx]) / dur, 0, 1) : 1;
      return { t: t, idx: idx, u: u };
    }

    function seek(seconds) {
      var at = locate(seconds);
      var motif = motifs[at.idx];
      var setting = settings[at.idx];
      var globalU = total > 0 ? at.t / total : 0;

      while (stage.firstChild) stage.removeChild(stage.firstChild);
      while (light.firstChild) light.removeChild(light.firstChild);
      while (props.firstChild) props.removeChild(props.firstChild);

      svg.setAttribute('data-shot-index', String(at.idx));
      if (cue==='门把停顿' || cue==='松手回桌') {
        svg.setAttribute('data-shot-motif','interrupted-exit');
        interruptedExit(props,at.u,cue==='松手回桌');
        if(copy){
          copy.textContent=cleanLines[at.idx];
          copy.setAttribute('font-size',String(Math.min(68,Math.floor(1680/Math.max(1,Array.from(copy.textContent).length)))));
        }
        return;
      }
      svg.setAttribute('data-shot-motif', motif);
      svg.setAttribute('data-shot-setting', setting);
      svg.setAttribute('data-shot-flipped', String(flips[at.idx]));
      svg.setAttribute('data-time', at.t.toFixed(4));

      var ctx = {
        slant: 210,
        bandW: 190 + 110 * (0.5 - 0.5 * Math.cos(Math.PI * clamp(globalU * 2, 0, 1))),
        bandX: 300 + 1080 * globalU,
      };
      lightBand(light, ctx, LIGHT_MOD[motif]);
      props.setAttribute('transform', flips[at.idx] ? 'translate(' + WIDTH + ' 0) scale(-1 1)' : 'translate(0 0)');
      props.setAttribute('data-extend',String(captions && /^(phone_lit|colleague_sheet|organize_notes|task_handover|hand_on_handle|tomorrow)$/.test(motif)));
      props.setAttribute('data-relief',String(motif==='walk_out' && /轻松/.test(cleanLines[at.idx])));
      (MOTIFS[motif] || MOTIFS.door_quiet)(stage, props, at.u, ctx);
      if(copy) {
        var line=cleanLines[at.idx];
        if(/这回.*蹲下来|鞋带又散/.test(line)){
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          laceCloseup(props,/又散/.test(line)?1-at.u:at.u);
        }
        if (/(?:提前写完.*邮件|邮件.*提前写完)|省下.*知道|十分钟.*活|下一份活.*十分钟/.test(line)) {
          while(props.firstChild) props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          var isIncoming = !/邮件/.test(line);
          var envCount = isIncoming ? (/两份|两封|两张|两个|两条/.test(line) ? 2 : 3) : 1;
          correspondence(props,at.u,isIncoming,envCount);
        }
        if(/换了一?个条件|两个人省下的时间|接了多少|谁的名字/.test(line)) {
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          if(/谁的名字/.test(line)) pledge(props,'负责人待确认',at.u);
          else if (/接了多少.*累不累/.test(line)) {
            // Equal piles tell us nothing about how the person behind them feels.
            for (var side of [-1, 1]) {
              var stack = group(props, 'translate(' + (960 + side * 355) + ' 440)');
              for (var leaf = 0; leaf < 3; leaf++) {
                var fall = ease(at.u * 2.4 - leaf * .4);
                if (fall > 0) gridSheet(stack, 12 * leaf, 52 - 18 * leaf - 650 * (1 - fall), 386, 265, side * (leaf * 5 - 4));
              }
              if (at.u > .66) el('text', { x: 0, y: -160, fill: PALETTE.paper, 'font-size': 110,
                'text-anchor': 'middle', opacity: ease((at.u - .66) * 6) }, stack).textContent = '？';
            }
          } else timeChoice(props,at.u);
        }
        if(cleanLines.some(function(v){return /工作笔记|花两天.*记|简单记记.*工作/.test(v);}) &&
           /工作笔记|花两天|简单记记|第一天|第二天|临时加|今天累吗/.test(line)){
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          notebook(props,line,at.u);
        }
        if (/那就接|多做一件/.test(line)) {
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          reliefAccept(props,at.u);
        }
        if (/能说.*明天再做|出门前|那一格.*空/.test(line)) {
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          thresholdPause(props,line,at.u);
        }
        if (/先别急着接|这事儿很快|这件事很快/.test(line)) {
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          pauseBeforeAccept(props,at.u);
        }
        if (/那封邮件.*发出去了|走出那扇门|你呢.*走了没/.test(line)) {
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          closingDoorLight(props,at.u);
        }
        copy.textContent=line;
        copy.setAttribute('font-size',String(Math.min(68,Math.floor(1680/Math.max(1,Array.from(line).length)))));
        if(/路口|绿灯|没多远|出门.*散个步/.test(line)){
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          crossing(stage,props,at.u,line);
        } else if ((/核对|听着差|差远/.test(line)&&cleanLines.some(t=>/我来核对/.test(t))&&cleanLines.some(t=>/该有人核对/.test(t))) ||
                   /最后决定留空|负责人待确认|谁负责.*(?:再定|确认)|负责人的名字.*空着|那一格.*留空/.test(line)) {
          while(props.firstChild)props.removeChild(props.firstChild);
          props.removeAttribute('transform');
          pledge(props,line,at.u);
        }
      }
    }

    seek(0);
    return { seek: seek };
  }

  mountDoorScene.classifyLine = classifyLine;

  if (typeof globalScope !== 'undefined' && globalScope) {
    globalScope.mountDoorScene = mountDoorScene;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mountDoorScene: mountDoorScene, classifyLine: classifyLine };
  }
})(typeof window !== 'undefined' ? window : globalThis);
