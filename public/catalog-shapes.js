// Familias comerciales del visor. Las dimensiones exteriores llegan en metros
// desde el catálogo. La posición de cada pieza sigue a cargo de la escena.
const sides = [-1,1]
const black = 0x242328, white = 0xf7f6f2, ash = 0xe1c5a1
const { PI, sin, cos } = Math

// Un frente pintado no debe heredar las vetas amarillas del roble.
export function panelFinish(color) {
  return color===white || color===0xfffbf3 || color===black ? 'matte' : 'timber'
}

// Alturas de patas y base de las fichas Rosen. El resto es el colchón.
const beds = {
  16015895: { leg:.15, base:.18, sections:2, fabric:0x4c3228, feet:0x80432b, piping:0x9a7d64 },
  16012317: { leg:.19, base:.18, sections:2, fabric:0x28272d, feet:0x231d1b, piping:0x151418 },
  16023607: { leg:.19, base:.16, sections:1, fabric:0x525055, feet:0x2e2928, piping:0x78777a },
  16023442: { leg:.19, base:.16, sections:1, fabric:0x45454a, feet:0x352e27, piping:0x878582 },
  16023401: { leg:.19, base:.16, sections:1, fabric:0x525055, feet:0x2e2928, piping:0x78777a },
}

export function rosenBed({box},w,h,d,sku) {
  const spec = beds[sku]
  if (!spec) return false
  const {leg,base,sections,fabric,feet,piping} = spec
  const top = leg+base, span = w/sections
  for (let i=0;i<sections;i++) {
    const x = (i-(sections-1)/2)*span
    for (const a of sides) for (const b of sides) {
      const px = x+a*(span/2-.067), pz = b*(d/2-.075)
      box(px,leg/2,pz,.065,leg,.065,.008,feet,'timber')
    }
    box(x,leg+base/2,0,span-.009,base,d-.014,.012,fabric,'weave')
  }
  const tempo = sku==='16012317'
  const cap = sku==='16015895' ? .064 : .024
  box(0,(h+top-cap)/2,0,w,h-top-cap,d,.029,tempo ? fabric : 0xeeeae5,'weave')
  box(0,h-cap/2,0,w,cap,d,.021,white,'weave')
  for (const y of [top+.012,h-cap,h-.008])
    box(0,y,0,w+.002,.006,d+.002,.003,piping,'weave')
  return true
}

const recliners = {
  2994:0x58382d,112521:0x946858,106377:0xc9ac90,2985:0x986342,3849:0x5c382b,3838:0x83553b,
}
export function recliner({box,turned},w,h,d,sku) {
  const color = recliners[sku]
  if (!color) return false
  // Posición cerrada. Los dos reposapiés se alinean con sus propios asientos.
  const arm = w*.109, span = w/2-arm
  const leather = sku==='2994' || sku==='2985' || sku==='3849'
  const cover = leather ? 'hide' : 'weave'
  box(0,.046,0,w-.12,.092,d-.18,.01,black,'metal')
  for (const side of sides) {
    const x = side*span/2, edge = side*(w-arm)/2
    box(x,.212,-.044,span-.004,.31,d-.128,.044,color,cover)
    box(x,.21,d/2-.068,span-.009,.294,.14,.045,color,cover)
    box(x,.412,.063,span-.003,.162,d-.14,.068,color,cover)
    box(edge,.302,-.01,arm,.49,d-.055,.052,color,cover)
    box(edge,.553,.055,arm*1.30,.159,d-.146,.076,color,cover,.08)
    box(x,.558,-d*.32,span+.019,.32,d*.304,.081,color,cover,-.13)
    box(x,(h+.686)/2,-d*.376,span+.024,h-.678,d*.282,.076,color,cover,-.155)
    turned(side*w*.501,.389,.137,.043,.043,.011,black,'metal',1,0,PI/2)
    if(sku==='2994') {
      for(const offset of [-1,1]) {
        box(x+offset*span*.248,.554,-d*.193,span*.50,.258,.123,.059,color,cover,-.14)
        box(x+offset*span*.249,.855,-d*.286,span*.50,.298,.122,.054,color,cover,-.15)
      }
    }
    if (sku==='2985' || sku==='3849') {
      for (const a of sides) box(x+a*span*.245,.604,-d*.20,span*.48,.243,.101,.041,color,cover,-.16)
    }
  }
  return true
}

// Cuerpo abierto con laterales enteros. Los entrepaños y frentes se agregan
// por separado, sin un bloque macizo que tape los nichos.
function carcass(box,w,lo,hi,d,tone,back=true) {
  const mid=(lo+hi)/2
  for (const i of sides) {
    box(0,mid+i*(hi-lo-.018)/2,0,w,.018,d,.002,tone)
    box(i*(w-.018)/2,mid,0,.018,hi-lo-.036,d,.002,tone)
  }
  if(back) box(0,mid,-d/2+.005,w-.036,hi-lo-.036,.01,.001,tone)
}

function legs(turned,w,h,d,tone,angle=.10) {
  for(const i of sides) for(const j of sides)
    turned(i*w*.4,h/2,j*d*.4,.024,.015,h,tone,'timber',1,-j*angle,i*angle)
}

export function cabinet({box,turned},w,h,d,sku,wood) {
  const retro=sku==='1248665524', cm=sku==='555222219'
  if (retro || cm) {
    const foot = retro ? .19 : .192
    legs(turned,w,foot,d,retro ? 0x321b1a : wood,.18)
    carcass(box,w,foot,h,d,retro ? white : wood)
    const mid=(foot+h)/2, y=mid+(retro ? -1 : 1)*(h-foot)/4
    box(0,mid,0,w-.036,.015,d,.002,retro ? white : wood)
    box(0,y,d/2-.008,w-.041,(h-foot)/2-.026,.018,.003,white,'matte')
    if(retro) turned(0,y+.037,d/2+.01,.013,.012,.018,0xc4c0be,'polish',1,PI/2)
    else box(0,h-.035,d/2+.002,.10,.023,.004,.002,black,'matte')
    return true
  }
  const tabor=sku==='2899' || sku==='2900'
  const maurice=sku==='2924' || sku==='2912'
  if (tabor || maurice || ['4512','2926','2913'].includes(sku)) {
    const y=h-.155
    for(const i of sides) box(i*(w/2-.022),h/2-.01,0,.018,h-.02,d-.02,.002,wood)
    box(0,h-.01,0,w,.02,d,.003,wood)
    box(0,h/2,-d/2+.012,w-.06,h-.094,.009,.002,wood)
    for(const level of tabor ? [.059] : [.059,y/2])
      box(0,level,0,w-.057,.018,d-.026,.002,wood)
    box(0,y+.064,d/2-.018,w-.066,.12,.018,.003,wood)
    box(0,y-.008,0,w-.06,.016,d-.025,.002,wood)
    if(maurice) box(0,y+.064,d/2,.092,.011,.025,.004,black,'metal')
    else turned(0,y+.064,d/2,.014,.01,.03,tabor ? wood : 0xa88561,'metal',1,PI/2)
    return true
  }
  if (sku==='2009287') {
    for(const i of [0,1,2]) {
      const a=i*PI*2/3
      turned(w*.372*sin(a),h*.485,d*.36*cos(a),.018,.011,h*.98,ash,'timber',1,-.16*cos(a),.16*sin(a))
    }
    for(const y of [h-.011,h*.45]) turned(0,y,0,w*(y<h*.5 ? .358 : .5),w*(y<h*.5 ? .358 : .5),.022,ash,'timber',d/w)
    return true
  }
  if (sku==='206.314.13' || sku==='606.314.11') {
    box(0,.036,0,w-.04,.072,d-.05,.003,wood)
    carcass(box,w,.068,h,d,wood)
    const row=(h-.104)/2
    for(const r of [.5,1.5]) box(0,.086+r*row,d/2-.01,w-.04,row-.008,.021,.003,wood)
    return true
  }
  const island=sku==='123429' || sku==='123428'
  if (island || sku==='146557308') {
    const front = !island ? 0xe3d9cc : sku==='123429' ? 0x779487 : 0x454544
    const foot = island ? .142 : .19, y = (foot+h)/2
    legs(turned,w,foot,d,island ? black : wood)
    carcass(box,w,foot,h,d,wood)
    const sign = island ? -1 : 1
    box(0,y,0,.018,h-foot-.036,d-.014,.002,wood)
    box(-sign*w/4,y,0,w/2-.023,.017,d-.015,.002,wood)
    for(const i of sides) {
      const x = sign*w/4+i*w/8
      box(x,y,d/2-.01,w/4-.011,h-foot-.039,.018,.002,front,'matte')
      if(island) box(sign*w/4+i*.031,y+.075,d/2+.004,.013,.113,.017,.004,black,'metal')
      else for(let j=-9;j<=9;j++) box(x+j*.014,y,d/2,.006,h-foot-.045,.005,.002,0xcdbfae,'matte')
    }
    return true
  }
  return false
}

export function writingDesk({box,turned,rail},w,h,d,sku,wood) {
  const alex=sku==='504.735.58', micke=sku==='102.447.43'||sku==='802.130.74'
  const ceci=sku==='2829', folding=sku==='2008182'
  const tone = micke ? sku==='102.447.43' ? black : white : alex ? ash : wood
  if (ceci) {
    const top=.75, r=w/2
    // Remate semicircular del respaldo, con perfilería en vez de costados macizos.
    for(let j=-22;j<=22;j++) {
      const x=j*r/23, rise=(h-top)*Math.sqrt(1-(x/r)**2)
      box(x,top+rise/2,-d/2+.012,r/23+.001,rise,.018,.002,tone)
    }
    box(0,top-.012,0,w,.024,d,.003,tone)
    box(0,top-.121,0,w,.021,d,.003,tone)
    for(const i of [-1,0,1]) box(i*(r-.012),top-.067,0,.02,.094,d,.002,tone)
    box(0,top-.067,d/2-.012,w*.449,.084,.019,.002,0x779883,'matte')
    legs(turned,w,top-.13,d,tone,.111)
    box(0,.115,-d*.43,w*.875,.04,.019,.002,tone)
    return
  }
  const newark=sku==='2008116', andrew=sku==='2008181', industrial=sku==='2008186'
  const plank=sku==='2009257', wheels=sku==='2009253'
  const height=newark ? h-.178 : h
  const thick=micke ? .037 : .021
  box(0,height-thick/2,0,w,thick,d,.004,tone)
  if(alex || micke) {
    const paint=micke ? tone : white
    const span=micke ? .29 : w/2
    for(const i of sides) {
      if(micke && i===-1) {
        box((span-w)/2,.31,0,span,.62,d-.02,.003,paint)
        box((span-w)/2,.31,d/2-.005,span-.009,.59,.015,.002,paint)
        box((span-w)/2,.572,d/2+.004,.19,.015,.004,.002,black,'matte')
      } else {
        const x=i*(w/2-.02)
        for(const j of sides) box(x,(h-.105)/2,j*(d/2-.019),.024,h-.105,.026,.003,paint,'enamel')
        box(x,.016,0,.024,.028,d-.02,.002,paint,'enamel')
      }
      const width=i<0 ? span : w-span, x=i<0 ? (span-w)/2 : span/2
      box(x,h-.075,0,width-.006,.104,d-.004,.003,tone)
      if(alex) box(x,h-.037,d/2,.122,.018,.004,.002,black,'matte')
    }
    box(0,alex ? .18 : h-.163,-d/2+.02,w-.053,.025,.023,.003,paint)
    return
  }
  if(folding || newark || industrial || andrew) {
    const paint=folding ? white : black
    for(const i of sides) {
      const x=i*(w/2-.037)
      for(const j of sides) {
        const foot=j*(d/2-.028)
        rail([[x,0,foot],[x,height-.024,folding ? -foot : foot*.84]],.014,paint,'metal')
      }
      if(!folding) box(x,.18,0,.02,.02,d-.062,.003,paint,'metal')
    }
    box(0,.18,-d/2+.03,w-.056,.021,.022,.003,paint,'metal')
    if(newark) {
      const z=-d*.32
      for(const i of [-1,-.333,.333,1]) box(i*(w/2-.009),height+.086,z,.018,.173,d*.36,.002,black)
      box(0,height+.08,-d/2+.006,w,.16,.012,.002,wood)
      box(0,h-.01,z,w,.02,d*.36,.002,black)
      box(-w/3,h-.1,z+d*.18,w/3-.02,.15,.016,.002,black)
    } else if(andrew) {
      box(-w*.31,height-.16,.005,w*.33,.022,d*.85,.003,tone)
      for(const z of [-d*.31,d*.31])
        rail([[-w*.47,height-.17,z],[-w*.16,height-.17,z],[-w*.094,height-.025,z]],.013,black,'metal')
    }
    return
  }
  const mind=sku==='65936', cooler=sku==='65937'||sku==='65941'
  const frame=mind ? white : tone, base=wheels ? .062 : 0
  for(const i of sides) {
    const x=i*(w/2-(wheels ? .09 : .011))
    box(x,(base+h-thick)/2,0,.022,h-thick-base,d-.009,.003,frame)
    if(wheels) {
      box(x,.058,0,.074,.02,d,.003,tone)
      for(const j of sides) turned(x,.023,j*d*.376,.023,.023,.026,black,'matte',1,0,PI/2)
    }
  }
  box(0,h-.139,-d/2+.014,w-(wheels ? .175 : .034),.244,.016,.003,frame)
  if(wheels) return
  if(cooler) {
    box(0,h-.136,0,w-.04,.018,d,.002,frame)
    box(w*.164,h-.077,0,.017,.105,d,.002,frame)
  }
  const span=cooler ? w*.31 : w-.051, x=cooler ? w*.326 : 0
  box(x,h-.077,0,span,.106,d-.01,.002,frame)
  if(plank) for(const row of [1,2,3]) box(x,h-.032*row,d/2,span,.012,.007,.002,wood)
  if(cooler) box(x,h-.077,d/2,.102,.009,.016,.002,0xa9a9a9,'metal')
}

export function catalogChair({box,turned,rail},w,h,d,sku) {
  const lisabo=sku==='004.572.35' || sku==='305.537.06'
  const stefan=sku==='805.120.87', pinntorp=sku==='005.904.80'
  const sand=sku==='306.054.23', plastic=sku==='121003243'||sku==='121003175'
  const tone=lisabo || pinntorp ? ash : stefan ? 0x392827 : sku==='121003175' ? white : black
  const padded=stefan || sku==='305.537.06'
  const finish=sand ? 'metal' : plastic ? 'matte' : 'timber'
  const seat=h*.52+(lisabo ? .026 : 0)
  const post=sand ? .011 : .018
  for(const i of sides) {
    const x=i*w*.393
    for(const j of sides) {
      if(plastic || pinntorp || stefan)
        box(x,seat*.5,j*d*.39,.037,seat,.038,.005,tone,finish,-j*.058,0,i*.038)
      else turned(x,seat*.5,j*d*.35,post+.004,post-.003,seat,tone,finish,1,-j*.115,i*.105)
    }
    if(stefan || pinntorp) box(x,.18,0,.027,.024,d*.798,.003,tone)
    rail([[x,seat-.045,-d*.343],[x,seat+.06,-d*.383],[x,h-.03,-d*.464]],post,tone,finish)
  }
  box(0,seat-.02,0,w,.04,d*.865,.017,tone,finish)
  if(padded) box(0,seat+.019,0,w,.056,d*.858,.027,stefan ? 0x817d7b : 0xbcb9b2,'weave')
  if(lisabo || stefan) {
    const back=stefan ? .311 : .161
    box(0,h-back/2,-d*.43,w,back,stefan ? .049 : .027,.014,stefan ? 0x777478 : tone,stefan ? 'weave' : finish,-.116)
  } else if(sand) {
    // Retícula calada del respaldo y asiento ranurado.
    for(let j=-7;j<=7;j++) box(j*w*.057,h-.09,-d*.438,.01,.166,.014,.004,tone,'matte',-.10)
    for(let j=0;j<=5;j++) box(0,h-.012-.03*j,-d*.46+j*.003,w*.86,.014,.016,.005,tone,'matte')
    for(let j=-6;j<=6;j++) box(0,seat+.002,j*d*.062,w*.96,.007,.019,.003,0x3e3c3e,'matte')
  } else {
    const r=plastic ? .11 : .06
    box(0,h-r/2,-d*.454,w*.894,r,.034,.014,tone,finish)
    if(plastic) box(0,seat+.047,-d*.38,w*.43,.092,.029,.014,tone,finish)
    else box(0,seat+.104,-d*.394,w*.81,.033,.022,.004,tone)
    for(let j=-2;j<=2;j++) {
      const x=j*w*(plastic ? .066 : .138)
      rail([[x,seat+(plastic ? .056 : .10),-d*.39],[x*(plastic ? 1.22 : 1),h-r+.01,-d*.45]],.012,tone,finish)
    }
  }
}

function foldingFrame({rail},w,h,d) {
  for(const i of sides) for(const j of sides) {
    const x=i*w*.32+j*.012
    rail([[x,0,j*d*.411],[x,h-.026,-j*d*.333]],.014,black,'metal')
    if(i===1) rail([[-w*.33,.14,j*d*.27],[w*.33,.14,j*d*.27]],.012,black,'metal')
  }
}

export function catalogTable(m,w,h,d,sku,wood) {
  const {box,turned,rail}=m
  if (sku==='404.343.22') {
    const bamboo=0xd5ae7a
    box(0,h-.014,0,w,.028,d,.013,0xe3c397)
    for(const i of sides) {
      box(0,h-.059,i*(d/2-.115),w-.31,.078,.032,.01,bamboo)
      box(i*(w/2-.145),h-.064,0,.04,.079,d-.19,.012,bamboo)
      for(const j of sides) {
        const x=i*(w/2-.145),z=j*(d/2-.115)
        box(x,(h-.028)/2,z,.068,h-.028,.066,.026,bamboo,'timber',-j*.045,0,i*.044)
        box(x,h-.105,z,.086,.03,.086,.014,bamboo)
      }
    }
    return true
  }
  if (sku==='905.407.06' || sku==='005.414.18') {
    const tint=sku==='905.407.06' ? 0xd6b58f : 0x382726
    // HOLMERUD tiene una repisa escalonada. El centro queda sobre el tablero alto.
    box(-w*.12,h-.011,0,w*.76,.022,d,.002,tint)
    box(0,.163,0,w-.026,.022,d,.002,tint)
    for(const [x,lo,hi] of [[-.488,0,h],[.247,.17,h],[.488,0,.17]])
      box(x*w,(hi+lo)/2,0,.022,hi-lo,d,.003,tint)
    return true
  }
  if(sku==='121002044'||sku==='121002042') {
    if(sku==='121002044') turned(0,h-.02,0,w/2,w/2,.04,white,'matte')
    else box(0,h-.02,0,w,.04,d,.015,white,'matte')
    foldingFrame(m,w,h,d)
    return true
  }
  if (sku==='806.104.22') {
    turned(0,h-.014,0,w/2,w/2,.028,0x905e49)
    for(const i of sides) for(const j of sides) {
      const x=i*w*.275,z=j*d*.275
      turned(x,(h-.026)/2,z,.015,.012,h-.026,black,'metal')
      rail([[x,h-.224,z],[x*.51,h-.028,z*.51]],.01,black,'metal')
    }
    return true
  }
  if (sku==='2009302' || sku==='3945' || sku==='96207') {
    const mc=sku==='2009302', trama=sku==='3945', foot=mc ? .17 : trama ? .066 : .139
    legs(turned,w,foot,d,sku==='96207' ? black : wood,.20)
    carcass(box,w,foot,h,d,wood,!mc)
    box(0,(h+foot)/2,0,.017,h-foot-.036,d,.002,wood)
    if(mc) box(-w*.063,(h+foot)/2,0,.016,h-foot-.036,d,.002,wood)
    else {
      const y=foot+(h-foot)*.62
      box(0,y,0,w-.03,.018,d,.003,wood)
      for(const i of sides) {
        const x=i*w*.246, mid=(foot+y)/2
        box(x,mid,d/2-.008,w*.477,y-foot-.032,.017,.003,trama ? wood : i>0 ? white : 0x49484a)
        if(trama) box(x,mid,d/2+.002,w*.378,y-foot-.09,.006,.002,0xba956e,'weave')
        turned(x,y-.042,d/2+.009,.013,.012,.021,black,'metal',1,PI/2)
      }
    }
    return true
  }
  if(sku==='2009306') {
    for(const i of sides) for(const j of sides) box(i*(w/2-.062),h/2-.04,j*(d/2-.06),.09,h-.079,.09,.004,wood)
    for(const i of sides) {
      box(i*(w/2-.045),h-.042,0,.09,.084,d,.003,wood)
      box(0,h-.042,i*(d/2-.04),w-.18,.084,.08,.003,wood)
      box(0,h-.052,i*.084,w-.18,.02,.049,.002,wood)
    }
    box(0,h-.006,0,w-.18,.012,d-.16,.002,0x999283,'smoke')
    return true
  }
  if(sku==='96209' || sku==='96210') {
    const rounded=sku==='96210'
    for(const i of sides) {
      const y=i>0 ? h-.018 : .075, tint=i>0 ? white : wood
      if(rounded) turned(0,y,0,w/2,w/2,.036,tint,'matte',d/w)
      else box(0,y,0,w,.036,d,.005,tint)
      box(i*w*.34,(h+.055)/2,0,.055,h-.107,d*.64,.019,wood)
      for(const j of sides) turned(i*w*.35,.031,j*d*.24,.023,.026,.06,black,'metal')
    }
    return true
  }
  if(['96208','3951','3944'].includes(sku)) {
    const base=sku==='3944' ? 0xa5774c : wood
    turned(0,h-.02,0,w/2,w/2,.04,wood)
    for(const i of sides) {
      box(i*w*.31,h*.468,0,.055,h*.907,.03,.009,base,'timber',0,0,i*.125)
      box(0,h*.468,i*d*.31,.03,h*.907,.055,.009,base,'timber',-i*.125)
    }
    box(0,.025,0,w*.783,.05,.03,.007,base)
    box(0,.025,0,.03,.05,d*.783,.007,base)
    return true
  }
  if(['49642','49643','49628','50846'].includes(sku)) {
    turned(0,h-.014,0,w/2,w/2,.028,wood,'matte',d/w)
    const classic=sku==='49628'||sku==='50846'
    const tint=classic ? 0xbc8d5e : ash
    if(classic) {
      for(const i of sides) {
        const a=[i*w*.335,.019,d*.30], b=[i*w*.144,.019,-d*.297]
        rail([[a[0]*.84,h-.026,a[2]*.88],a],.02,tint)
        rail([[b[0]*.84,h-.026,b[2]*.88],b],.02,tint)
        rail([a,b],.019,tint)
      }
    } else legs(turned,w*.83,h-.021,d*.78,tint,.21)
    return true
  }
  return false
}
